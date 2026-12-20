use crate::acpi;
use crate::aura;
use crate::config::{AppConfig, AuraConfig};
use crate::vault;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeystoneStatus {
    pub reader_name: Option<String>,
    pub present: bool,
    pub uid: Option<String>,
    pub authorized: bool,
    pub last_event: String,
}

#[cfg(windows)]
mod scard {
    use super::*;
    use std::ffi::c_void;

    const SCARD_SCOPE_SYSTEM: u32 = 2;
    const SCARD_SHARE_SHARED: u32 = 2;
    const SCARD_PROTOCOL_T0: u32 = 1;
    const SCARD_PROTOCOL_T1: u32 = 2;
    const SCARD_LEAVE_CARD: u32 = 0;
    const SCARD_STATE_UNAWARE: u32 = 0x0000_0000;
    const SCARD_STATE_EMPTY: u32 = 0x0000_0010;
    const SCARD_STATE_PRESENT: u32 = 0x0000_0020;

    #[repr(C)]
    struct SCardIoRequest {
        dw_protocol: u32,
        cb_pci_length: u32,
    }

    #[repr(C)]
    struct SCardReaderStateW {
        sz_reader: *const u16,
        pv_user_data: *mut c_void,
        dw_current_state: u32,
        dw_event_state: u32,
        cb_atr: u32,
        rgb_atr: [u8; 36],
    }

    #[link(name = "winscard")]
    extern "system" {
        fn SCardEstablishContext(
            dw_scope: u32,
            pv_reserved1: *const c_void,
            pv_reserved2: *const c_void,
            ph_context: *mut usize,
        ) -> i32;
        fn SCardReleaseContext(h_context: usize) -> i32;
        fn SCardListReadersW(
            h_context: usize,
            msz_groups: *const u16,
            msz_readers: *mut u16,
            pcch_readers: *mut u32,
        ) -> i32;
        fn SCardGetStatusChangeW(
            h_context: usize,
            dw_timeout: u32,
            rg_reader_states: *mut SCardReaderStateW,
            c_readers: u32,
        ) -> i32;
        fn SCardConnectW(
            h_context: usize,
            sz_reader: *const u16,
            dw_share_mode: u32,
            dw_preferred_protocols: u32,
            ph_card: *mut usize,
            pdw_active_protocol: *mut u32,
        ) -> i32;
        fn SCardDisconnect(h_card: usize, dw_disposition: u32) -> i32;
        fn SCardTransmit(
            h_card: usize,
            pio_send_pci: *const SCardIoRequest,
            pb_send_buffer: *const u8,
            cb_send_length: u32,
            pio_recv_pci: *mut SCardIoRequest,
            pb_recv_buffer: *mut u8,
            pcb_recv_length: *mut u32,
        ) -> i32;
    }

    pub fn read_uid_once(ctx: usize, reader_w: &[u16]) -> Option<String> {
        unsafe {
            let mut card: usize = 0;
            let mut proto: u32 = 0;
            let rc = SCardConnectW(
                ctx,
                reader_w.as_ptr(),
                SCARD_SHARE_SHARED,
                SCARD_PROTOCOL_T0 | SCARD_PROTOCOL_T1,
                &mut card,
                &mut proto,
            );
            if rc != 0 {
                return None;
            }
            let pci = SCardIoRequest {
                dw_protocol: proto,
                cb_pci_length: std::mem::size_of::<SCardIoRequest>() as u32,
            };
            let apdu: [u8; 5] = [0xFF, 0xCA, 0x00, 0x00, 0x00];
            let mut recv = [0u8; 64];
            let mut rlen: u32 = recv.len() as u32;
            let trc = SCardTransmit(
                card,
                &pci,
                apdu.as_ptr(),
                apdu.len() as u32,
                std::ptr::null_mut(),
                recv.as_mut_ptr(),
                &mut rlen,
            );
            SCardDisconnect(card, SCARD_LEAVE_CARD);
            if trc == 0
                && rlen >= 2
                && recv[(rlen - 2) as usize] == 0x90
                && recv[(rlen - 1) as usize] == 0x00
            {
                let uid_bytes = &recv[..(rlen - 2) as usize];
                let hex = uid_bytes
                    .iter()
                    .map(|b| format!("{:02X}", b))
                    .collect::<Vec<_>>()
                    .join(":");
                return Some(hex);
            }
            None
        }
    }

    pub fn find_first_reader(ctx: usize) -> Option<(String, Vec<u16>)> {
        unsafe {
            let mut len: u32 = 0;
            if SCardListReadersW(ctx, std::ptr::null(), std::ptr::null_mut(), &mut len) != 0
                || len == 0
            {
                return None;
            }
            let mut buf = vec![0u16; len as usize];
            if SCardListReadersW(ctx, std::ptr::null(), buf.as_mut_ptr(), &mut len) != 0 {
                return None;
            }
            let end = buf.iter().position(|&c| c == 0).unwrap_or(0);
            if end == 0 {
                return None;
            }
            let name = String::from_utf16_lossy(&buf[..end]);
            let mut w = buf[..end].to_vec();
            w.push(0);
            Some((name, w))
        }
    }

    pub fn probe_now(cfg: &AppConfig) -> KeystoneStatus {
        unsafe {
            let mut ctx: usize = 0;
            if SCardEstablishContext(SCARD_SCOPE_SYSTEM, std::ptr::null(), std::ptr::null(), &mut ctx)
                != 0
            {
                return KeystoneStatus {
                    reader_name: None,
                    present: false,
                    uid: None,
                    authorized: false,
                    last_event: "WinSCard unavailable".into(),
                };
            }
            let result = if let Some((name, w)) = find_first_reader(ctx) {
                let mut state: SCardReaderStateW = std::mem::zeroed();
                state.sz_reader = w.as_ptr();
                state.dw_current_state = SCARD_STATE_UNAWARE;
                let _ = SCardGetStatusChangeW(ctx, 100, &mut state, 1);
                let present = (state.dw_event_state & SCARD_STATE_PRESENT) != 0;
                let uid = if present { read_uid_once(ctx, &w) } else { None };
                let authorized = is_uid_authorized(cfg, uid.as_deref());
                KeystoneStatus {
                    reader_name: Some(name),
                    present,
                    uid,
                    authorized,
                    last_event: if present {
                        "Keystone detected".into()
                    } else {
                        "Slot empty".into()
                    },
                }
            } else {
                KeystoneStatus {
                    reader_name: None,
                    present: false,
                    uid: None,
                    authorized: false,
                    last_event: "No NFC/SmartCard reader found".into(),
                }
            };
            SCardReleaseContext(ctx);
            result
        }
    }

    pub fn run_monitor_loop(
        app: AppHandle,
        config_arc: Arc<Mutex<AppConfig>>,
        status_arc: Arc<Mutex<KeystoneStatus>>,
    ) {
        std::thread::spawn(move || loop {
            unsafe {
                let mut ctx: usize = 0;
                if SCardEstablishContext(
                    SCARD_SCOPE_SYSTEM,
                    std::ptr::null(),
                    std::ptr::null(),
                    &mut ctx,
                ) != 0
                {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    continue;
                }
                let Some((reader_name, reader_w)) = find_first_reader(ctx) else {
                    SCardReleaseContext(ctx);
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    continue;
                };

                let mut state: SCardReaderStateW = std::mem::zeroed();
                state.sz_reader = reader_w.as_ptr();
                state.dw_current_state = SCARD_STATE_UNAWARE;
                let mut prev_present: Option<bool> = None;

                loop {
                    let rc = SCardGetStatusChangeW(ctx, 5000, &mut state, 1);
                    if rc == 0x8010000A_u32 as i32 {
                        continue;
                    }
                    if rc != 0 {
                        break;
                    }
                    state.dw_current_state = state.dw_event_state;
                    let is_present = (state.dw_event_state & SCARD_STATE_PRESENT) != 0;
                    let is_empty = (state.dw_event_state & SCARD_STATE_EMPTY) != 0;

                    if !is_present && !is_empty {
                        continue;
                    }
                    if prev_present == Some(is_present) {
                        continue;
                    }
                    let is_initial = prev_present.is_none();
                    prev_present = Some(is_present);

                    let uid = if is_present {
                        std::thread::sleep(std::time::Duration::from_millis(80));
                        read_uid_once(ctx, &reader_w)
                    } else {
                        None
                    };

                    let cfg_snapshot = config_arc.lock().unwrap().clone();
                    let authorized = is_uid_authorized(&cfg_snapshot, uid.as_deref());
                    let event_label: String = if is_initial {
                        if is_present {
                            "Keystone present on startup".into()
                        } else {
                            "Slot empty".into()
                        }
                    } else if is_present {
                        if authorized {
                            "KEYSTONE INSERTED (AUTHORIZED)".into()
                        } else {
                            "KEYSTONE INSERTED (UNAUTHORIZED UID)".into()
                        }
                    } else {
                        "KEYSTONE REMOVED".into()
                    };

                    let st = KeystoneStatus {
                        reader_name: Some(reader_name.clone()),
                        present: is_present,
                        uid: uid.clone(),
                        authorized,
                        last_event: event_label.clone(),
                    };
                    *status_arc.lock().unwrap() = st.clone();
                    let _ = app.emit("keystone-event", &st);

                    if !is_initial && cfg_snapshot.keystone.enabled {
                        if is_present && authorized {
                            execute_insert_actions(&cfg_snapshot);
                        } else if !is_present {
                            execute_remove_actions(&cfg_snapshot);
                        }
                    }
                }
                SCardReleaseContext(ctx);
                std::thread::sleep(std::time::Duration::from_secs(2));
            }
        });
    }
}

#[cfg(not(windows))]
mod scard {
    use super::*;
    pub fn probe_now(_cfg: &AppConfig) -> KeystoneStatus {
        KeystoneStatus {
            reader_name: None,
            present: false,
            uid: None,
            authorized: false,
            last_event: "Windows only".into(),
        }
    }
    pub fn run_monitor_loop(
        _app: AppHandle,
        _c: Arc<Mutex<AppConfig>>,
        _s: Arc<Mutex<KeystoneStatus>>,
    ) {
    }
}

pub fn is_uid_authorized(cfg: &AppConfig, uid: Option<&str>) -> bool {
    if !cfg.keystone.restrict_to_registered_uid {
        return true;
    }
    match (&cfg.keystone.registered_uid, uid) {
        (Some(reg), Some(cur)) => reg.eq_ignore_ascii_case(cur),
        (None, _) => true,
        _ => false,
    }
}

pub fn execute_insert_actions(cfg: &AppConfig) {
    if probe_now(cfg).reader_name.is_none() {
        return; // No NFC reader hardware: NFC Key actions are disabled on this device
    }
    let act = &cfg.keystone.insert_actions;
    if act.switch_perf_mode {
        let _ = acpi::set_performance_mode(act.perf_mode);
    }
    if act.switch_aura {
        let a = AuraConfig {
            mode: act.aura_mode.clone(),
            primary_color: act.aura_color.clone(),
            secondary_color: cfg.aura.secondary_color.clone(),
            brightness: act.aura_brightness,
            speed: cfg.aura.speed.clone(),
        };
        let _ = aura::apply_aura(&a);
    }
    if act.mount_shadow_vault {
        let _ = vault::mount_vault(&cfg.keystone.vault_drive_letter, act.open_vault_explorer);
    }
    if act.launch_app {
        vault::launch_custom_app(&act.launch_app_path);
    }
}

pub fn execute_remove_actions(cfg: &AppConfig) {
    if probe_now(cfg).reader_name.is_none() {
        return; // No NFC reader hardware: NFC Key actions are disabled on this device
    }
    let act = &cfg.keystone.remove_actions;
    if act.unmount_shadow_vault {
        let _ = vault::unmount_vault();
    }
    if act.minimize_all_windows {
        vault::minimize_all_windows();
    }
    if act.switch_perf_mode {
        let _ = acpi::set_performance_mode(act.perf_mode);
    }
    if act.dim_or_off_aura {
        let _ = aura::apply_brightness(act.aura_brightness);
    }
    if act.lock_workstation {
        vault::lock_workstation();
    }
}

pub fn probe_now(cfg: &AppConfig) -> KeystoneStatus {
    scard::probe_now(cfg)
}

pub fn start_monitor(
    app: AppHandle,
    config_arc: Arc<Mutex<AppConfig>>,
    status_arc: Arc<Mutex<KeystoneStatus>>,
) {
    scard::run_monitor_loop(app, config_arc, status_arc);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn live_hardware_probe_and_uid_auth() {
        let mut cfg = AppConfig::default();
        let st = probe_now(&cfg);
        println!("Live Keystone probe: {:?}", st);
        cfg.keystone.restrict_to_registered_uid = true;
        cfg.keystone.registered_uid = Some("C8:95:4C:4F:08:01:04:E0".into());
        assert!(is_uid_authorized(&cfg, Some("c8:95:4c:4f:08:01:04:e0")));
        assert!(!is_uid_authorized(&cfg, Some("AA:BB:CC:DD")));
    }
}
