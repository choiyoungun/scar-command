use crate::config::AuraConfig;

pub const ASUS_VID: u16 = 0x0B05;
pub const AURA_PIDS: &[u16] = &[0x19B6, 0x1A30, 0x1854, 0x1869, 0x1866, 0x1822, 0x1837, 0x184A];
pub const AURA_ID: u8 = 0x5D;
pub const INPUT_ID: u8 = 0x5A;

pub fn parse_hex_color(hex: &str) -> (u8, u8, u8) {
    let s = hex.trim().trim_start_matches('#');
    if s.len() >= 6 {
        let r = u8::from_str_radix(&s[0..2], 16).unwrap_or(255);
        let g = u8::from_str_radix(&s[2..4], 16).unwrap_or(23);
        let b = u8::from_str_radix(&s[4..6], 16).unwrap_or(68);
        return (r, g, b);
    }
    (255, 23, 68)
}

pub fn mode_byte(mode: &str) -> u8 {
    match mode {
        "static" => 0,
        "breathing" => 1,
        "color_cycle" => 2,
        "rainbow" => 3,
        "strobing" => 10,
        _ => 0,
    }
}

pub fn speed_byte(speed: &str) -> u8 {
    match speed {
        "slow" => 0xE1,
        "fast" => 0xF5,
        _ => 0xEB, // normal / medium
    }
}

pub fn build_aura_message(cfg: &AuraConfig) -> [u8; 64] {
    let (r1, g1, b1) = parse_hex_color(&cfg.primary_color);
    let (r2, g2, b2) = parse_hex_color(&cfg.secondary_color);
    let m = mode_byte(&cfg.mode);
    let spd = speed_byte(&cfg.speed);
    let mut msg = [0u8; 64];
    msg[0] = AURA_ID;
    msg[1] = 0xB3;
    msg[2] = 0x00; // Zone
    msg[3] = m;
    msg[4] = r1;
    msg[5] = g1;
    msg[6] = b1;
    msg[7] = spd;
    msg[8] = 0x00;
    msg[9] = if r1 == 0 && g1 == 0 && b1 == 0 {
        0xFF
    } else if m == 1 {
        0x01
    } else {
        0x00
    };
    msg[10] = r2;
    msg[11] = g2;
    msg[12] = b2;
    msg
}

pub fn build_brightness_message(level: u8) -> [u8; 64] {
    let mut msg = [0u8; 64];
    msg[0] = INPUT_ID;
    msg[1] = 0xBA;
    msg[2] = 0xC5;
    msg[3] = 0xC4;
    msg[4] = level.min(3);
    msg
}

#[cfg(windows)]
mod win {
    use super::*;
    use windows_sys::Win32::Devices::DeviceAndDriverInstallation::{
        SetupDiDestroyDeviceInfoList, SetupDiEnumDeviceInterfaces, SetupDiGetClassDevsW,
        SetupDiGetDeviceInterfaceDetailW, DIGCF_DEVICEINTERFACE, DIGCF_PRESENT,
        SP_DEVICE_INTERFACE_DATA, SP_DEVICE_INTERFACE_DETAIL_DATA_W,
    };
    use windows_sys::Win32::Devices::HumanInterfaceDevice::{
        HidD_GetAttributes, HidD_GetHidGuid, HidD_SetFeature, HIDD_ATTRIBUTES,
    };
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, WriteFile, FILE_ATTRIBUTE_NORMAL, FILE_GENERIC_READ, FILE_GENERIC_WRITE,
        FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };

    fn enumerate_asus_hid_paths() -> Vec<Vec<u16>> {
        let mut paths = Vec::new();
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
                return paths;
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
                let path_ptr = (*detail).DevicePath.as_ptr();
                let mut len = 0usize;
                while *path_ptr.add(len) != 0 {
                    len += 1;
                }
                let wide = std::slice::from_raw_parts(path_ptr, len + 1).to_vec();
                // Check VID/PID quickly via string or HidD_GetAttributes
                let s = String::from_utf16_lossy(&wide[..len]).to_ascii_lowercase();
                if s.contains("vid_0b05") {
                    let h = CreateFileW(
                        wide.as_ptr(),
                        FILE_GENERIC_READ | FILE_GENERIC_WRITE,
                        FILE_SHARE_READ | FILE_SHARE_WRITE,
                        std::ptr::null(),
                        OPEN_EXISTING,
                        FILE_ATTRIBUTE_NORMAL,
                        std::ptr::null_mut(),
                    );
                    if h != INVALID_HANDLE_VALUE {
                        let mut attrs: HIDD_ATTRIBUTES = std::mem::zeroed();
                        attrs.Size = std::mem::size_of::<HIDD_ATTRIBUTES>() as u32;
                        if HidD_GetAttributes(h, &mut attrs) != 0
                            && attrs.VendorID == ASUS_VID
                            && AURA_PIDS.contains(&attrs.ProductID)
                        {
                            paths.push(wide);
                        }
                        CloseHandle(h);
                    }
                }
            }
            SetupDiDestroyDeviceInfoList(dev_info);
        }
        paths
    }

    pub fn send_packets(packets: &[[u8; 64]]) -> Result<usize, String> {
        let paths = enumerate_asus_hid_paths();
        if paths.is_empty() {
            return Err("No ASUS Aura HID device (VID_0B05) found".into());
        }
        let mut success_count = 0usize;
        unsafe {
            for wide in &paths {
                let h = CreateFileW(
                    wide.as_ptr(),
                    FILE_GENERIC_READ | FILE_GENERIC_WRITE,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    std::ptr::null(),
                    OPEN_EXISTING,
                    FILE_ATTRIBUTE_NORMAL,
                    std::ptr::null_mut(),
                );
                if h == INVALID_HANDLE_VALUE {
                    continue;
                }
                let mut any_ok = false;
                for pkt in packets {
                    if HidD_SetFeature(h, pkt.as_ptr() as *const _, pkt.len() as u32) != 0 {
                        any_ok = true;
                    } else {
                        let mut written = 0u32;
                        if WriteFile(
                            h,
                            pkt.as_ptr(),
                            pkt.len() as u32,
                            &mut written,
                            std::ptr::null_mut(),
                        ) != 0
                        {
                            any_ok = true;
                        }
                    }
                }
                if any_ok {
                    success_count += 1;
                }
                CloseHandle(h);
            }
        }
        if success_count > 0 {
            Ok(success_count)
        } else {
            Err("Aura HID reports were not accepted by any interface".into())
        }
    }

    pub fn is_aura_present() -> bool {
        !enumerate_asus_hid_paths().is_empty()
    }
}

#[cfg(not(windows))]
mod win {
    pub fn send_packets(_packets: &[[u8; 64]]) -> Result<usize, String> { Ok(0) }
    pub fn is_aura_present() -> bool { false }
}

pub fn apply_brightness(level: u8) -> Result<usize, String> {
    let pkt = build_brightness_message(level);
    win::send_packets(&[pkt])
}

pub fn apply_aura(cfg: &AuraConfig) -> Result<usize, String> {
    if cfg.mode == "off" || cfg.brightness == 0 {
        return apply_brightness(0);
    }
    let _ = apply_brightness(cfg.brightness);
    let msg = build_aura_message(cfg);
    let mut msg_set = [0u8; 64];
    msg_set[0] = AURA_ID;
    msg_set[1] = 0xB5;
    let mut msg_apply = [0u8; 64];
    msg_apply[0] = AURA_ID;
    msg_apply[1] = 0xB4;
    win::send_packets(&[msg, msg_set, msg_apply])
}

pub fn is_aura_present() -> bool {
    win::is_aura_present()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aura_hid_packet_format() {
        let cfg = AuraConfig {
            mode: "breathing".into(),
            primary_color: "#FF1744".into(),
            secondary_color: "#00E5FF".into(),
            brightness: 3,
            speed: "fast".into(),
        };
        let pkt = build_aura_message(&cfg);
        assert_eq!(pkt[0], 0x5D);
        assert_eq!(pkt[1], 0xB3);
        assert_eq!(pkt[3], 1); // breathing
        assert_eq!((pkt[4], pkt[5], pkt[6]), (0xFF, 0x17, 0x44));
        assert_eq!(pkt[7], 0xF5); // fast
        assert_eq!(pkt[9], 0x01); // breathing dual-color flag
        assert_eq!((pkt[10], pkt[11], pkt[12]), (0x00, 0xE5, 0xFF));
    }
}
