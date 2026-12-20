use crate::acpi::{self, AcpiSnapshot};
use serde::{Deserialize, Serialize};
use std::process::Command;
use sysinfo::System;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpuTelemetry {
    pub name: String,
    pub temp_c: f32,
    pub load_pct: f32,
    pub vram_used_mb: f32,
    pub vram_total_mb: f32,
    pub power_w: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemTelemetry {
    pub cpu_usage_pct: f32,
    pub ram_used_gb: f32,
    pub ram_total_gb: f32,
    pub acpi: AcpiSnapshot,
    pub gpu: Option<GpuTelemetry>,
}

pub fn query_nvidia_smi() -> Option<GpuTelemetry> {
    let mut cmd = Command::new("nvidia-smi");
    cmd.args([
        "--query-gpu=name,temperature.gpu,utilization.gpu,memory.used,memory.total,power.draw",
        "--format=csv,noheader,nounits",
    ]);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let line = String::from_utf8_lossy(&output.stdout);
    let first = line.lines().next()?.trim();
    let parts: Vec<&str> = first.split(',').map(|s| s.trim()).collect();
    if parts.len() < 6 {
        return None;
    }
    Some(GpuTelemetry {
        name: parts[0].to_string(),
        temp_c: parts[1].parse().unwrap_or(0.0),
        load_pct: parts[2].parse().unwrap_or(0.0),
        vram_used_mb: parts[3].parse().unwrap_or(0.0),
        vram_total_mb: parts[4].parse().unwrap_or(0.0),
        power_w: parts[5].parse().unwrap_or(0.0),
    })
}

pub fn collect_telemetry(sys: &mut System) -> SystemTelemetry {
    sys.refresh_cpu_usage();
    sys.refresh_memory();
    let cpu_usage_pct = sys.global_cpu_usage();
    let ram_used_gb = (sys.used_memory() as f32) / (1024.0 * 1024.0 * 1024.0);
    let ram_total_gb = (sys.total_memory() as f32) / (1024.0 * 1024.0 * 1024.0);
    let acpi = acpi::read_snapshot();
    let gpu = query_nvidia_smi();
    SystemTelemetry {
        cpu_usage_pct,
        ram_used_gb,
        ram_total_gb,
        acpi,
        gpu,
    }
}
