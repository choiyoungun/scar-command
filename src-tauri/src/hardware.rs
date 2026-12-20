//! Detects the real system model, baseboard, BIOS, device form factor (laptop vs desktop),
//! CPU, GPU, and modular hardware capabilities.
use crate::capabilities::{is_asus_vendor, resolve_capabilities, Capabilities};
use serde::{Deserialize, Serialize};
use sysinfo::System;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareInfo {
    /// Full marketing model, e.g. "ROG Strix G733CX" or desktop motherboard
    pub model: String,
    /// Short model code, e.g. "G733CX"
    pub short_model: String,
    pub manufacturer: String,
    pub board_vendor: String,
    pub board_product: String,
    pub bios_version: String,
    pub is_asus: bool,
    /// "laptop" or "desktop"
    pub device_kind: String,
    pub cpu: String,
    pub gpu: Option<String>,
    pub gpu_vram_gb: Option<f32>,
    pub capabilities: Capabilities,
}

#[cfg(windows)]
fn read_bios_value(name: &str) -> Option<String> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    let subkey: Vec<u16> = r"HARDWARE\DESCRIPTION\System\BIOS"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let value: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
    let mut buf = vec![0u16; 512];
    let mut size: u32 = (buf.len() * 2) as u32;
    let rc = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            subkey.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr() as *mut core::ffi::c_void,
            &mut size,
        )
    };
    if rc != 0 {
        return None;
    }
    let chars = (size as usize / 2).min(buf.len());
    let s = String::from_utf16_lossy(&buf[..chars]);
    let s = s.trim_end_matches('\0').trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

#[cfg(not(windows))]
fn read_bios_value(_name: &str) -> Option<String> {
    None
}

#[cfg(windows)]
fn has_system_battery() -> bool {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut status = SYSTEM_POWER_STATUS {
        ACLineStatus: 0,
        BatteryFlag: 128,
        BatteryLifePercent: 255,
        SystemStatusFlag: 0,
        BatteryLifeTime: 0,
        BatteryFullLifeTime: 0,
    };
    let ok = unsafe { GetSystemPowerStatus(&mut status) };
    if ok == 0 {
        return false;
    }
    // 128 = No system battery, 255 = Unknown status
    (status.BatteryFlag & 128) == 0 && status.BatteryFlag != 255
}

#[cfg(not(windows))]
fn has_system_battery() -> bool {
    false
}

/// Check Win32_SystemEnclosure.ChassisTypes (laptop types: 8, 9, 10, 11, 14, 30, 31, 32).
#[cfg(windows)]
fn is_laptop_chassis_wmi() -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let out = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "(Get-CimInstance Win32_SystemEnclosure | Select-Object -ExpandProperty ChassisTypes) -join ','",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    if let Ok(o) = out {
        let s = String::from_utf8_lossy(&o.stdout);
        for tok in s.split(|c: char| !c.is_ascii_digit()) {
            if let Ok(code) = tok.parse::<u32>() {
                if matches!(code, 8 | 9 | 10 | 11 | 14 | 30 | 31 | 32) {
                    return true;
                }
            }
        }
    }
    false
}

#[cfg(not(windows))]
fn is_laptop_chassis_wmi() -> bool {
    false
}

pub(crate) fn detect_device_kind() -> String {
    if has_system_battery() || is_laptop_chassis_wmi() {
        "laptop".into()
    } else {
        "desktop".into()
    }
}

/// "ROG Strix G733CX_G733CX" -> "ROG Strix G733CX"
fn clean_model(raw: &str) -> String {
    let first = raw.split('_').next().unwrap_or(raw).trim();
    if first.is_empty() {
        raw.trim().to_string()
    } else {
        first.to_string()
    }
}

fn short_model_of(model: &str, board: Option<&str>) -> String {
    if let Some(b) = board {
        let b = b.trim();
        if !b.is_empty() && b.len() <= 12 {
            return b.to_string();
        }
    }
    model
        .split_whitespace()
        .rev()
        .find(|t| t.chars().any(|c| c.is_ascii_digit()) && t.chars().any(|c| c.is_ascii_alphabetic()))
        .unwrap_or(model)
        .to_string()
}

fn clean_cpu(raw: &str) -> String {
    let mut s = raw
        .replace("(R)", "")
        .replace("(TM)", "")
        .replace("(tm)", "")
        .replace("CPU", "");
    let parts: Vec<&str> = s.split_whitespace().collect();
    if parts.len() > 2 && parts[1].eq_ignore_ascii_case("gen") {
        s = parts[2..].join(" ");
    } else {
        s = parts.join(" ");
    }
    s.trim().to_string()
}

/// "NVIDIA GeForce RTX 3080 Ti Laptop GPU" -> "RTX 3080 Ti"
fn clean_gpu(raw: &str) -> String {
    raw.replace("NVIDIA", "")
        .replace("GeForce", "")
        .replace("Laptop GPU", "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn detect(sys: &System) -> HardwareInfo {
    let manufacturer = read_bios_value("SystemManufacturer").unwrap_or_default();
    let board_vendor = read_bios_value("BaseBoardManufacturer").unwrap_or_else(|| manufacturer.clone());
    let board_product = read_bios_value("BaseBoardProduct").unwrap_or_default();
    let bios_version = read_bios_value("BIOSVersion").unwrap_or_default();

    let raw_model = read_bios_value("SystemProductName")
        .filter(|s| !s.eq_ignore_ascii_case("System Product Name"))
        .or_else(|| {
            if !board_product.is_empty() {
                Some(board_product.clone())
            } else {
                None
            }
        })
        .or_else(|| read_bios_value("SystemFamily"))
        .unwrap_or_else(|| "Unknown Model".into());

    let model = clean_model(&raw_model);
    let short_model = short_model_of(
        &model,
        if board_product.is_empty() {
            None
        } else {
            Some(board_product.as_str())
        },
    );
    let device_kind = detect_device_kind();
    let is_asus = is_asus_vendor(&manufacturer, &board_vendor, &model, &board_product);

    let cpu = sys
        .cpus()
        .first()
        .map(|c| clean_cpu(c.brand()))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unknown CPU".into());

    let gpu_info = crate::telemetry::query_nvidia();
    let nvidia = gpu_info.is_some();
    let gpu_info = gpu_info.or_else(crate::telemetry::query_amd);
    let (gpu, gpu_vram_gb) = match gpu_info {
        Some(g) => (
            Some(clean_gpu(&g.name)),
            if g.vram_total_mb > 0.0 {
                Some((g.vram_total_mb / 1024.0).round())
            } else {
                None
            },
        ),
        None => (None, None),
    };

    let acpi_ok = crate::acpi::read_snapshot().available;
    let aura_ok = crate::aura::is_aura_present();
    let nfc_ok = crate::keystone::probe_now(&crate::config::AppConfig::default())
        .reader_name
        .is_some();

    let capabilities = resolve_capabilities(
        &device_kind,
        is_asus,
        acpi_ok,
        aura_ok,
        nfc_ok,
        nvidia,
        crate::modules::razer_mouse::is_available(),
        &short_model,
        &board_product,
    );

    HardwareInfo {
        model,
        short_model,
        manufacturer,
        board_vendor,
        board_product,
        bios_version,
        is_asus,
        device_kind,
        cpu,
        gpu,
        gpu_vram_gb,
        capabilities,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_and_cpu_strings_are_cleaned() {
        assert_eq!(clean_model("ROG Strix G733CX_G733CX"), "ROG Strix G733CX");
        assert_eq!(clean_cpu("12th Gen Intel(R) Core(TM) i9-12950HX"), "Intel Core i9-12950HX");
        assert_eq!(clean_gpu("NVIDIA GeForce RTX 3080 Laptop GPU"), "RTX 3080");
        assert_eq!(short_model_of("ROG Strix G713RS", Some("G713RS")), "G713RS");
    }

    #[test]
    fn live_hardware_detection_reads_model_and_capabilities() {
        let sys = System::new_all();
        let hw = detect(&sys);
        println!("LIVE HARDWARE: {:?}", hw);
        assert!(!hw.model.is_empty());
        assert!(!hw.cpu.is_empty());
        assert!(!hw.bios_version.is_empty());
        assert_eq!(hw.device_kind, "laptop");
        assert!(hw.is_asus);
        assert!(hw.capabilities.asus_drivers);
        assert_eq!(hw.capabilities.support_model, "G733CX");
    }
}
