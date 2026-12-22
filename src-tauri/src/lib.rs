pub mod modules;
pub mod acpi;
mod battery_guard;
pub mod capabilities;
pub mod drivers;
pub mod aura;
pub mod config;
pub mod display;
pub mod hardware;
pub mod keystone;
pub mod telemetry;
pub mod vault;

use config::{AppConfig, AuraConfig, FanCurve};
use display::DisplayInfo;
use keystone::KeystoneStatus;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use sysinfo::System;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, State, WindowEvent,
};
use telemetry::SystemTelemetry;
use vault::VaultStatus;

pub struct AppState {
    window_active: Arc<AtomicBool>,
    pub config: Arc<Mutex<AppConfig>>,
    pub keystone: Arc<Mutex<KeystoneStatus>>,
    pub tray_menu: Mutex<Option<TrayMenuItems>>,
}

/// Handles to the tray menu items so their labels can follow the UI language.
pub struct TrayMenuItems {
    pub open: MenuItem<tauri::Wry>,
    pub silent: MenuItem<tauri::Wry>,
    pub balanced: MenuItem<tauri::Wry>,
    pub turbo: MenuItem<tauri::Wry>,
    pub quit: MenuItem<tauri::Wry>,
}

fn tray_labels(lang: &str) -> [&'static str; 5] {
    if lang.eq_ignore_ascii_case("en") {
        ["Open SCAR COMMAND", "Mode: Silent", "Mode: Balanced", "Mode: Turbo", "Quit SCAR COMMAND"]
    } else {
        ["SCAR COMMAND 열기", "모드: 저소음 (Silent)", "모드: 밸런스 (Balanced)", "모드: 터보 (Turbo)", "SCAR COMMAND 종료"]
    }
}

#[tauri::command]
fn set_tray_language(state: State<'_, AppState>, lang: String) -> Result<(), String> {
    let labels = tray_labels(&lang);
    let guard = state.tray_menu.lock().unwrap();
    if let Some(items) = guard.as_ref() {
        items.open.set_text(labels[0]).map_err(|e| e.to_string())?;
        items.silent.set_text(labels[1]).map_err(|e| e.to_string())?;
        items.balanced.set_text(labels[2]).map_err(|e| e.to_string())?;
        items.turbo.set_text(labels[3]).map_err(|e| e.to_string())?;
        items.quit.set_text(labels[4]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_config(state: State<'_, AppState>) -> AppConfig {
    state.config.lock().unwrap().clone()
}

#[tauri::command]
fn save_app_config(state: State<'_, AppState>, cfg: AppConfig) -> Result<(), String> {
    // Autostart is owned by the registry (see get_autostart / set_autostart);
    // never rewrite the Run entry from a possibly stale config copy.
    config::save_config(&cfg)?;
    *state.config.lock().unwrap() = cfg;
    Ok(())
}

/// Real autostart state, read from HKCU\...\Run (not from the saved config).
#[tauri::command]
fn get_autostart() -> bool {
    config::get_windows_startup()
}

/// Enable/disable launch at Windows sign-in (HKCU Run, no admin needed). Returns the real state afterwards.
#[tauri::command]
fn set_autostart(state: State<'_, AppState>, enable: bool) -> Result<bool, String> {
    config::set_windows_startup(enable)?;
    let actual = config::get_windows_startup();
    let snapshot = {
        let mut cfg = state.config.lock().unwrap();
        cfg.start_with_windows = actual;
        cfg.clone()
    };
    config::save_config(&snapshot)?;
    Ok(actual)
}

#[tauri::command]
fn get_power_options() -> modules::power_options::PowerOptionsSnapshot {
    modules::power_options::get_power_options()
}

#[tauri::command]
fn set_power_plan(guid: String) -> Result<modules::power_options::PowerOptionsSnapshot, String> {
    modules::power_options::set_power_plan(&guid)
}

#[tauri::command]
fn set_cpu_boost_mode(ac: Option<u32>, dc: Option<u32>) -> Result<modules::power_options::PowerOptionsSnapshot, String> {
    modules::power_options::set_cpu_boost_mode(ac, dc)
}

#[tauri::command]
fn set_power_timeouts(
    screen_off_ac_min: Option<u32>,
    screen_off_dc_min: Option<u32>,
    sleep_ac_min: Option<u32>,
    sleep_dc_min: Option<u32>,
) -> Result<modules::power_options::PowerOptionsSnapshot, String> {
    modules::power_options::set_power_timeouts(screen_off_ac_min, screen_off_dc_min, sleep_ac_min, sleep_dc_min)
}

#[tauri::command]
fn set_lid_action(ac: Option<u32>, dc: Option<u32>) -> Result<modules::power_options::PowerOptionsSnapshot, String> {
    modules::power_options::set_lid_action(ac, dc)
}

#[tauri::command]
async fn get_msi_keyboard_status() -> Result<modules::msi_keyboard::MsiKeyboardStatus, String> {
    tauri::async_runtime::spawn_blocking(modules::msi_keyboard::get_msi_keyboard_status)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_msi_keyboard_rgb(
    effect: String, r: u8, g: u8, b: u8,
    brightness: Option<u8>, speed: Option<u8>, save: Option<bool>,
) -> Result<modules::msi_keyboard::MsiKeyboardStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        modules::msi_keyboard::set_msi_keyboard_rgb(
            &effect, [r, g, b], brightness, speed, save.unwrap_or(true),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_razer_mouse_status() -> Result<modules::razer_mouse::RazerMouseStatus, String> {
    tauri::async_runtime::spawn_blocking(modules::razer_mouse::get_razer_mouse_status)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_razer_dpi(dpi_x: u16, dpi_y: u16) -> Result<modules::razer_mouse::RazerMouseStatus, String> {
    tauri::async_runtime::spawn_blocking(move || modules::razer_mouse::set_razer_dpi(dpi_x, dpi_y))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_razer_polling_rate(hz: u16) -> Result<modules::razer_mouse::RazerMouseStatus, String> {
    tauri::async_runtime::spawn_blocking(move || modules::razer_mouse::set_razer_polling_rate(hz))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_razer_rgb(
    mode: String,
    r: u8,
    g: u8,
    b: u8,
    brightness: u8,
) -> Result<modules::razer_mouse::RazerMouseStatus, String> {
    tauri::async_runtime::spawn_blocking(move || modules::razer_mouse::set_razer_rgb(&mode, r, g, b, brightness))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_keyboard_devices() -> Result<Vec<modules::keyboard_ctl::KeyboardDeviceInfo>, String> {
    tauri::async_runtime::spawn_blocking(modules::keyboard_ctl::detect_keyboards)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_keyboard_ctl_config(state: State<'_, AppState>) -> modules::keyboard_ctl::KeyboardCtlConfig {
    state.config.lock().unwrap().keyboard.clone()
}

#[tauri::command]
fn set_keyboard_ctl_config(
    state: State<'_, AppState>,
    cfg: modules::keyboard_ctl::KeyboardCtlConfig,
) -> Result<modules::keyboard_ctl::KeyboardCtlConfig, String> {
    modules::keyboard_ctl::apply_config(&cfg);
    let snapshot = {
        let mut app_cfg = state.config.lock().unwrap();
        app_cfg.keyboard = cfg.clone();
        app_cfg.clone()
    };
    config::save_config(&snapshot)?;
    Ok(cfg)
}

use crate::modules::amd_gpu;

#[tauri::command]
async fn get_amd_gpu_telemetry() -> Result<amd_gpu::Telemetry, String> {
    tauri::async_runtime::spawn_blocking(move || amd_gpu::telemetry())
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_amd_gpu_settings() -> Result<Vec<amd_gpu::Setting>, String> {
    tauri::async_runtime::spawn_blocking(move || amd_gpu::settings())
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_amd_gpu_settings(changes: Vec<amd_gpu::Change>) -> Result<Vec<amd_gpu::Setting>, String> {
    tauri::async_runtime::spawn_blocking(move || amd_gpu::set_settings(changes))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn reset_amd_gpu_settings() -> Result<Vec<amd_gpu::Setting>, String> {
    tauri::async_runtime::spawn_blocking(move || amd_gpu::reset_settings())
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_amd_gpu_rgb() -> Result<amd_gpu::Rgb, String> {
    tauri::async_runtime::spawn_blocking(move || amd_gpu::rgb())
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_amd_gpu_rgb(rgb: amd_gpu::Rgb, save: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || amd_gpu::set_rgb(rgb, save))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_capabilities() -> Result<capabilities::Capabilities, String> {
    get_hardware_info().await.map(|hw| hw.capabilities)
}

#[tauri::command]
async fn fetch_asus_updates(model_override: Option<String>) -> Result<drivers::AsusUpdateReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let sys = System::new_all();
        let hw = hardware::detect(&sys);
        let target_model = model_override
            .as_deref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or(&hw.capabilities.support_model);
        drivers::fetch_asus_updates(target_model, &hw.device_kind, &hw.bios_version)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}


#[tauri::command]
async fn get_net_stabilize_status() -> Result<modules::net_stabilize::NetStabilizeStatus, String> {
    tauri::async_runtime::spawn_blocking(modules::net_stabilize::get_net_stabilize_status)
        .await
        .map_err(|e| format!("Task join error: {}", e))
}

#[tauri::command]
async fn apply_net_stabilize(
    req: modules::net_stabilize::NetStabilizeRequest,
) -> Result<modules::net_stabilize::NetStabilizeApplyResult, String> {
    tauri::async_runtime::spawn_blocking(move || modules::net_stabilize::apply_net_stabilize(req))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn scan_catalog_drivers() -> Result<drivers::CatalogScanReport, String> {
    tauri::async_runtime::spawn_blocking(drivers::scan_catalog_drivers)
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn install_catalog_driver(
    update_id: String,
    is_realtek_lan: bool,
) -> Result<drivers::CatalogInstallResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        drivers::install_catalog_driver(&update_id, is_realtek_lan)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn install_all_catalog_drivers(
    items: Vec<drivers::CatalogBatchInstallItem>,
) -> Result<drivers::CatalogBatchInstallResult, String> {
    tauri::async_runtime::spawn_blocking(move || drivers::install_all_catalog_drivers(items))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Only http/https URLs are allowed".into());
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let op: Vec<u16> = "open".encode_utf16().chain(Some(0)).collect();
        let target: Vec<u16> = trimmed.encode_utf16().chain(Some(0)).collect();
        let res = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                op.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if (res as isize) <= 32 {
            return Err(format!("Failed to open URL (code {})", res as isize));
        }
    }
    Ok(())
}

#[tauri::command]
async fn get_hardware_info() -> Result<hardware::HardwareInfo, String> {
    tauri::async_runtime::spawn_blocking(|| hardware::detect(&System::new_all()))
        .await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_telemetry() -> Result<SystemTelemetry, String> {
    tauri::async_runtime::spawn_blocking(|| telemetry::collect_telemetry(&mut System::new_all()))
        .await.map_err(|e| e.to_string())
}

#[tauri::command]
fn set_performance_mode(state: State<'_, AppState>, mode: u8) -> Result<i32, String> {
    let res = acpi::set_performance_mode(mode)?;
    let mut cfg = state.config.lock().unwrap();
    cfg.performance_mode = mode;
    let _ = config::save_config(&cfg);
    Ok(res)
}

#[tauri::command]
fn set_battery_limit(state: State<'_, AppState>, percent: u8) -> Result<(), String> {
    // Save first: if the write fails, battery_guard keeps retrying this value.
    {
        let mut cfg = state.config.lock().unwrap();
        cfg.battery_limit = percent;
        let _ = config::save_config(&cfg);
    }
    battery_guard::apply(percent)
}

#[tauri::command]
fn get_battery_limit_status(state: State<'_, AppState>) -> battery_guard::BatteryLimitStatus {
    let limit = state.config.lock().unwrap().battery_limit;
    battery_guard::status(limit)
}

#[tauri::command]
fn set_gpu_mode(mode: String) -> Result<String, String> {
    match mode.as_str() {
        "eco" => {
            acpi::set_gpu_eco(true)?;
            Ok("Eco mode (iGPU only) applied".into())
        }
        "ultimate" => {
            acpi::set_gpu_eco(false)?;
            acpi::set_gpu_mux(true)?;
            Ok("Ultimate MUX mode requested — reboot required to activate dGPU direct".into())
        }
        _ => {
            acpi::set_gpu_eco(false)?;
            acpi::set_gpu_mux(false)?;
            Ok("Standard Hybrid GPU mode applied".into())
        }
    }
}

#[tauri::command]
fn set_panel_overdrive(state: State<'_, AppState>, enable: bool) -> Result<i32, String> {
    let res = acpi::set_screen_overdrive(enable)?;
    let mut cfg = state.config.lock().unwrap();
    cfg.panel_overdrive = enable;
    let _ = config::save_config(&cfg);
    Ok(res)
}

#[tauri::command]
fn apply_power_limits(
    state: State<'_, AppState>,
    pl1: u8,
    pl2: u8,
    gpu_boost: u8,
    gpu_temp: u8,
) -> Result<(), String> {
    acpi::set_power_limits(pl1, pl2, gpu_boost, gpu_temp)?;
    let mut cfg = state.config.lock().unwrap();
    cfg.cpu_pl1 = pl1;
    cfg.cpu_pl2 = pl2;
    cfg.gpu_dynamic_boost = gpu_boost;
    cfg.gpu_temp_target = gpu_temp;
    let _ = config::save_config(&cfg);
    Ok(())
}

#[tauri::command]
fn apply_fan_curve(
    state: State<'_, AppState>,
    is_gpu: bool,
    curve: FanCurve,
) -> Result<i32, String> {
    let res = acpi::set_fan_curve(is_gpu, &curve.temps, &curve.speeds)?;
    let mut cfg = state.config.lock().unwrap();
    if is_gpu {
        cfg.gpu_fan_curve = curve;
    } else {
        cfg.cpu_fan_curve = curve;
    }
    let _ = config::save_config(&cfg);
    Ok(res)
}

#[tauri::command]
fn get_display_info() -> DisplayInfo {
    display::get_display_info()
}

#[tauri::command]
fn set_refresh_rate(hz: u32) -> Result<u32, String> {
    display::set_refresh_rate(hz)
}

#[tauri::command]
fn apply_aura(state: State<'_, AppState>, aura_cfg: AuraConfig) -> Result<usize, String> {
    let res = aura::apply_aura(&aura_cfg)?;
    let mut cfg = state.config.lock().unwrap();
    cfg.aura = aura_cfg;
    let _ = config::save_config(&cfg);
    Ok(res)
}

#[tauri::command]
fn is_aura_present() -> bool {
    aura::is_aura_present()
}

#[tauri::command]
fn get_keystone_status(state: State<'_, AppState>) -> KeystoneStatus {
    let cfg = state.config.lock().unwrap().clone();
    let fresh = keystone::probe_now(&cfg);
    *state.keystone.lock().unwrap() = fresh.clone();
    fresh
}

#[tauri::command]
fn register_current_keystone(state: State<'_, AppState>) -> Result<String, String> {
    let cfg = state.config.lock().unwrap().clone();
    let st = keystone::probe_now(&cfg);
    if st.reader_name.is_none() {
        return Err("No NFC reader on this device. NFC Key is disabled.".into());
    }
    let uid = st
        .uid
        .ok_or_else(|| "No Keystone II detected in slot. Insert your Keystone first.".to_string())?;
    let mut cfg_mut = state.config.lock().unwrap();
    cfg_mut.keystone.registered_uid = Some(uid.clone());
    config::save_config(&cfg_mut)?;
    Ok(uid)
}

#[tauri::command]
fn test_keystone_action(state: State<'_, AppState>, kind: String) -> Result<String, String> {
    let cfg = state.config.lock().unwrap().clone();
    if keystone::probe_now(&cfg).reader_name.is_none() {
        return Err("No NFC reader on this device. NFC Key actions are disabled.".into());
    }
    if kind == "insert" {
        keystone::execute_insert_actions(&cfg);
        Ok("Executed Insert actions".into())
    } else {
        keystone::execute_remove_actions(&cfg);
        Ok("Executed Remove actions".into())
    }
}

#[tauri::command]
fn get_vault_status(state: State<'_, AppState>) -> VaultStatus {
    let letter = state.config.lock().unwrap().keystone.vault_drive_letter.clone();
    vault::get_vault_status(&letter)
}

#[tauri::command]
fn create_shadow_vault(state: State<'_, AppState>) -> Result<String, String> {
    let (size, letter) = {
        let cfg = state.config.lock().unwrap();
        (cfg.keystone.vault_size_mb, cfg.keystone.vault_drive_letter.clone())
    };
    vault::create_and_format_vault(size, &letter)
}

#[tauri::command]
fn mount_shadow_vault(state: State<'_, AppState>, open_explorer: bool) -> Result<String, String> {
    let letter = state.config.lock().unwrap().keystone.vault_drive_letter.clone();
    vault::mount_vault(&letter, open_explorer)
}

#[tauri::command]
fn unmount_shadow_vault() -> Result<String, String> {
    vault::unmount_vault()
}

fn set_window_active(w: &tauri::WebviewWindow, active: bool) {
    w.state::<AppState>().window_active.store(active, Ordering::Relaxed);
    let _ = w.emit("window-visibility", active);
    #[cfg(windows)]
    let _ = w.with_webview(move |wv| unsafe {
        let _ = wv.controller().SetIsVisible(active);
    });
}

fn restore_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        set_window_active(&w, true);
    }
}

#[tauri::command]
fn is_window_active(state: State<'_, AppState>) -> bool {
    state.window_active.load(Ordering::Relaxed)
}

pub fn run() {
    let started_minimized = std::env::args().any(|a| a == "--minimized");
    let window_active = Arc::new(AtomicBool::new(!started_minimized));
    let initial_cfg = config::load_config();
    let initial_ks = keystone::probe_now(&initial_cfg);
    let config_arc = Arc::new(Mutex::new(initial_cfg));
    let keystone_arc = Arc::new(Mutex::new(initial_ks));

    let cfg_for_setup = config_arc.clone();
    let ks_for_setup = keystone_arc.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            restore_main(app);
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(AppState {
            window_active: window_active.clone(),
            config: config_arc,
            keystone: keystone_arc,
            tray_menu: Mutex::new(None),
        })
        .setup(move |app| {
            // Started by the Windows Run entry with --minimized: stay in the tray.
            if started_minimized {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                    set_window_active(&w, false);
                }
            }

            // Do not require ATKACPI here: right after sign-in the driver may not be
            // ready yet, and the guard retries until it is.
            if hardware::detect_device_kind() == "laptop" {
                battery_guard::start(cfg_for_setup.clone());
            }

            // System Tray
            let open_i = MenuItem::with_id(app, "open", "SCAR COMMAND 열기", true, None::<&str>)?;
            let silent_i = MenuItem::with_id(app, "silent", "모드: 저소음 (Silent)", true, None::<&str>)?;
            let balanced_i = MenuItem::with_id(app, "balanced", "모드: 밸런스 (Balanced)", true, None::<&str>)?;
            let turbo_i = MenuItem::with_id(app, "turbo", "모드: 터보 (Turbo)", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "SCAR COMMAND 종료", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_i, &silent_i, &balanced_i, &turbo_i, &quit_i])?;
            *app.state::<AppState>().tray_menu.lock().unwrap() = Some(TrayMenuItems {
                open: open_i.clone(),
                silent: silent_i.clone(),
                balanced: balanced_i.clone(),
                turbo: turbo_i.clone(),
                quit: quit_i.clone(),
            });

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("SCAR COMMAND — ROG Strix SCAR")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => restore_main(app),
                    "silent" => { let _ = acpi::set_performance_mode(2); }
                    "balanced" => { let _ = acpi::set_performance_mode(0); }
                    "turbo" => { let _ = acpi::set_performance_mode(1); }
                    "quit" => { modules::keyboard_ctl::shutdown_hook(); app.exit(0); }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        restore_main(tray.app_handle());
                    }
                })
                .build(app)?;

            // Start 0%-CPU blocking WinSCard Keystone II monitor
            keystone::start_monitor(app.handle().clone(), cfg_for_setup.clone(), ks_for_setup.clone());
            modules::keyboard_ctl::apply_config(&cfg_for_setup.lock().unwrap().keyboard);

            // Start 2s background telemetry broadcaster
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut sys = System::new_all();
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    if !window_active.load(Ordering::Relaxed) {
                        continue;
                    }
                    let snap = telemetry::collect_telemetry(&mut sys);
                    if window_active.load(Ordering::Relaxed) {
                        let _ = handle.emit("telemetry-update", &snap);
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::Resized(_) = event {
                let active = window.is_visible().unwrap_or(false)
                    && !window.is_minimized().unwrap_or(false);
                if active != window.state::<AppState>().window_active.load(Ordering::Relaxed) {
                    if let Some(w) = window.get_webview_window("main") {
                        set_window_active(&w, active);
                    }
                }
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let minimize = window
                    .app_handle()
                    .state::<AppState>()
                    .config
                    .lock()
                    .unwrap()
                    .minimize_to_tray;
                if minimize {
                    api.prevent_close();
                    let _ = window.hide();
                    if let Some(w) = window.get_webview_window("main") {
                        set_window_active(&w, false);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            is_window_active,
            get_config,
            save_app_config,
            get_telemetry,
            get_hardware_info,
            get_capabilities,
            get_amd_gpu_telemetry,
            get_amd_gpu_settings,
            set_amd_gpu_settings,
            reset_amd_gpu_settings,
            get_amd_gpu_rgb,
            set_amd_gpu_rgb,
            fetch_asus_updates,
            open_external_url,
            get_autostart,
            set_autostart,
            set_tray_language,
            set_performance_mode,
            set_battery_limit,
            get_battery_limit_status,
            set_gpu_mode,
            set_panel_overdrive,
            apply_power_limits,
            apply_fan_curve,
            get_display_info,
            set_refresh_rate,
            apply_aura,
            is_aura_present,
            get_keystone_status,
            register_current_keystone,
            test_keystone_action,
            get_vault_status,
            create_shadow_vault,
            mount_shadow_vault,
            unmount_shadow_vault,
            get_power_options,
            set_power_plan,
            set_cpu_boost_mode,
            set_power_timeouts,
            set_lid_action,
            get_msi_keyboard_status,
            set_msi_keyboard_rgb,
            get_razer_mouse_status,
            set_razer_dpi,
            set_razer_polling_rate,
            set_razer_rgb,
            get_keyboard_devices,
            get_keyboard_ctl_config,
            set_keyboard_ctl_config,
            get_net_stabilize_status,
            apply_net_stabilize,
            scan_catalog_drivers,
            install_catalog_driver,
            install_all_catalog_drivers,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SCAR COMMAND");
}

#[cfg(test)]
mod hw_tests {
    use super::*;

    #[test]
    fn live_g733cx_hardware_readouts() {
        let snap = acpi::read_snapshot();
        println!("LIVE ACPI: {:?}", snap);
        assert!(snap.available, "ATKACPI should be available on G733CX");

        let aura_ok = aura::is_aura_present();
        println!("LIVE AURA HID (VID_0B05): {}", aura_ok);
        assert!(aura_ok, "ASUS Aura HID VID_0B05&PID_19B6 should be present");

        let gpu = telemetry::query_nvidia();
        println!("LIVE NVIDIA GPU: {:?}", gpu);
        assert!(gpu.is_some(), "RTX 3080 Ti should return telemetry");

        let disp = display::get_display_info();
        println!("LIVE DISPLAY: {:?}", disp);
        assert!(disp.current_hz >= 60);

        let cfg = config::AppConfig::default();
        let ks = keystone::probe_now(&cfg);
        println!("LIVE KEYSTONE II: {:?}", ks);
        assert!(ks.reader_name.is_some(), "NFC reader should be detected");
    }
}
