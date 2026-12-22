use crate::{acpi, config::AppConfig};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

/// Consecutive failures retried on every 5 s tick before falling back to the
/// 60 s timer. Covers ATKACPI not being ready right after sign-in.
const FAST_RETRIES: u8 = 12;

/// Result of the most recent write; `None` until the first attempt.
static LAST_RESULT: Mutex<Option<Result<(), String>>> = Mutex::new(None);

#[derive(Debug, Default, Clone, Copy)]
struct PowerSample {
    ac: Option<bool>,
    percent: Option<u8>,
    charging: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct BatteryLimitStatus {
    pub applied: bool,
    pub error: Option<String>,
    pub percent: Option<u8>,
    /// Still charging clearly above the limit although the write succeeded.
    pub over_limit: bool,
}

#[cfg(windows)]
fn power_sample() -> PowerSample {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

    let mut status: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    if unsafe { GetSystemPowerStatus(&mut status) } == 0 {
        return PowerSample::default();
    }
    PowerSample {
        ac: match status.ACLineStatus {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        },
        percent: (status.BatteryLifePercent <= 100).then_some(status.BatteryLifePercent),
        // 255 = unknown, 8 = charging
        charging: status.BatteryFlag != 255 && status.BatteryFlag & 8 != 0,
    }
}

#[cfg(not(windows))]
fn power_sample() -> PowerSample {
    PowerSample::default()
}

/// ATKACPI DEVS answers 1 when the firmware accepted the value.
fn check_response(result: Result<i32, String>) -> Result<(), String> {
    match result? {
        1 => Ok(()),
        code => Err(format!("firmware did not accept the limit (code {code})")),
    }
}

/// Writes the limit and remembers whether the firmware accepted it.
pub(crate) fn apply(limit: u8) -> Result<(), String> {
    let mut last = LAST_RESULT.lock().unwrap_or_else(|e| e.into_inner());
    let result = check_response(acpi::set_battery_limit(limit));
    *last = Some(result.clone());
    result
}

fn build_status(
    last: Option<Result<(), String>>,
    power: PowerSample,
    limit: u8,
) -> BatteryLimitStatus {
    // Windows may round the percentage, so allow 1% above the limit.
    let over_limit =
        limit < 100 && power.charging && power.percent.is_some_and(|p| p > limit.saturating_add(1));
    BatteryLimitStatus {
        applied: matches!(last, Some(Ok(()))),
        error: last.and_then(Result::err),
        percent: power.percent,
        over_limit,
    }
}

pub(crate) fn status(limit: u8) -> BatteryLimitStatus {
    let last = LAST_RESULT
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    build_status(last, power_sample(), limit)
}

#[derive(Default, Clone, Copy)]
struct Guard {
    ac: Option<bool>,
    since_apply: Option<Duration>,
    retry: bool,
}

impl Guard {
    fn decide_reapply(
        self,
        sample: Option<bool>,
        limit: u8,
        wall: Duration,
        elapsed: Duration,
    ) -> (Self, bool) {
        let ac = sample.or(self.ac);
        let changed = self.ac.is_some() && ac != self.ac;
        let resumed = wall.saturating_sub(elapsed) > Duration::from_secs(15);
        let age = self.since_apply.unwrap_or_default().saturating_add(elapsed);
        let periodic = ac == Some(true) && limit < 100 && age >= Duration::from_secs(60);
        let retry = self.since_apply.is_none() || resumed;
        let apply = retry || self.retry || changed || periodic;
        (
            Self {
                ac,
                since_apply: Some(if apply { Duration::ZERO } else { age }),
                retry,
            },
            apply,
        )
    }
}

pub(crate) fn start(config: Arc<Mutex<AppConfig>>) {
    let _ = thread::Builder::new()
        .name("battery-limit-guard".into())
        .spawn(move || {
            let mut guard = Guard::default();
            let mut failures = 0u8;
            let mut wall = SystemTime::now();
            let mut tick = Instant::now();
            loop {
                let now = SystemTime::now();
                let next = Instant::now();
                let limit = config
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .battery_limit;
                let apply;
                (guard, apply) = guard.decide_reapply(
                    power_sample().ac,
                    limit,
                    now.duration_since(wall).unwrap_or_default(),
                    next.duration_since(tick),
                );
                if apply {
                    failures = match self::apply(limit) {
                        Ok(()) => 0,
                        Err(_) => failures.saturating_add(1),
                    };
                    guard.retry |= failures > 0 && failures < FAST_RETRIES;
                }
                wall = now;
                tick = next;
                thread::sleep(Duration::from_secs(5));
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(guard: &mut Guard, ac: Option<bool>, limit: u8, wall_secs: u64) -> bool {
        let (state, apply) = guard.decide_reapply(
            ac,
            limit,
            Duration::from_secs(wall_secs),
            Duration::from_secs(5),
        );
        *guard = state;
        apply
    }

    fn running(ac: bool) -> Guard {
        Guard {
            ac: Some(ac),
            since_apply: Some(Duration::from_secs(55)),
            retry: false,
        }
    }

    #[test]
    fn only_response_one_counts_as_applied() {
        assert!(check_response(Ok(1)).is_ok());
        assert!(check_response(Ok(0)).is_err());
        assert!(check_response(Ok(-2)).is_err());
        assert_eq!(
            check_response(Err("no driver".into())),
            Err("no driver".into())
        );
    }

    #[test]
    fn status_reports_failure_and_charging_past_limit() {
        let power = |percent, charging| PowerSample {
            ac: Some(true),
            percent: Some(percent),
            charging,
        };
        let ok = Some(Ok(()));
        assert!(build_status(ok.clone(), power(90, true), 80).over_limit);
        assert!(!build_status(ok.clone(), power(90, false), 80).over_limit);
        assert!(!build_status(ok.clone(), power(81, true), 80).over_limit);
        assert!(!build_status(ok, power(99, true), 100).over_limit);

        let failed = build_status(Some(Err("x".into())), power(50, true), 80);
        assert!(!failed.applied);
        assert_eq!(failed.error.as_deref(), Some("x"));
        assert!(!build_status(None, power(50, true), 80).applied);
    }

    #[test]
    fn startup_retries_once() {
        let mut g = Guard::default();
        assert!(check(&mut g, Some(false), 100, 5));
        assert!(check(&mut g, Some(false), 100, 5));
        assert!(!check(&mut g, Some(false), 100, 5));
    }

    #[test]
    fn ac_changes_ignore_unknown_samples() {
        let mut g = running(false);
        assert!(!check(&mut g, None, 100, 5));
        assert!(check(&mut g, Some(true), 100, 5));
        assert!(check(&mut g, Some(false), 100, 5));
    }

    #[test]
    fn resume_requires_more_than_fifteen_seconds_and_retries_once() {
        let mut g = running(false);
        assert!(!check(&mut g, Some(false), 80, 20));
        assert!(check(&mut g, Some(false), 80, 21));
        assert!(check(&mut g, Some(false), 80, 5));
        assert!(!check(&mut g, Some(false), 80, 5));
    }

    #[test]
    fn periodic_only_on_ac_below_full_charge() {
        let mut g = running(true);
        assert!(check(&mut g, Some(true), 80, 5));
        assert!(!check(&mut g, Some(true), 80, 5));
        assert!(!check(&mut running(true), Some(true), 100, 5));
        assert!(!check(&mut running(false), Some(false), 80, 5));
    }
}
