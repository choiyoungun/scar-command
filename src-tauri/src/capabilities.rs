//! Modular hardware capability resolution (Laptop vs Desktop auto-switching).
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Capabilities {
    /// "laptop" or "desktop"
    pub device_kind: String,
    pub atkacpi: bool,
    pub performance_profiles: bool,
    pub fan_power: bool,
    pub battery_limit: bool,
    pub mux_switch: bool,
    pub rgb_aura: bool,
    pub nfc_keystone: bool,
    pub nvidia_gpu: bool,
    pub amd_gpu: bool,
    pub asus_gpu_rgb: bool,
    pub asus_drivers: bool,
    pub razer_mouse: bool,
    /// Normalized model identifier queried against ASUS Support API
    pub support_model: String,
}

/// Normalize a raw laptop or motherboard model string for ASUS Support API queries.
/// Examples:
/// - "G733CX_G733CX" -> "G733CX"
/// - "G733CX-LL014" -> "G733CX"
/// - "ROG STRIX B650E-F GAMING WIFI" -> "ROG STRIX B650E-F GAMING WIFI"
pub fn normalize_support_model(raw: &str, device_kind: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let first = trimmed.split('_').next().unwrap_or(trimmed).trim();
    if device_kind == "laptop" {
        // Laptop codes like "G733CX-LL014" or "ROG Strix G713RS-LL001" -> keep base code "G733CX" / "G713RS"
        let token = first
            .split_whitespace()
            .rev()
            .find(|t| t.chars().any(|c| c.is_ascii_digit()) && t.chars().any(|c| c.is_ascii_alphabetic()))
            .unwrap_or(first);
        token.split('-').next().unwrap_or(token).trim().to_string()
    } else {
        // Desktop motherboards keep spaces and hyphens (e.g., "ROG STRIX B650E-F GAMING WIFI")
        first.split_whitespace().collect::<Vec<_>>().join(" ")
    }
}

pub fn is_asus_vendor(manufacturer: &str, board_vendor: &str, model: &str, board_product: &str) -> bool {
    let hay = format!(
        "{} {} {} {}",
        manufacturer, board_vendor, model, board_product
    )
    .to_ascii_lowercase();
    hay.contains("asus") || hay.contains("asustek") || hay.contains("rog ") || hay.starts_with("rog")
}

#[allow(clippy::too_many_arguments)]
pub fn resolve_capabilities(
    device_kind: &str,
    is_asus: bool,
    atkacpi: bool,
    rgb_aura: bool,
    nfc_keystone: bool,
    nvidia_gpu: bool,
    razer_mouse: bool,
    short_model: &str,
    board_product: &str,
) -> Capabilities {
    let is_laptop = device_kind == "laptop";
    let raw_support = if is_laptop {
        if !short_model.trim().is_empty() {
            short_model
        } else {
            board_product
        }
    } else if !board_product.trim().is_empty() {
        board_product
    } else {
        short_model
    };
    let support_model = normalize_support_model(raw_support, device_kind);

    Capabilities {
        device_kind: if is_laptop { "laptop".into() } else { "desktop".into() },
        atkacpi,
        performance_profiles: atkacpi,
        fan_power: atkacpi,
        battery_limit: is_laptop && atkacpi,
        mux_switch: is_laptop && atkacpi,
        rgb_aura,
        nfc_keystone: is_laptop && nfc_keystone,
        nvidia_gpu,
        amd_gpu: crate::modules::amd_gpu::is_available(),
        asus_gpu_rgb: crate::modules::amd_gpu::has_rgb(),
        asus_drivers: is_asus && !support_model.is_empty(),
        razer_mouse,
        support_model,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_asus_laptop_with_keystone() {
        let caps = resolve_capabilities(
            "laptop",
            true,
            true,
            true,
            true,
            true, false,
            "G733CX-LL014",
            "G733CX",
        );
        assert_eq!(caps.device_kind, "laptop");
        assert!(caps.atkacpi);
        assert!(caps.performance_profiles);
        assert!(caps.fan_power);
        assert!(caps.battery_limit);
        assert!(caps.mux_switch);
        assert!(caps.rgb_aura);
        assert!(caps.nfc_keystone);
        assert!(caps.nvidia_gpu);
        assert!(caps.asus_drivers);
        assert_eq!(caps.support_model, "G733CX");
    }

    #[test]
    fn resolves_asus_laptop_without_keystone() {
        let caps = resolve_capabilities(
            "laptop",
            true,
            true,
            true,
            false,
            true, false,
            "G713RS_G713RS",
            "G713RS",
        );
        assert_eq!(caps.device_kind, "laptop");
        assert!(caps.battery_limit);
        assert!(caps.mux_switch);
        assert!(!caps.nfc_keystone);
        assert_eq!(caps.support_model, "G713RS");
    }

    #[test]
    fn resolves_asus_desktop_motherboard() {
        let caps = resolve_capabilities(
            "desktop",
            true,
            false,
            false,
            false,
            true, false,
            "System Product Name",
            "ROG STRIX B650E-F GAMING WIFI",
        );
        assert_eq!(caps.device_kind, "desktop");
        assert!(!caps.atkacpi);
        assert!(!caps.performance_profiles);
        assert!(!caps.fan_power);
        assert!(!caps.battery_limit);
        assert!(!caps.mux_switch);
        assert!(!caps.nfc_keystone);
        assert!(caps.nvidia_gpu);
        assert!(caps.asus_drivers);
        assert_eq!(caps.support_model, "ROG STRIX B650E-F GAMING WIFI");
    }

    #[test]
    fn resolves_non_asus_desktop() {
        let caps = resolve_capabilities(
            "desktop",
            false,
            false,
            false,
            false,
            true, false,
            "MS-7E12",
            "MAG X670E TOMAHAWK WIFI",
        );
        assert_eq!(caps.device_kind, "desktop");
        assert!(!caps.asus_drivers);
        assert!(!caps.battery_limit);
        assert!(caps.nvidia_gpu);
    }
}
