use serde::{Deserialize, Serialize};

pub const IOCTL_ATKACPI: u32 = 0x0022240C;
pub const METHOD_DSTS: u32 = 0x53545344;
pub const METHOD_DEVS: u32 = 0x53564544;

// ASUS ATKACPI device IDs (public ASUS WMI/ACPI protocol)
pub const DEV_PERFORMANCE_MODE: u32 = 0x00120075;
pub const DEV_CPU_FAN: u32 = 0x00110013;
pub const DEV_GPU_FAN: u32 = 0x00110014;
pub const DEV_MID_FAN: u32 = 0x00110031;
pub const DEV_BATTERY_LIMIT: u32 = 0x00120057;
pub const DEV_GPU_MUX_ROG: u32 = 0x00090016;
pub const DEV_GPU_ECO_ROG: u32 = 0x00090020;
pub const DEV_SCREEN_OVERDRIVE: u32 = 0x00050019;
pub const DEV_DEVS_CPU_FAN_CURVE: u32 = 0x00110024;
pub const DEV_DEVS_GPU_FAN_CURVE: u32 = 0x00110025;
pub const DEV_TEMP_CPU: u32 = 0x00120094;
pub const DEV_TEMP_GPU: u32 = 0x00120097;
pub const DEV_PPT_PL1: u32 = 0x001200A3; // SPL / PL1
pub const DEV_PPT_PL2: u32 = 0x001200A0; // sPPT / PL2
pub const DEV_PPT_GPU_BOOST: u32 = 0x001200C0;
pub const DEV_PPT_GPU_TEMP: u32 = 0x001200C2;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcpiSnapshot {
    pub available: bool,
    pub performance_mode: i32,
    pub cpu_fan_rpm: i32,
    pub gpu_fan_rpm: i32,
    pub mid_fan_rpm: i32,
    pub cpu_temp: i32,
    pub gpu_temp_acpi: i32,
    pub gpu_mux_ultimate: bool,
    pub gpu_eco: bool,
    pub overdrive: bool,
}

pub fn build_dsts_payload(device_id: u32) -> [u8; 12] {
    let mut buf = [0u8; 12];
    buf[0..4].copy_from_slice(&METHOD_DSTS.to_le_bytes());
    buf[4..8].copy_from_slice(&4u32.to_le_bytes());
    buf[8..12].copy_from_slice(&device_id.to_le_bytes());
    buf
}

pub fn build_devs_u32_payload(device_id: u32, status: u32) -> [u8; 16] {
    let mut buf = [0u8; 16];
    buf[0..4].copy_from_slice(&METHOD_DEVS.to_le_bytes());
    buf[4..8].copy_from_slice(&8u32.to_le_bytes());
    buf[8..12].copy_from_slice(&device_id.to_le_bytes());
    buf[12..16].copy_from_slice(&status.to_le_bytes());
    buf
}

pub fn build_devs_bytes_payload(device_id: u32, params: &[u8]) -> Vec<u8> {
    let arg_len = (4 + params.len()) as u32;
    let mut buf = Vec::with_capacity(8 + arg_len as usize);
    buf.extend_from_slice(&METHOD_DEVS.to_le_bytes());
    buf.extend_from_slice(&arg_len.to_le_bytes());
    buf.extend_from_slice(&device_id.to_le_bytes());
    buf.extend_from_slice(params);
    buf
}

pub fn encode_fan_curve(temps: &[u8; 8], speeds: &[u8; 8]) -> [u8; 16] {
    let mut curve = [0u8; 16];
    for i in 0..8 {
        curve[i] = temps[i].clamp(30, 100);
        curve[8 + i] = speeds[i].clamp(0, 100);
    }
    curve
}

#[cfg(windows)]
mod win {
    use super::*;
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_GENERIC_READ, FILE_GENERIC_WRITE,
        FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };
    use windows_sys::Win32::System::IO::DeviceIoControl;

    fn call_atk(in_buf: &[u8]) -> Result<i32, String> {
        let path: Vec<u16> = r"\\.\ATKACPI".encode_utf16().chain(Some(0)).collect();
        unsafe {
            let handle = CreateFileW(
                path.as_ptr(),
                FILE_GENERIC_READ | FILE_GENERIC_WRITE,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                std::ptr::null(),
                OPEN_EXISTING,
                FILE_ATTRIBUTE_NORMAL,
                std::ptr::null_mut(),
            );
            if handle == INVALID_HANDLE_VALUE {
                return Err("Cannot open ATKACPI (ensure ASUS System Control Interface v3 is installed)".into());
            }
            let mut out_buf = [0u8; 16];
            let mut returned: u32 = 0;
            let ok = DeviceIoControl(
                handle,
                IOCTL_ATKACPI,
                in_buf.as_ptr() as *const _,
                in_buf.len() as u32,
                out_buf.as_mut_ptr() as *mut _,
                out_buf.len() as u32,
                &mut returned,
                std::ptr::null_mut(),
            );
            CloseHandle(handle);
            if ok == 0 {
                return Err("ATKACPI DeviceIoControl failed".into());
            }
            Ok(i32::from_le_bytes([out_buf[0], out_buf[1], out_buf[2], out_buf[3]]))
        }
    }

    pub fn device_get(device_id: u32) -> Result<i32, String> {
        let payload = build_dsts_payload(device_id);
        call_atk(&payload)
    }

    pub fn device_set(device_id: u32, status: u32) -> Result<i32, String> {
        let payload = build_devs_u32_payload(device_id, status);
        call_atk(&payload)
    }

    pub fn device_set_bytes(device_id: u32, params: &[u8]) -> Result<i32, String> {
        let payload = build_devs_bytes_payload(device_id, params);
        call_atk(&payload)
    }
}

#[cfg(not(windows))]
mod win {
    pub fn device_get(_device_id: u32) -> Result<i32, String> { Err("Windows only".into()) }
    pub fn device_set(_device_id: u32, _status: u32) -> Result<i32, String> { Err("Windows only".into()) }
    pub fn device_set_bytes(_device_id: u32, _params: &[u8]) -> Result<i32, String> { Err("Windows only".into()) }
}

pub fn device_get(device_id: u32) -> Result<i32, String> {
    win::device_get(device_id)
}

pub fn device_set(device_id: u32, status: u32) -> Result<i32, String> {
    win::device_set(device_id, status)
}

pub fn set_performance_mode(mode: u8) -> Result<i32, String> {
    let clamped = mode.min(2) as u32; // 0=Balanced, 1=Turbo, 2=Silent
    device_set(DEV_PERFORMANCE_MODE, clamped)
}

pub fn set_battery_limit(percent: u8) -> Result<i32, String> {
    let clamped = percent.clamp(60, 100) as u32;
    device_set(DEV_BATTERY_LIMIT, clamped)
}

pub fn set_gpu_eco(eco: bool) -> Result<i32, String> {
    device_set(DEV_GPU_ECO_ROG, if eco { 1 } else { 0 })
}

pub fn set_gpu_mux(ultimate: bool) -> Result<i32, String> {
    // 0 = Ultimate (dGPU direct), 1 = Standard (Hybrid) per AsusACPI.cs
    device_set(DEV_GPU_MUX_ROG, if ultimate { 0 } else { 1 })
}

pub fn set_screen_overdrive(enable: bool) -> Result<i32, String> {
    device_set(DEV_SCREEN_OVERDRIVE, if enable { 1 } else { 0 })
}

pub fn set_power_limits(pl1: u8, pl2: u8, gpu_boost: u8, gpu_temp: u8) -> Result<(), String> {
    let _ = device_set(DEV_PPT_PL1, pl1.clamp(15, 135) as u32);
    let _ = device_set(DEV_PPT_PL2, pl2.clamp(15, 150) as u32);
    let _ = device_set(DEV_PPT_GPU_BOOST, gpu_boost.clamp(5, 25) as u32);
    let _ = device_set(DEV_PPT_GPU_TEMP, gpu_temp.clamp(75, 87) as u32);
    Ok(())
}

pub fn set_fan_curve(is_gpu: bool, temps: &[u8; 8], speeds: &[u8; 8]) -> Result<i32, String> {
    let curve = encode_fan_curve(temps, speeds);
    let dev = if is_gpu { DEV_DEVS_GPU_FAN_CURVE } else { DEV_DEVS_CPU_FAN_CURVE };
    win::device_set_bytes(dev, &curve)
}

fn parse_fan_rpm(raw: Result<i32, String>) -> i32 {
    match raw {
        Ok(v) => {
            let n = v & 0xFFFF;
            if n <= 120 { n * 100 } else { -1 }
        }
        Err(_) => -1,
    }
}

pub fn read_snapshot() -> AcpiSnapshot {
    let perf = device_get(DEV_PERFORMANCE_MODE);
    if perf.is_err() {
        return AcpiSnapshot {
            available: false,
            performance_mode: 0,
            cpu_fan_rpm: -1,
            gpu_fan_rpm: -1,
            mid_fan_rpm: -1,
            cpu_temp: -1,
            gpu_temp_acpi: -1,
            gpu_mux_ultimate: false,
            gpu_eco: false,
            overdrive: false,
        };
    }
    let cpu_fan_rpm = parse_fan_rpm(device_get(DEV_CPU_FAN));
    let gpu_fan_rpm = parse_fan_rpm(device_get(DEV_GPU_FAN));
    let mid_fan_rpm = parse_fan_rpm(device_get(DEV_MID_FAN));
    let cpu_temp = device_get(DEV_TEMP_CPU).map(|v| v & 0xFFFF).unwrap_or(-1);
    let gpu_temp_acpi = device_get(DEV_TEMP_GPU).map(|v| v & 0xFFFF).unwrap_or(-1);
    let mux = device_get(DEV_GPU_MUX_ROG).map(|v| (v & 0xFFFF) == 0).unwrap_or(false);
    let eco = device_get(DEV_GPU_ECO_ROG).map(|v| (v & 0xFFFF) == 1).unwrap_or(false);
    let od = device_get(DEV_SCREEN_OVERDRIVE).map(|v| (v & 0xFFFF) == 1).unwrap_or(false);

    AcpiSnapshot {
        available: true,
        performance_mode: perf.unwrap_or(0) & 0xFFFF,
        cpu_fan_rpm,
        gpu_fan_rpm,
        mid_fan_rpm,
        cpu_temp: if cpu_temp > 0 && cpu_temp < 130 { cpu_temp } else { -1 },
        gpu_temp_acpi: if gpu_temp_acpi > 0 && gpu_temp_acpi < 130 { gpu_temp_acpi } else { -1 },
        gpu_mux_ultimate: mux,
        gpu_eco: eco,
        overdrive: od,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atkacpi_dsts_payload_format() {
        let p = build_dsts_payload(DEV_CPU_FAN);
        assert_eq!(&p[0..4], &METHOD_DSTS.to_le_bytes());
        assert_eq!(&p[4..8], &4u32.to_le_bytes());
        assert_eq!(&p[8..12], &DEV_CPU_FAN.to_le_bytes());
    }

    #[test]
    fn atkacpi_devs_payload_format() {
        let p = build_devs_u32_payload(DEV_BATTERY_LIMIT, 80);
        assert_eq!(&p[0..4], &METHOD_DEVS.to_le_bytes());
        assert_eq!(&p[4..8], &8u32.to_le_bytes());
        assert_eq!(&p[8..12], &DEV_BATTERY_LIMIT.to_le_bytes());
        assert_eq!(&p[12..16], &80u32.to_le_bytes());
    }

    #[test]
    fn fan_curve_clamps_correctly() {
        let c = encode_fan_curve(&[10, 50, 60, 70, 80, 90, 95, 120], &[0, 20, 40, 50, 60, 80, 90, 150]);
        assert_eq!(c[0], 30);
        assert_eq!(c[7], 100);
        assert_eq!(c[15], 100);
    }
}
