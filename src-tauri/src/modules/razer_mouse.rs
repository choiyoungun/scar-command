//! Vendor-neutral Razer Mouse USB HID control module (zero Synapse required).
//! Uses standard 90-byte Razer USB HID Feature Reports via Windows `HidD_SetFeature` / `HidD_GetFeature`.
use serde::{Deserialize, Serialize};

pub const RAZER_VID: u16 = 0x1532;
pub const RAZER_REPORT_LEN: usize = 90;
pub const RAZER_HID_BUF_LEN: usize = 91; // 1-byte Report ID (0x00) + 90-byte report

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RazerMouseStatus {
    pub connected: bool,
    pub device_name: String,
    pub pid: u16,
    /// "wired" | "wireless"
    pub connection_type: String,
    pub battery_pct: Option<u8>,
    pub charging: Option<bool>,
    pub dpi_x: Option<u16>,
    pub dpi_y: Option<u16>,
    pub polling_rate_hz: Option<u16>,
    pub logo_brightness: Option<u8>,
    pub rgb_supported: bool,
}

impl Default for RazerMouseStatus {
    fn default() -> Self {
        Self {
            connected: false,
            device_name: String::new(),
            pid: 0,
            connection_type: "wired".into(),
            battery_pct: None,
            charging: None,
            dpi_x: None,
            dpi_y: None,
            polling_rate_hz: None,
            logo_brightness: None,
            rgb_supported: false,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct KnownRazerMouse {
    pub pid: u16,
    pub name: &'static str,
    pub wireless: bool,
    pub transaction_id: u8,
    pub has_rgb: bool,
}

pub const KNOWN_RAZER_MICE: &[KnownRazerMouse] = &[
    KnownRazerMouse { pid: 0x007A, name: "Razer Viper Ultimate", wireless: false, transaction_id: 0x3F, has_rgb: true },
    KnownRazerMouse { pid: 0x007B, name: "Razer Viper Ultimate", wireless: true, transaction_id: 0x3F, has_rgb: true },
    KnownRazerMouse { pid: 0x0078, name: "Razer Viper", wireless: false, transaction_id: 0x3F, has_rgb: true },
    KnownRazerMouse { pid: 0x008A, name: "Razer Viper Mini", wireless: false, transaction_id: 0x1F, has_rgb: true },
    KnownRazerMouse { pid: 0x00A5, name: "Razer Viper V2 Pro", wireless: false, transaction_id: 0x1F, has_rgb: false },
    KnownRazerMouse { pid: 0x00A6, name: "Razer Viper V2 Pro", wireless: true, transaction_id: 0x1F, has_rgb: false },
    KnownRazerMouse { pid: 0x00C0, name: "Razer Viper V3 Pro", wireless: false, transaction_id: 0x1F, has_rgb: false },
    KnownRazerMouse { pid: 0x00C1, name: "Razer Viper V3 Pro", wireless: true, transaction_id: 0x1F, has_rgb: false },
    KnownRazerMouse { pid: 0x0084, name: "Razer DeathAdder V2", wireless: false, transaction_id: 0x3F, has_rgb: true },
    KnownRazerMouse { pid: 0x007C, name: "Razer DeathAdder V2 Pro", wireless: false, transaction_id: 0x3F, has_rgb: true },
    KnownRazerMouse { pid: 0x007D, name: "Razer DeathAdder V2 Pro", wireless: true, transaction_id: 0x3F, has_rgb: true },
    KnownRazerMouse { pid: 0x00B6, name: "Razer DeathAdder V3 Pro", wireless: false, transaction_id: 0x1F, has_rgb: false },
    KnownRazerMouse { pid: 0x00B7, name: "Razer DeathAdder V3 Pro", wireless: true, transaction_id: 0x1F, has_rgb: false },
    KnownRazerMouse { pid: 0x0086, name: "Razer Basilisk Ultimate", wireless: false, transaction_id: 0x3F, has_rgb: true },
    KnownRazerMouse { pid: 0x0088, name: "Razer Basilisk Ultimate", wireless: true, transaction_id: 0x3F, has_rgb: true },
    KnownRazerMouse { pid: 0x0083, name: "Razer Basilisk X HyperSpeed", wireless: true, transaction_id: 0x1F, has_rgb: false },
    KnownRazerMouse { pid: 0x0099, name: "Razer Basilisk V3", wireless: false, transaction_id: 0x1F, has_rgb: true },
    KnownRazerMouse { pid: 0x00AA, name: "Razer Basilisk V3 Pro", wireless: false, transaction_id: 0x1F, has_rgb: true },
    KnownRazerMouse { pid: 0x00AB, name: "Razer Basilisk V3 Pro", wireless: true, transaction_id: 0x1F, has_rgb: true },
    KnownRazerMouse { pid: 0x0094, name: "Razer Orochi V2", wireless: true, transaction_id: 0x1F, has_rgb: false },
    KnownRazerMouse { pid: 0x008F, name: "Razer Naga X", wireless: false, transaction_id: 0x1F, has_rgb: true },
    KnownRazerMouse { pid: 0x0090, name: "Razer Naga Pro", wireless: false, transaction_id: 0x3F, has_rgb: true },
    KnownRazerMouse { pid: 0x0091, name: "Razer Naga Pro", wireless: true, transaction_id: 0x3F, has_rgb: true },
];

pub fn lookup_razer_mouse(pid: u16) -> Option<KnownRazerMouse> {
    KNOWN_RAZER_MICE.iter().copied().find(|m| m.pid == pid)
}

/// Calculate standard Razer 90-byte report CRC8 (XOR of report bytes 2..=87).
pub fn calculate_crc(report: &[u8; RAZER_REPORT_LEN]) -> u8 {
    let mut crc = 0u8;
    for &b in &report[2..88] {
        crc ^= b;
    }
    crc
}

/// Build a 91-byte Windows HID Feature Report buffer (leading 0x00 report ID + 90-byte Razer packet).
pub fn build_razer_packet(
    transaction_id: u8,
    command_class: u8,
    command_id: u8,
    data_size: u8,
    args: &[u8],
) -> [u8; RAZER_HID_BUF_LEN] {
    let mut report = [0u8; RAZER_REPORT_LEN];
    report[0] = 0x00; // status: new command
    report[1] = transaction_id;
    report[2] = 0x00; // remaining packets high
    report[3] = 0x00; // remaining packets low
    report[4] = 0x00; // protocol type
    report[5] = data_size;
    report[6] = command_class;
    report[7] = command_id;
    let copy_len = args.len().min(80);
    report[8..8 + copy_len].copy_from_slice(&args[..copy_len]);
    report[88] = calculate_crc(&report);
    report[89] = 0x00;

    let mut buf = [0u8; RAZER_HID_BUF_LEN];
    buf[0] = 0x00; // Windows HID Report ID
    buf[1..].copy_from_slice(&report);
    buf
}

pub fn decode_battery_pct(raw_val: u8) -> u8 {
    ((raw_val as f32 / 255.0) * 100.0).round().clamp(0.0, 100.0) as u8
}

pub fn decode_polling_rate(code: u8) -> Option<u16> {
    match code {
        0x01 => Some(1000),
        0x02 => Some(500),
        0x08 => Some(125),
        _ => None,
    }
}

pub fn encode_polling_rate(hz: u16) -> Result<u8, String> {
    match hz {
        1000 => Ok(0x01),
        500 => Ok(0x02),
        125 => Ok(0x08),
        _ => Err(format!("Unsupported polling rate {} Hz (use 125, 500, or 1000)", hz)),
    }
}

pub fn parse_dpi_response(buf: &[u8; RAZER_HID_BUF_LEN]) -> Option<(u16, u16)> {
    // buf[1] = status (0x02 = success), buf[9..] = args[0..]
    if buf[1] != 0x02 {
        return None;
    }
    let dpi_x = u16::from_be_bytes([buf[10], buf[11]]);
    let dpi_y = u16::from_be_bytes([buf[12], buf[13]]);
    if dpi_x == 0 || dpi_x > 35000 {
        return None;
    }
    Some((dpi_x, if dpi_y == 0 { dpi_x } else { dpi_y }))
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::time::Duration;
    use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
        SetupDiDestroyDeviceInfoList, SetupDiEnumDeviceInterfaces, SetupDiGetClassDevsW,
        SetupDiGetDeviceInterfaceDetailW, DIGCF_DEVICEINTERFACE, DIGCF_PRESENT,
        SP_DEVICE_INTERFACE_DATA, SP_DEVICE_INTERFACE_DETAIL_DATA_W,
    };
    use windows_sys::Win32::Devices::HumanInterfaceDevice::{
        HidD_FreePreparsedData, HidD_GetAttributes, HidD_GetFeature, HidD_GetHidGuid,
        HidD_GetPreparsedData, HidD_SetFeature, HidP_GetCaps, HIDD_ATTRIBUTES, HIDP_CAPS,
    };
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_GENERIC_READ, FILE_GENERIC_WRITE,
        FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };

    #[derive(Clone)]
    struct RazerHidDevice {
        path: Vec<u16>,
        pid: u16,
        _feature_len: u16,
        mi_score: u8,
    }

    fn enumerate_razer_mice() -> Vec<RazerHidDevice> {
        let mut found = Vec::new();
        unsafe {
            let mut guid = std::mem::zeroed();
            HidD_GetHidGuid(&mut guid);
            let dev_info = SetupDiGetClassDevsW(
                &guid,
                std::ptr::null(),
                std::ptr::null_mut(),
                DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
            );
            if dev_info == INVALID_HANDLE_VALUE as isize {
                return found;
            }
            let mut idx = 0u32;
            loop {
                let mut if_data: SP_DEVICE_INTERFACE_DATA = std::mem::zeroed();
                if_data.cbSize = std::mem::size_of::<SP_DEVICE_INTERFACE_DATA>() as u32;
                if SetupDiEnumDeviceInterfaces(dev_info, std::ptr::null(), &guid, idx, &mut if_data) == 0 {
                    break;
                }
                idx += 1;

                let mut req_size = 0u32;
                SetupDiGetDeviceInterfaceDetailW(
                    dev_info,
                    &if_data,
                    std::ptr::null_mut(),
                    0,
                    &mut req_size,
                    std::ptr::null_mut(),
                );
                if req_size == 0 {
                    continue;
                }
                let mut buf = vec![0u8; req_size as usize];
                let detail = buf.as_mut_ptr() as *mut SP_DEVICE_INTERFACE_DETAIL_DATA_W;
                (*detail).cbSize = std::mem::size_of::<SP_DEVICE_INTERFACE_DETAIL_DATA_W>() as u32;
                if SetupDiGetDeviceInterfaceDetailW(
                    dev_info,
                    &if_data,
                    detail,
                    req_size,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                ) == 0
                {
                    continue;
                }
                let path_ptr = &(*detail).DevicePath as *const u16;
                let mut len = 0usize;
                while *path_ptr.add(len) != 0 {
                    len += 1;
                }
                let mut path_u16 = Vec::with_capacity(len + 1);
                for i in 0..len {
                    path_u16.push(*path_ptr.add(i));
                }
                path_u16.push(0);

                let path_str = String::from_utf16_lossy(&path_u16[..len]).to_ascii_lowercase();
                if !path_str.contains("vid_1532") {
                    continue;
                }

                // Open with access=0 first to inspect attributes & feature report length without blocking
                let h = CreateFileW(
                    path_u16.as_ptr(),
                    0,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    std::ptr::null(),
                    OPEN_EXISTING,
                    FILE_ATTRIBUTE_NORMAL,
                    std::ptr::null_mut(),
                );
                if h == INVALID_HANDLE_VALUE {
                    continue;
                }
                let mut attrs: HIDD_ATTRIBUTES = std::mem::zeroed();
                attrs.Size = std::mem::size_of::<HIDD_ATTRIBUTES>() as u32;
                let mut pid = 0u16;
                let mut ok_vid = false;
                if HidD_GetAttributes(h, &mut attrs) != 0 && attrs.VendorID == RAZER_VID {
                    ok_vid = true;
                    pid = attrs.ProductID;
                }

                let mut feature_len = 0u16;
                let mut ppd: isize = 0;
                if ok_vid && HidD_GetPreparsedData(h, &mut ppd) != 0 {
                    let mut caps: HIDP_CAPS = std::mem::zeroed();
                    if HidP_GetCaps(ppd, &mut caps) != 0 {
                        feature_len = caps.FeatureReportByteLength;
                    }
                    HidD_FreePreparsedData(ppd);
                }
                CloseHandle(h);

                if !ok_vid {
                    continue;
                }
                // Only include known Razer mice (or interfaces with 91-byte feature reports)
                if lookup_razer_mouse(pid).is_none() && feature_len != RAZER_HID_BUF_LEN as u16 {
                    continue;
                }
                let mi_score = if feature_len == RAZER_HID_BUF_LEN as u16 {
                    100
                } else if path_str.contains("mi_00") {
                    50
                } else if path_str.contains("mi_02") {
                    30
                } else {
                    10
                };
                found.push(RazerHidDevice {
                    path: path_u16,
                    pid,
                    _feature_len: feature_len,
                    mi_score,
                });
            }
            SetupDiDestroyDeviceInfoList(dev_info);
        }

        // Prefer 91-byte feature report interfaces first, and wired over wireless if both present
        found.sort_by(|a, b| {
            let a_wired = lookup_razer_mouse(a.pid).map(|m| !m.wireless).unwrap_or(true);
            let b_wired = lookup_razer_mouse(b.pid).map(|m| !m.wireless).unwrap_or(true);
            b.mi_score
                .cmp(&a.mi_score)
                .then_with(|| b_wired.cmp(&a_wired))
        });
        found
    }

    /// Serializes all Razer feature-report transactions in this process so a background
    /// status refresh can never interleave with an RGB/DPI/polling command and leave a
    /// stale response in the device's feature-report buffer.
    static HID_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn send_feature_report(
        dev: &RazerHidDevice,
        req: &[u8; RAZER_HID_BUF_LEN],
    ) -> Option<[u8; RAZER_HID_BUF_LEN]> {
        let _guard = HID_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let wireless = lookup_razer_mouse(dev.pid).map(|m| m.wireless).unwrap_or(false);
        // Wireless receivers need ~60 ms before the response is ready (OpenRazer waits 59.9 ms
        // for the Viper Ultimate receiver); wired links answer within ~25 ms.
        let first_delay = if wireless { 60 } else { 25 };
        let max_rounds = if wireless { 4 } else { 3 };
        unsafe {
            // Try read/write handle first, fall back to access=0 (some Razer HID mouse interfaces require 0 on Windows)
            let mut h = CreateFileW(
                dev.path.as_ptr(),
                FILE_GENERIC_READ | FILE_GENERIC_WRITE,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                std::ptr::null(),
                OPEN_EXISTING,
                FILE_ATTRIBUTE_NORMAL,
                std::ptr::null_mut(),
            );
            if h == INVALID_HANDLE_VALUE {
                h = CreateFileW(
                    dev.path.as_ptr(),
                    0,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    std::ptr::null(),
                    OPEN_EXISTING,
                    FILE_ATTRIBUTE_NORMAL,
                    std::ptr::null_mut(),
                );
            }
            if h == INVALID_HANDLE_VALUE {
                return None;
            }

            let mut result = None;
            'rounds: for round in 0..max_rounds {
                if round > 0 {
                    // Back off before re-sending (wireless sleep wake-up / busy dongle)
                    std::thread::sleep(Duration::from_millis(if wireless { 60 } else { 30 }));
                }
                let ok_set = HidD_SetFeature(
                    h,
                    req.as_ptr() as *const _,
                    RAZER_HID_BUF_LEN as u32,
                );
                if ok_set == 0 {
                    continue 'rounds;
                }

                // Poll the response; keep polling on busy / not-ready / stale reports.
                for attempt in 0..5 {
                    let delay = if attempt == 0 { first_delay } else { 20 };
                    std::thread::sleep(Duration::from_millis(delay));
                    let mut resp = [0u8; RAZER_HID_BUF_LEN];
                    resp[0] = 0x00;
                    let ok_get = HidD_GetFeature(
                        h,
                        resp.as_mut_ptr() as *mut _,
                        RAZER_HID_BUF_LEN as u32,
                    );
                    if ok_get == 0 {
                        continue;
                    }
                    // Response must echo this request (class, command, transaction id);
                    // otherwise it is a stale report from an earlier command.
                    let matches = resp[7] == req[7] && resp[8] == req[8] && resp[2] == req[2];
                    if !matches {
                        continue;
                    }
                    match resp[1] {
                        // 0x02 = success
                        0x02 => {
                            result = Some(resp);
                            break 'rounds;
                        }
                        // 0x01 = busy, 0x00 = not ready yet: poll again
                        0x01 | 0x00 => continue,
                        // 0x04 = timeout / no response (common on wireless dongles): re-send
                        0x04 => continue 'rounds,
                        // 0x03 = failure, 0x05 = not supported, others: definitive
                        _ => break 'rounds,
                    }
                }
                // Stayed busy / stale for all polls: re-send
            }
            CloseHandle(h);
            result
        }
    }

    fn send_with_tx_fallback(
        dev: &RazerHidDevice,
        preferred_tx: u8,
        class: u8,
        cmd: u8,
        data_size: u8,
        args: &[u8],
    ) -> Option<[u8; RAZER_HID_BUF_LEN]> {
        let pkt = build_razer_packet(preferred_tx, class, cmd, data_size, args);
        if let Some(resp) = send_feature_report(dev, &pkt) {
            return Some(resp);
        }
        let alt_tx = if preferred_tx == 0x3F { 0x1F } else { 0x3F };
        let pkt2 = build_razer_packet(alt_tx, class, cmd, data_size, args);
        send_feature_report(dev, &pkt2)
    }

    /// Find the first Razer HID interface that actively responds to a probe (or first detected device).
    fn select_active_device() -> Option<(RazerHidDevice, u8)> {
        let devs = enumerate_razer_mice();
        if devs.is_empty() {
            return None;
        }
        // Probe for an interface that actually responds to Get DPI or Get Polling Rate
        for dev in &devs {
            let tx = lookup_razer_mouse(dev.pid).map(|m| m.transaction_id).unwrap_or(0x3F);
            if send_with_tx_fallback(dev, tx, 0x04, 0x85, 0x07, &[0x01]).is_some()
                || send_with_tx_fallback(dev, tx, 0x00, 0x85, 0x01, &[]).is_some()
                || send_with_tx_fallback(dev, tx, 0x07, 0x80, 0x02, &[]).is_some()
            {
                return Some((dev.clone(), tx));
            }
        }
        // Fallback: return first detected Razer mouse even if sleeping/unresponsive
        let first = devs[0].clone();
        let tx = lookup_razer_mouse(first.pid).map(|m| m.transaction_id).unwrap_or(0x3F);
        Some((first, tx))
    }

    pub fn is_present() -> bool {
        !enumerate_razer_mice().is_empty()
    }

    pub fn read_status() -> RazerMouseStatus {
        let Some((dev, tx)) = select_active_device() else {
            return RazerMouseStatus::default();
        };
        let meta = lookup_razer_mouse(dev.pid);
        let mut status = RazerMouseStatus {
            connected: true,
            device_name: meta
                .map(|m| m.name.to_string())
                .unwrap_or_else(|| format!("Razer Mouse (PID 0x{:04X})", dev.pid)),
            pid: dev.pid,
            connection_type: if meta.map(|m| m.wireless).unwrap_or(false) {
                "wireless".into()
            } else {
                "wired".into()
            },
            battery_pct: None,
            charging: None,
            dpi_x: None,
            dpi_y: None,
            polling_rate_hz: None,
            logo_brightness: None,
            rgb_supported: meta.map(|m| m.has_rgb).unwrap_or(true),
        };

        if let Some(resp) = send_with_tx_fallback(&dev, tx, 0x07, 0x80, 0x02, &[]) {
            status.battery_pct = Some(decode_battery_pct(resp[10]));
        }
        if let Some(resp) = send_with_tx_fallback(&dev, tx, 0x07, 0x84, 0x02, &[]) {
            status.charging = Some(resp[10] != 0);
        }
        if let Some(resp) = send_with_tx_fallback(&dev, tx, 0x04, 0x85, 0x07, &[0x01]) {
            if let Some((dx, dy)) = parse_dpi_response(&resp) {
                status.dpi_x = Some(dx);
                status.dpi_y = Some(dy);
            }
        }
        if let Some(resp) = send_with_tx_fallback(&dev, tx, 0x00, 0x85, 0x01, &[]) {
            status.polling_rate_hz = decode_polling_rate(resp[9]);
        }
        if status.rgb_supported {
            if let Some(resp) = send_with_tx_fallback(&dev, tx, 0x0F, 0x84, 0x03, &[0x01, 0x04, 0x00]) {
                status.logo_brightness = Some(resp[11]);
            }
        }
        status
    }

    pub fn set_dpi(dpi_x: u16, dpi_y: u16) -> Result<RazerMouseStatus, String> {
        let (dev, tx) = select_active_device().ok_or("No Razer mouse detected")?;
        let dx = dpi_x.clamp(100, 20000);
        let dy = dpi_y.clamp(100, 20000);
        let [xh, xl] = dx.to_be_bytes();
        let [yh, yl] = dy.to_be_bytes();
        let args = [0x01, xh, xl, yh, yl, 0x00, 0x00];
        send_with_tx_fallback(&dev, tx, 0x04, 0x05, 0x07, &args)
            .ok_or_else(|| "Razer mouse did not acknowledge Set DPI command".to_string())?;
        Ok(read_status())
    }

    pub fn set_polling_rate(hz: u16) -> Result<RazerMouseStatus, String> {
        let code = encode_polling_rate(hz)?;
        let (dev, tx) = select_active_device().ok_or("No Razer mouse detected")?;
        send_with_tx_fallback(&dev, tx, 0x00, 0x05, 0x01, &[code])
            .ok_or_else(|| "Razer mouse did not acknowledge Set Polling Rate command".to_string())?;
        Ok(read_status())
    }

    pub fn set_logo_rgb(
        mode: &str,
        r: u8,
        g: u8,
        b: u8,
        brightness: u8,
    ) -> Result<RazerMouseStatus, String> {
        let (dev, tx) = select_active_device().ok_or("No Razer mouse detected")?;
        // Set brightness first (VARSTORE=0x01, LOGO_LED=0x04)
        let _ = send_with_tx_fallback(&dev, tx, 0x0F, 0x04, 0x03, &[0x01, 0x04, brightness]);
        if lookup_razer_mouse(dev.pid).map(|m| m.wireless).unwrap_or(false) {
            // Give the wireless link time to settle before the effect command
            std::thread::sleep(std::time::Duration::from_millis(40));
        }

        let res = match mode {
            "off" => send_with_tx_fallback(&dev, tx, 0x0F, 0x02, 0x06, &[0x01, 0x04, 0x00, 0x00, 0x00, 0x00]),
            "static" => send_with_tx_fallback(&dev, tx, 0x0F, 0x02, 0x09, &[0x01, 0x04, 0x01, 0x00, 0x00, 0x01, r, g, b]),
            "breathing" => send_with_tx_fallback(&dev, tx, 0x0F, 0x02, 0x09, &[0x01, 0x04, 0x02, 0x01, 0x00, 0x01, r, g, b]),
            // Extended matrix spectrum effect id is 0x03 (0x04 = wave, rejected with status 0x05 on Viper Ultimate)
            "spectrum" => send_with_tx_fallback(&dev, tx, 0x0F, 0x02, 0x06, &[0x01, 0x04, 0x03, 0x00, 0x00, 0x00]),
            _ => return Err(format!("Unsupported Razer RGB mode: {}", mode)),
        };
        if res.is_none() {
            return Err("Razer mouse did not acknowledge Logo RGB command".into());
        }
        Ok(read_status())
    }
}

pub fn is_available() -> bool {
    #[cfg(windows)]
    {
        win::is_present()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub fn get_razer_mouse_status() -> RazerMouseStatus {
    #[cfg(windows)]
    {
        win::read_status()
    }
    #[cfg(not(windows))]
    {
        RazerMouseStatus::default()
    }
}

pub fn set_razer_dpi(dpi_x: u16, dpi_y: u16) -> Result<RazerMouseStatus, String> {
    #[cfg(windows)]
    {
        win::set_dpi(dpi_x, dpi_y)
    }
    #[cfg(not(windows))]
    {
        let _ = (dpi_x, dpi_y);
        Err("Razer HID requires Windows".into())
    }
}

pub fn set_razer_polling_rate(hz: u16) -> Result<RazerMouseStatus, String> {
    #[cfg(windows)]
    {
        win::set_polling_rate(hz)
    }
    #[cfg(not(windows))]
    {
        let _ = hz;
        Err("Razer HID requires Windows".into())
    }
}

pub fn set_razer_rgb(
    mode: &str,
    r: u8,
    g: u8,
    b: u8,
    brightness: u8,
) -> Result<RazerMouseStatus, String> {
    #[cfg(windows)]
    {
        win::set_logo_rgb(mode, r, g, b, brightness)
    }
    #[cfg(not(windows))]
    {
        let _ = (mode, r, g, b, brightness);
        Err("Razer HID requires Windows".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_valid_razer_crc_packet() {
        // Get battery command: tx=0x3F, class=0x07, cmd=0x80, data_size=0x02
        let buf = build_razer_packet(0x3F, 0x07, 0x80, 0x02, &[]);
        assert_eq!(buf[0], 0x00); // Report ID
        assert_eq!(buf[1], 0x00); // Status
        assert_eq!(buf[2], 0x3F); // Transaction ID
        assert_eq!(buf[6], 0x02); // Data size
        assert_eq!(buf[7], 0x07); // Command class
        assert_eq!(buf[8], 0x80); // Command ID
        // CRC = 0x02 ^ 0x07 ^ 0x80 = 0x85
        assert_eq!(buf[89], 0x85);
    }

    #[test]
    fn parses_dpi_and_battery_and_polling() {
        assert_eq!(decode_battery_pct(255), 100);
        assert_eq!(decode_battery_pct(128), 50);
        assert_eq!(decode_battery_pct(0), 0);
        assert_eq!(decode_polling_rate(0x01), Some(1000));
        assert_eq!(decode_polling_rate(0x02), Some(500));
        assert_eq!(decode_polling_rate(0x08), Some(125));
        assert_eq!(encode_polling_rate(1000).unwrap(), 0x01);

        let mut resp = [0u8; RAZER_HID_BUF_LEN];
        resp[1] = 0x02;
        resp[10] = 0x06; // 1600 = 0x0640
        resp[11] = 0x40;
        resp[12] = 0x06;
        resp[13] = 0x40;
        assert_eq!(parse_dpi_response(&resp), Some((1600, 1600)));
    }
}
