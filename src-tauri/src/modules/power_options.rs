//! Vendor-neutral Windows Power Options module (`powercfg`-based).
//! Works on both laptops and desktops across all Windows locales (parses GUIDs and hex indices).
use serde::{Deserialize, Serialize};

const SUB_PROCESSOR: &str = "54533251-82be-4824-96c1-47b60b740d00";
const PERFBOOSTMODE: &str = "be337238-0d82-4146-a960-4f3749d470c7";
const SUB_VIDEO: &str = "7516b95f-f776-4464-8c53-06167f40cc99";
const VIDEOIDLE: &str = "3c0bc021-c8a8-4e07-a973-6b14cbcb2b7e";
const SUB_SLEEP: &str = "238c9fa8-0aad-41ed-83f4-97be242c8f20";
const STANDBYIDLE: &str = "29f6c1db-86da-48c5-9fdb-f2b67b1f44da";
const SUB_BUTTONS: &str = "4f971e89-eebd-4455-a8de-9e59040e7347";
const LIDACTION: &str = "5ca83367-6e45-459f-a27b-476b1d01c936";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PowerPlan {
    pub guid: String,
    pub name: String,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PowerOptionsSnapshot {
    pub available: bool,
    pub plans: Vec<PowerPlan>,
    pub active_plan_guid: String,
    /// 0=Disabled, 1=Enabled, 2=Aggressive, 3=Efficient Enabled, 4=Efficient Aggressive
    pub cpu_boost_ac: u32,
    pub cpu_boost_dc: u32,
    /// Minutes (0 = Never)
    pub screen_off_ac_min: u32,
    pub screen_off_dc_min: u32,
    pub sleep_ac_min: u32,
    pub sleep_dc_min: u32,
    /// 0=Do nothing, 1=Sleep, 2=Hibernate, 3=Shut down
    pub lid_action_ac: u32,
    pub lid_action_dc: u32,
}

impl Default for PowerOptionsSnapshot {
    fn default() -> Self {
        Self {
            available: false,
            plans: Vec::new(),
            active_plan_guid: String::new(),
            cpu_boost_ac: 2,
            cpu_boost_dc: 2,
            screen_off_ac_min: 10,
            screen_off_dc_min: 5,
            sleep_ac_min: 0,
            sleep_dc_min: 15,
            lid_action_ac: 1,
            lid_action_dc: 1,
        }
    }
}

#[cfg(windows)]
fn run_powercfg(args: &[&str]) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let out = std::process::Command::new("powercfg")
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to invoke powercfg: {}", e))?;

    // powercfg outputs OEM/ANSI on localized Windows; UTF-8 lossy preserves all ASCII GUIDs & hex values.
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).to_string();
        return Err(format!("powercfg {:?} failed: {} {}", args, stdout.trim(), stderr.trim()));
    }
    Ok(stdout)
}

#[cfg(not(windows))]
fn run_powercfg(_args: &[&str]) -> Result<String, String> {
    Err("powercfg is only available on Windows".into())
}

pub fn is_valid_guid(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    for (i, &b) in bytes.iter().enumerate() {
        match i {
            8 | 13 | 18 | 23 => {
                if b != b'-' {
                    return false;
                }
            }
            _ => {
                if !b.is_ascii_hexdigit() {
                    return false;
                }
            }
        }
    }
    true
}

fn known_plan_name(guid: &str) -> Option<&'static str> {
    match guid.to_ascii_lowercase().as_str() {
        "381b4222-f694-41f0-9685-ff5bb260df2e" => Some("Balanced"),
        "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c" => Some("High Performance"),
        "a1841308-3541-4fab-bc81-f71556f20b4a" => Some("Power Saver"),
        "e9a42b02-d5df-448d-aa00-03f14749eb61" => Some("Ultimate Performance"),
        _ => None,
    }
}

/// Parse `powercfg /list` output regardless of Windows UI language.
pub fn parse_powercfg_list(raw: &str) -> Vec<PowerPlan> {
    let mut plans = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        // Find a 36-char GUID token in the line
        let mut found_guid: Option<String> = None;
        for tok in trimmed.split_whitespace() {
            let clean = tok.trim_matches(|c: char| !c.is_ascii_hexdigit() && c != '-');
            if is_valid_guid(clean) {
                found_guid = Some(clean.to_ascii_lowercase());
                break;
            }
        }
        let Some(guid) = found_guid else {
            continue;
        };
        let active = trimmed.ends_with('*');
        let parsed_name = trimmed
            .find('(')
            .and_then(|start| trimmed[start + 1..].rfind(')').map(|end| trimmed[start + 1..start + 1 + end].trim()))
            .filter(|s| !s.is_empty() && !s.contains('�'))
            .map(|s| s.to_string())
            .or_else(|| known_plan_name(&guid).map(|s| s.to_string()))
            .unwrap_or_else(|| format!("Plan {}", &guid[..8]));

        plans.push(PowerPlan {
            guid,
            name: parsed_name,
            active,
        });
    }
    plans
}

/// Parse AC and DC hex values from `powercfg /qh SCHEME_CURRENT <sub> <setting>`.
/// Works on any Windows locale by scanning for lines with "AC" / "DC" and a `0x...` token.
pub fn parse_ac_dc_hex(raw: &str) -> (Option<u32>, Option<u32>) {
    let mut ac: Option<u32> = None;
    let mut dc: Option<u32> = None;
    for line in raw.lines() {
        let trimmed = line.trim();
        let Some(hex_pos) = trimmed.rfind("0x") else {
            continue;
        };
        let hex_str = trimmed[hex_pos + 2..].trim();
        let Ok(val) = u32::from_str_radix(hex_str, 16) else {
            continue;
        };
        let upper = trimmed.to_ascii_uppercase();
        if upper.contains(" AC ") || upper.starts_with("CURRENT AC") {
            ac = Some(val);
        } else if upper.contains(" DC ") || upper.starts_with("CURRENT DC") {
            dc = Some(val);
        }
    }
    (ac, dc)
}

fn query_setting_ac_dc(sub: &str, setting: &str) -> (Option<u32>, Option<u32>) {
    if let Ok(out) = run_powercfg(&["/qh", "SCHEME_CURRENT", sub, setting]) {
        let pair = parse_ac_dc_hex(&out);
        if pair.0.is_some() || pair.1.is_some() {
            return pair;
        }
    }
    if let Ok(out) = run_powercfg(&["/query", "SCHEME_CURRENT", sub, setting]) {
        return parse_ac_dc_hex(&out);
    }
    (None, None)
}

pub fn is_available() -> bool {
    #[cfg(windows)]
    {
        run_powercfg(&["/list"])
            .map(|out| !parse_powercfg_list(&out).is_empty())
            .unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub fn get_power_options() -> PowerOptionsSnapshot {
    let mut snap = PowerOptionsSnapshot::default();
    let Ok(list_out) = run_powercfg(&["/list"]) else {
        return snap;
    };
    let plans = parse_powercfg_list(&list_out);
    if plans.is_empty() {
        return snap;
    }
    snap.available = true;
    snap.active_plan_guid = plans
        .iter()
        .find(|p| p.active)
        .map(|p| p.guid.clone())
        .unwrap_or_else(|| plans[0].guid.clone());
    snap.plans = plans;

    let (boost_ac, boost_dc) = query_setting_ac_dc(SUB_PROCESSOR, PERFBOOSTMODE);
    if let Some(v) = boost_ac {
        snap.cpu_boost_ac = v;
    }
    if let Some(v) = boost_dc {
        snap.cpu_boost_dc = v;
    }

    let (vid_ac, vid_dc) = query_setting_ac_dc(SUB_VIDEO, VIDEOIDLE);
    if let Some(secs) = vid_ac {
        snap.screen_off_ac_min = secs / 60;
    }
    if let Some(secs) = vid_dc {
        snap.screen_off_dc_min = secs / 60;
    }

    let (slp_ac, slp_dc) = query_setting_ac_dc(SUB_SLEEP, STANDBYIDLE);
    if let Some(secs) = slp_ac {
        snap.sleep_ac_min = secs / 60;
    }
    if let Some(secs) = slp_dc {
        snap.sleep_dc_min = secs / 60;
    }

    let (lid_ac, lid_dc) = query_setting_ac_dc(SUB_BUTTONS, LIDACTION);
    if let Some(v) = lid_ac {
        snap.lid_action_ac = v;
    }
    if let Some(v) = lid_dc {
        snap.lid_action_dc = v;
    }

    snap
}

pub fn set_power_plan(guid: &str) -> Result<PowerOptionsSnapshot, String> {
    let clean = guid.trim();
    if !is_valid_guid(clean) {
        return Err(format!("Invalid power plan GUID: {}", clean));
    }
    run_powercfg(&["/setactive", clean])?;
    Ok(get_power_options())
}

pub fn set_cpu_boost_mode(ac: Option<u32>, dc: Option<u32>) -> Result<PowerOptionsSnapshot, String> {
    if let Some(v) = ac {
        if v > 6 {
            return Err("CPU boost mode must be 0..=6".into());
        }
        let s = v.to_string();
        run_powercfg(&["/setacvalueindex", "SCHEME_CURRENT", SUB_PROCESSOR, PERFBOOSTMODE, &s])?;
    }
    if let Some(v) = dc {
        if v > 6 {
            return Err("CPU boost mode must be 0..=6".into());
        }
        let s = v.to_string();
        run_powercfg(&["/setdcvalueindex", "SCHEME_CURRENT", SUB_PROCESSOR, PERFBOOSTMODE, &s])?;
    }
    let _ = run_powercfg(&["/setactive", "SCHEME_CURRENT"]);
    Ok(get_power_options())
}

pub fn set_power_timeouts(
    screen_off_ac_min: Option<u32>,
    screen_off_dc_min: Option<u32>,
    sleep_ac_min: Option<u32>,
    sleep_dc_min: Option<u32>,
) -> Result<PowerOptionsSnapshot, String> {
    if let Some(m) = screen_off_ac_min {
        let s = m.min(1440).to_string();
        run_powercfg(&["/change", "monitor-timeout-ac", &s])?;
    }
    if let Some(m) = screen_off_dc_min {
        let s = m.min(1440).to_string();
        run_powercfg(&["/change", "monitor-timeout-dc", &s])?;
    }
    if let Some(m) = sleep_ac_min {
        let s = m.min(1440).to_string();
        run_powercfg(&["/change", "standby-timeout-ac", &s])?;
    }
    if let Some(m) = sleep_dc_min {
        let s = m.min(1440).to_string();
        run_powercfg(&["/change", "standby-timeout-dc", &s])?;
    }
    Ok(get_power_options())
}

pub fn set_lid_action(ac: Option<u32>, dc: Option<u32>) -> Result<PowerOptionsSnapshot, String> {
    if let Some(v) = ac {
        if v > 3 {
            return Err("Lid action must be 0..=3".into());
        }
        let s = v.to_string();
        run_powercfg(&["/setacvalueindex", "SCHEME_CURRENT", SUB_BUTTONS, LIDACTION, &s])?;
    }
    if let Some(v) = dc {
        if v > 3 {
            return Err("Lid action must be 0..=3".into());
        }
        let s = v.to_string();
        run_powercfg(&["/setdcvalueindex", "SCHEME_CURRENT", SUB_BUTTONS, LIDACTION, &s])?;
    }
    let _ = run_powercfg(&["/setactive", "SCHEME_CURRENT"]);
    Ok(get_power_options())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_korean_and_english_powercfg_list() {
        let sample = r#"
기존 전원 구성표(* Active)
-----------------------------------
전원 구성표 GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (균형 조정) *
Power Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance)
"#;
        let plans = parse_powercfg_list(sample);
        assert_eq!(plans.len(), 2);
        assert_eq!(plans[0].guid, "381b4222-f694-41f0-9685-ff5bb260df2e");
        assert!(plans[0].active);
        assert_eq!(plans[1].guid, "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c");
        assert!(!plans[1].active);
    }

    #[test]
    fn parses_ac_dc_hex_localized() {
        let sample = r#"
    현재 AC 전원 설정 색인: 0x00000708
    현재 DC 전원 설정 색인: 0x000000b4
"#;
        let (ac, dc) = parse_ac_dc_hex(sample);
        assert_eq!(ac, Some(1800));
        assert_eq!(dc, Some(180));
    }

    #[test]
    fn validates_guid_strictly() {
        assert!(is_valid_guid("381b4222-f694-41f0-9685-ff5bb260df2e"));
        assert!(!is_valid_guid("381b4222-f694-41f0-9685-ff5bb260df2e; calc"));
        assert!(!is_valid_guid("not-a-guid"));
    }
}
