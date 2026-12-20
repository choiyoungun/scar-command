use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuraConfig {
    pub mode: String, // "static" | "breathing" | "color_cycle" | "rainbow" | "strobing" | "off"
    pub primary_color: String,
    pub secondary_color: String,
    pub brightness: u8, // 0..=3
    pub speed: String,  // "slow" | "medium" | "fast"
}

impl Default for AuraConfig {
    fn default() -> Self {
        Self {
            mode: "static".into(),
            primary_color: "#FF1744".into(),
            secondary_color: "#00E5FF".into(),
            brightness: 3,
            speed: "medium".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FanCurve {
    pub temps: [u8; 8],
    pub speeds: [u8; 8],
}

impl Default for FanCurve {
    fn default() -> Self {
        Self {
            temps: [40, 50, 60, 68, 75, 82, 88, 95],
            speeds: [0, 15, 30, 45, 60, 75, 90, 100],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeystoneInsertActions {
    pub switch_perf_mode: bool,
    pub perf_mode: u8, // 0=Balanced, 1=Turbo, 2=Silent
    pub switch_aura: bool,
    pub aura_mode: String,
    pub aura_color: String,
    pub aura_brightness: u8,
    pub mount_shadow_vault: bool,
    pub open_vault_explorer: bool,
    pub launch_app: bool,
    pub launch_app_path: String,
    pub show_hud: bool,
}

impl Default for KeystoneInsertActions {
    fn default() -> Self {
        Self {
            switch_perf_mode: true,
            perf_mode: 1, // Turbo
            switch_aura: true,
            aura_mode: "rainbow".into(),
            aura_color: "#FF1744".into(),
            aura_brightness: 3,
            mount_shadow_vault: false,
            open_vault_explorer: true,
            launch_app: false,
            launch_app_path: String::new(),
            show_hud: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeystoneRemoveActions {
    pub unmount_shadow_vault: bool,
    pub lock_workstation: bool,
    pub minimize_all_windows: bool,
    pub switch_perf_mode: bool,
    pub perf_mode: u8, // 2=Silent
    pub dim_or_off_aura: bool,
    pub aura_brightness: u8,
    pub show_hud: bool,
}

impl Default for KeystoneRemoveActions {
    fn default() -> Self {
        Self {
            unmount_shadow_vault: true,
            lock_workstation: false,
            minimize_all_windows: true,
            switch_perf_mode: true,
            perf_mode: 2, // Silent
            dim_or_off_aura: true,
            aura_brightness: 0,
            show_hud: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeystoneConfig {
    pub enabled: bool,
    pub registered_uid: Option<String>,
    pub restrict_to_registered_uid: bool,
    pub vault_size_mb: u32,
    pub vault_drive_letter: String,
    pub insert_actions: KeystoneInsertActions,
    pub remove_actions: KeystoneRemoveActions,
}

impl Default for KeystoneConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            registered_uid: None,
            restrict_to_registered_uid: false,
            vault_size_mb: 2048,
            vault_drive_letter: "X".into(),
            insert_actions: KeystoneInsertActions::default(),
            remove_actions: KeystoneRemoveActions::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub performance_mode: u8,
    pub battery_limit: u8,
    pub panel_overdrive: bool,
    pub cpu_pl1: u8,
    pub cpu_pl2: u8,
    pub gpu_dynamic_boost: u8,
    pub gpu_temp_target: u8,
    pub cpu_fan_curve: FanCurve,
    pub gpu_fan_curve: FanCurve,
    pub aura: AuraConfig,
    pub keystone: KeystoneConfig,
    pub start_with_windows: bool,
    pub minimize_to_tray: bool,
    #[serde(default)]
    pub keyboard: crate::modules::keyboard_ctl::KeyboardCtlConfig,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            performance_mode: 0,
            battery_limit: 80,
            panel_overdrive: true,
            cpu_pl1: 80,
            cpu_pl2: 115,
            gpu_dynamic_boost: 25,
            gpu_temp_target: 87,
            cpu_fan_curve: FanCurve::default(),
            gpu_fan_curve: FanCurve::default(),
            aura: AuraConfig::default(),
            keystone: KeystoneConfig::default(),
            start_with_windows: false,
            minimize_to_tray: true,
            keyboard: crate::modules::keyboard_ctl::KeyboardCtlConfig::default(),
        }
    }
}

pub fn config_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    base.join("ScarCommand").join("config.json")
}

pub fn load_config() -> AppConfig {
    let p = config_path();
    if let Ok(raw) = fs::read_to_string(&p) {
        if let Ok(cfg) = serde_json::from_str::<AppConfig>(&raw) {
            return cfg;
        }
    }
    AppConfig::default()
}

pub fn save_config(cfg: &AppConfig) -> Result<(), String> {
    let p = config_path();
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let data = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(&p, data).map_err(|e| e.to_string())
}

#[cfg(windows)]
const RUN_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// Current value name (v1.0.1+).
#[cfg(windows)]
const RUN_VALUE: &str = "SCAR COMMAND";
/// Value name written by v1.0.0 (kept in sync / cleaned up).
#[cfg(windows)]
const RUN_VALUE_LEGACY: &str = "ScarCommand";

#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn run_value_exists(name: &str) -> bool {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_QUERY_VALUE,
    };
    let subkey = wide(RUN_SUBKEY);
    let vname = wide(name);
    unsafe {
        let mut hkey: HKEY = std::ptr::null_mut();
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_QUERY_VALUE, &mut hkey) != 0 {
            return false;
        }
        let rc = RegQueryValueExW(
            hkey,
            vname.as_ptr(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        );
        RegCloseKey(hkey);
        rc == 0
    }
}

/// True if SCAR COMMAND is registered to launch at Windows sign-in.
#[cfg(windows)]
pub fn get_windows_startup() -> bool {
    run_value_exists(RUN_VALUE) || run_value_exists(RUN_VALUE_LEGACY)
}

#[cfg(windows)]
pub fn set_windows_startup(enable: bool) -> Result<(), String> {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    };
    let subkey = wide(RUN_SUBKEY);
    unsafe {
        let mut hkey: HKEY = std::ptr::null_mut();
        let rc = RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_SET_VALUE, &mut hkey);
        if rc != 0 {
            return Err(format!("RegOpenKeyExW failed: {}", rc));
        }
        let legacy = wide(RUN_VALUE_LEGACY);
        let name = wide(RUN_VALUE);
        let result = if enable {
            let exe = std::env::current_exe().map_err(|e| e.to_string());
            match exe {
                Ok(exe) => {
                    // --minimized: start quietly in the system tray at sign-in.
                    let data = wide(&format!("\"{}\" --minimized", exe.to_string_lossy()));
                    let rc2 = RegSetValueExW(
                        hkey,
                        name.as_ptr(),
                        0,
                        REG_SZ,
                        data.as_ptr() as *const u8,
                        (data.len() * 2) as u32,
                    );
                    let _ = RegDeleteValueW(hkey, legacy.as_ptr());
                    if rc2 == 0 { Ok(()) } else { Err(format!("RegSetValueExW failed: {}", rc2)) }
                }
                Err(e) => Err(e),
            }
        } else {
            let _ = RegDeleteValueW(hkey, name.as_ptr());
            let _ = RegDeleteValueW(hkey, legacy.as_ptr());
            Ok(())
        };
        RegCloseKey(hkey);
        result
    }
}

#[cfg(not(windows))]
pub fn get_windows_startup() -> bool {
    false
}

#[cfg(not(windows))]
pub fn set_windows_startup(_enable: bool) -> Result<(), String> {
    Ok(())
}
