use crate::{acpi, config::AppConfig};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

#[cfg(windows)]
fn on_ac() -> Option<bool> {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

    let mut status: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    if unsafe { GetSystemPowerStatus(&mut status) } == 0 {
        return None;
    }
    match status.ACLineStatus {
        0 => Some(false),
        1 => Some(true),
        _ => None,
    }
}

#[cfg(not(windows))]
fn on_ac() -> Option<bool> {
    None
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
                    on_ac(),
                    limit,
                    now.duration_since(wall).unwrap_or_default(),
                    next.duration_since(tick),
                );
                if apply {
                    let _ = acpi::set_battery_limit(limit);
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
