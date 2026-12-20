//! Detects the real laptop model (BIOS registry), CPU brand (sysinfo) and GPU (nvidia-smi).
use serde::{Deserialize, Serialize};
use sysinfo::System;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareInfo {
    /// Full marketing model, e.g. "ROG Strix G733CX"
    pub model: String,
    /// Short model code, e.g. "G733CX"
    pub short_model: String,
    pub manufacturer: String,
    pub cpu: String,
    pub gpu: Option<String>,
    pub gpu_vram_gb: Option<f32>,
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
    // Drop leading "12th Gen " / "13th Gen " style prefixes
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
    let raw_model = read_bios_value("SystemProductName")
        .or_else(|| read_bios_value("SystemFamily"))
        .unwrap_or_else(|| "Unknown Model".into());
    let board = read_bios_value("BaseBoardProduct");
    let model = clean_model(&raw_model);
    let short_model = short_model_of(&model, board.as_deref());

    let cpu = sys
        .cpus()
        .first()
        .map(|c| clean_cpu(c.brand()))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unknown CPU".into());

    let gpu_info = crate::telemetry::query_nvidia_smi();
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

    HardwareInfo {
        model,
        short_model,
        manufacturer,
        cpu,
        gpu,
        gpu_vram_gb,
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
    fn live_hardware_detection_reads_model() {
        let sys = System::new_all();
        let hw = detect(&sys);
        println!("LIVE HARDWARE: {:?}", hw);
        assert!(!hw.model.is_empty());
        assert!(!hw.cpu.is_empty());
    }
}
