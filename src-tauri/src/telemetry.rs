use crate::acpi::{self, AcpiSnapshot};
use serde::{Deserialize, Serialize};
use std::process::Command;
use sysinfo::System;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpuTelemetry {
    pub core_mhz: Option<i32>,
    pub memory_mhz: Option<i32>,
    pub fan_rpm: Option<i32>,
    pub fan_pct: Option<i32>,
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

pub fn query_nvidia() -> Option<GpuTelemetry> {
    #[cfg(windows)]
    if let Some(sample) = nvml::query() {
        return Some(sample);
    }
    query_nvidia_smi()
}

#[cfg(any(windows, test))]
fn mw_to_watts(mw: u32) -> f32 {
    mw as f32 / 1000.0
}

#[cfg(any(windows, test))]
fn bytes_to_mib(bytes: u64) -> f32 {
    bytes as f32 / 1_048_576.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn power_preserves_fractional_watts() {
        assert_eq!(mw_to_watts(87_250), 87.25);
        assert_eq!(mw_to_watts(0), 0.0);
    }

    #[test]
    fn memory_uses_binary_units_above_four_gib() {
        assert_eq!(bytes_to_mib((8_u64 << 30) + (1 << 19)), 8192.5);
    }
}

#[cfg(windows)]
mod nvml {
    use super::{bytes_to_mib, mw_to_watts, GpuTelemetry};
    use std::ffi::{c_char, c_void};
    use std::sync::OnceLock;
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

    #[repr(C)]
    #[derive(Default)]
    struct Utilization {
        gpu: u32,
        memory: u32,
    }

    // nvmlDeviceGetMemoryInfo uses the original, unversioned layout.
    #[repr(C)]
    #[derive(Default)]
    struct Memory {
        total: u64,
        free: u64,
        used: u64,
    }

    type Device = *mut c_void;
    type Init = unsafe extern "C" fn() -> i32;
    type GetDevice = unsafe extern "C" fn(u32, *mut Device) -> i32;
    type GetName = unsafe extern "C" fn(Device, *mut c_char, u32) -> i32;
    type Read<T> = unsafe extern "C" fn(Device, *mut T) -> i32;
    type ReadSensor = unsafe extern "C" fn(Device, i32, *mut u32) -> i32;

    struct Nvml {
        device: Device,
        name: String,
        utilization: Option<Read<Utilization>>,
        memory: Option<Read<Memory>>,
        temperature: Option<ReadSensor>,
        clock: Option<ReadSensor>,
        power: Option<Read<u32>>,
        fan: Option<Read<u32>>,
    }

    // NVML is thread-safe. The opaque handle is only passed back to NVML,
    // and the library and initialized session live for the entire process.
    unsafe impl Send for Nvml {}
    unsafe impl Sync for Nvml {}

    impl Nvml {
        fn load() -> Option<Self> {
            let module = [
                "nvml.dll",
                r"C:\Windows\System32\nvml.dll",
                r"C:\Program Files\NVIDIA Corporation\NVSMI\nvml.dll",
            ].into_iter().find_map(|path| {
                let wide: Vec<_> = path.encode_utf16().chain(Some(0)).collect();
                let handle = unsafe { LoadLibraryW(wide.as_ptr()) };
                (!handle.is_null()).then_some(handle)
            })?;

            // Each export below must match its nvml.h signature exactly.
            macro_rules! symbol {
                ($name:literal, $ty:ty) => {
                    unsafe {
                        GetProcAddress(module, concat!($name, "\0").as_ptr())
                            .map(|f| std::mem::transmute::<unsafe extern "system" fn() -> isize, $ty>(f))
                    }
                };
            }
            let init = symbol!("nvmlInit_v2", Init).or_else(|| symbol!("nvmlInit", Init))?;
            let get_device = symbol!("nvmlDeviceGetHandleByIndex_v2", GetDevice)
                .or_else(|| symbol!("nvmlDeviceGetHandleByIndex", GetDevice))?;
            let mut device = std::ptr::null_mut();
            if unsafe { init() } != 0 || unsafe { get_device(0, &mut device) } != 0 || device.is_null() {
                return None;
            }
            let get_name = symbol!("nvmlDeviceGetName", GetName)?;
            let mut buf = [0u8; 96];
            if unsafe { get_name(device, buf.as_mut_ptr().cast(), buf.len() as u32) } != 0 {
                return None;
            }
            let end = buf.iter().position(|&b| b == 0)?;
            Some(Self {
                device,
                name: String::from_utf8_lossy(&buf[..end]).into_owned(),
                utilization: symbol!("nvmlDeviceGetUtilizationRates", Read<Utilization>),
                memory: symbol!("nvmlDeviceGetMemoryInfo", Read<Memory>),
                temperature: symbol!("nvmlDeviceGetTemperature", ReadSensor),
                clock: symbol!("nvmlDeviceGetClockInfo", ReadSensor),
                power: symbol!("nvmlDeviceGetPowerUsage", Read<u32>),
                fan: symbol!("nvmlDeviceGetFanSpeed", Read<u32>),
            })
        }

        fn read<T: Default>(&self, function: Option<Read<T>>) -> Option<T> {
            let mut value = T::default();
            (unsafe { function?(self.device, &mut value) } == 0).then_some(value)
        }

        fn sensor(&self, function: Option<ReadSensor>, index: i32) -> Option<u32> {
            let mut value = 0;
            (unsafe { function?(self.device, index, &mut value) } == 0).then_some(value)
        }
    }

    pub(super) fn query() -> Option<GpuTelemetry> {
        static NVML: OnceLock<Option<Nvml>> = OnceLock::new();
        let api = NVML.get_or_init(Nvml::load).as_ref()?;
        let utilization = api.read(api.utilization);
        let memory = api.read(api.memory);
        let temperature = api.sensor(api.temperature, 0);
        let power = api.read(api.power);
        // Fall back if none of the original live metrics could be read.
        if utilization.is_none() && memory.is_none() && temperature.is_none() && power.is_none() {
            return None;
        }
        let memory = memory.unwrap_or_default();
        Some(GpuTelemetry {
            name: api.name.clone(),
            temp_c: temperature.unwrap_or_default() as f32,
            load_pct: utilization.unwrap_or_default().gpu as f32,
            vram_used_mb: bytes_to_mib(memory.used),
            vram_total_mb: bytes_to_mib(memory.total),
            power_w: mw_to_watts(power.unwrap_or_default()),
            core_mhz: api.sensor(api.clock, 0).map(|v| v as i32),
            memory_mhz: api.sensor(api.clock, 2).map(|v| v as i32),
            fan_pct: api.read(api.fan).map(|v| v as i32),
            fan_rpm: None,
        })
    }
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
        core_mhz: None, memory_mhz: None, fan_rpm: None, fan_pct: None,
        name: parts[0].to_string(),
        temp_c: parts[1].parse().unwrap_or(0.0),
        load_pct: parts[2].parse().unwrap_or(0.0),
        vram_used_mb: parts[3].parse().unwrap_or(0.0),
        vram_total_mb: parts[4].parse().unwrap_or(0.0),
        power_w: parts[5].parse().unwrap_or(0.0),
    })
}

pub fn query_amd() -> Option<GpuTelemetry> {
    let g = crate::modules::amd_gpu::telemetry().ok()?;
    Some(GpuTelemetry {
        name: g.name,
        temp_c: g.edge.or(g.hotspot).unwrap_or_default() as f32,
        load_pct: g.activity.unwrap_or_default() as f32,
        vram_used_mb: g.used.unwrap_or_default() as f32,
        vram_total_mb: g.total.unwrap_or_default() as f32,
        power_w: g.power.unwrap_or_default() as f32,
        core_mhz: g.core, memory_mhz: g.memory, fan_rpm: g.rpm, fan_pct: g.fan,
    })
}

pub fn collect_telemetry(sys: &mut System) -> SystemTelemetry {
    sys.refresh_cpu_usage();
    sys.refresh_memory();
    let cpu_usage_pct = sys.global_cpu_usage();
    let ram_used_gb = (sys.used_memory() as f32) / (1024.0 * 1024.0 * 1024.0);
    let ram_total_gb = (sys.total_memory() as f32) / (1024.0 * 1024.0 * 1024.0);
    let acpi = acpi::read_snapshot();
    let gpu = query_nvidia().or_else(query_amd);
    SystemTelemetry {
        cpu_usage_pct,
        ram_used_gb,
        ram_total_gb,
        acpi,
        gpu,
    }
}
