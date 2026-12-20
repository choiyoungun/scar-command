//! Radeon ADL2. Windows ABI from GPUOpen-LibrariesAndSDKs/display-library:
//! include/adl_structures.h, include/adl_defines.h and Sample/Overdrive8/Overdrive8.cpp.
//! All driver calls, including complete ENE transactions, share one process-wide lock.
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, ffi::c_void, mem::size_of, sync::{Mutex, OnceLock}};
use windows_sys::Win32::System::LibraryLoader::{
    GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32,
};

type Result<T> = std::result::Result<T, String>;
type Ptr = *mut c_void;
const NA: &str = "AMD GPU unavailable";
const COUNT: usize = 77; // ADLOD8SettingId::OD8_COUNT

#[repr(C)]
struct AdapterInfo {
    size: i32, index: i32, udid: [u8; 256],
    bus: i32, device: i32, function: i32, vendor: i32,
    name: [u8; 256], display: [u8; 256], present: i32, exists: i32,
    path: [u8; 256], ext: [u8; 256], pnp: [u8; 256], os_index: i32,
}

#[repr(C)]
struct MemoryInfo2 {
    bytes: i64, kind: [u8; 256], bandwidth: i64,
    hyper: i64, invisible: i64, visible: i64,
}

#[repr(C)]
struct PmLog {
    size: i32, sensors: [[i32; 2]; 256], // supported, value
}

#[repr(C)]
struct Limit {
    feature: i32, min: i32, max: i32, default: i32,
}

#[repr(C)]
struct Init {
    count: i32, caps: i32, limits: [Limit; COUNT],
}

#[repr(C)]
struct Current {
    count: i32, values: [i32; COUNT],
}

#[repr(C)]
struct Set {
    count: i32, entries: [[i32; 3]; COUNT], // value, requested, reset
}

#[repr(C)]
struct I2c {
    size: i32, line: i32, address: i32, offset: i32, action: i32,
    speed: i32, len: i32, data: *mut u8,
}

#[derive(Serialize, Deserialize)]
pub struct Telemetry {
    pub name: String,
    pub vendor: u16,
    pub device: u16,
    pub subsystem_vendor: u16,
    pub subsystem: u16,
    pub edge: Option<i32>,
    pub hotspot: Option<i32>,
    pub memory_temp: Option<i32>,
    pub rpm: Option<i32>,
    pub fan: Option<i32>,
    pub power: Option<i32>,
    pub core: Option<i32>,
    pub memory: Option<i32>,
    pub voltage: Option<i32>,
    pub activity: Option<i32>,
    pub total: Option<i32>,
    pub used: Option<i32>,
}

#[derive(Serialize, Deserialize)]
pub struct Setting {
    pub id: usize,
    pub min: i32,
    pub max: i32,
    pub value: i32,
    pub default: i32,
}

#[derive(Serialize, Deserialize)]
pub struct Change {
    pub id: usize,
    pub value: i32,
}

#[derive(Serialize, Deserialize)]
pub struct Rgb {
    pub mode: u8,
    pub color: [u8; 3],
}

struct Adl {
    dll: Ptr,
    ctx: Ptr,
    destroy: unsafe extern "C" fn(Ptr) -> i32,
    index: i32,
    name: String,
    device: u16,
    sub: u32,
    ene: Option<(u16, u8)>,
}

// Context is never exposed and ADL2 access is serialized by DEVICE.
unsafe impl Send for Adl {}

impl Drop for Adl {
    fn drop(&mut self) {
        unsafe { (self.destroy)(self.ctx); }
    }
}

extern "C" {
    fn malloc(size: usize) -> Ptr;
}

unsafe extern "system" fn allocate(bytes: i32) -> Ptr {
    if bytes <= 0 { std::ptr::null_mut() } else { malloc(bytes as usize) }
}

// Only used with SDK signatures. The DLL remains loaded for process lifetime.
macro_rules! export {
    ($dll:expr, $name:literal, ($($arg:ty),*)) => {{
        let addr = GetProcAddress($dll, concat!("ADL2_", $name, "\0").as_ptr())
            .ok_or(concat!("Missing ADL2_", $name))?;
        std::mem::transmute::<unsafe extern "system" fn() -> isize,
            unsafe extern "C" fn($($arg),*) -> i32>(addr)
    }};
}

fn string(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes.split(|b| *b == 0).next().unwrap_or_default()).into_owned()
}

fn check(code: i32) -> Result<()> {
    if code == 0 { Ok(()) } else { Err(format!("ADL error {code}")) }
}

impl Adl {
    unsafe fn open() -> Result<Self> {
        let path: Vec<_> = "atiadlxx.dll\0".encode_utf16().collect();
        let dll = LoadLibraryExW(path.as_ptr(), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32);
        if dll.is_null() { return Err(NA.into()); }
        let destroy = export!(dll, "Main_Control_Destroy", (Ptr));
        let create = export!(dll, "Main_Control_Create",
            (unsafe extern "system" fn(i32) -> Ptr, i32, *mut Ptr));
        let mut ctx = std::ptr::null_mut();
        check(create(allocate, 1, &mut ctx))?;
        if ctx.is_null() { return Err(NA.into()); }
        let mut adl = Self {
            dll, ctx, destroy, index: -1, name: String::new(), device: 0, sub: 0, ene: None,
        };
        let mut n = 0;
        check(export!(dll, "Adapter_NumberOfAdapters_Get", (Ptr, *mut i32))(ctx, &mut n))?;
        if !(1..=256).contains(&n) { return Err(NA.into()); }
        let mut list: Vec<AdapterInfo> = (0..n).map(|_| std::mem::zeroed()).collect();
        for a in &mut list { a.size = size_of::<AdapterInfo>() as i32; }
        check(export!(dll, "Adapter_AdapterInfo_Get", (Ptr, *mut AdapterInfo, i32))(
            ctx, list.as_mut_ptr(), n * size_of::<AdapterInfo>() as i32))?;
        let active = export!(dll, "Adapter_Active_Get", (Ptr, i32, *mut i32));
        let family = export!(dll, "Adapter_ASICFamilyType_Get", (Ptr, i32, *mut i32, *mut i32));
        let mut seen = HashSet::new();
        for a in list {
            let pnp = string(&a.pnp).to_ascii_uppercase();
            // Some Windows ADL versions report PCI vendor digits as decimal.
            if !matches!(a.vendor, 0x1002 | 1002) || !pnp.contains("VEN_1002")
                || a.present == 0 || a.exists == 0 || a.index < 0 { continue; }
            let (mut on, mut flags, mut valid) = (0, 0, 0);
            if active(ctx, a.index, &mut on) != 0 || on == 0
                || family(ctx, a.index, &mut flags, &mut valid) != 0
                || flags & valid & 1 == 0 || !seen.insert((a.bus, a.device)) { continue; }
            let hex = |tag: &str, len: usize| {
                u32::from_str_radix(pnp.split_once(tag)?.1.get(..len)?, 16).ok()
            };
            let Some(device) = hex("DEV_", 4) else { continue };
            adl.index = a.index;
            adl.name = string(&a.name);
            adl.device = device as u16;
            adl.sub = hex("SUBSYS_", 8).unwrap_or_default();
            if adl.sub as u16 == 0x1043 { adl.ene = adl.detect_ene().ok(); }
            if adl.ene.is_some() || adl.sample().is_ok() || adl.settings().is_ok_and(|s| !s.is_empty()) {
                return Ok(adl);
            }
        }
        Err(NA.into())
    }

    fn sample(&self) -> Result<Telemetry> {
        unsafe {
            let mut log: PmLog = std::mem::zeroed();
            log.size = size_of::<PmLog>() as i32;
            check(export!(self.dll, "New_QueryPMLogData_Get", (Ptr, i32, *mut PmLog))(
                self.ctx, self.index, &mut log))?;
            let sensor = |i: usize| {
                let [supported, value] = log.sensors[i];
                (supported != 0).then_some(value)
            };
            let mut info: MemoryInfo2 = std::mem::zeroed();
            let mut mb = 0;
            let total = (|| -> Result<_> {
                check(export!(self.dll, "Adapter_MemoryInfo2_Get", (Ptr, i32, *mut MemoryInfo2))(
                    self.ctx, self.index, &mut info))?;
                Ok((info.bytes >> 20) as i32)
            })().ok().filter(|v| *v > 0);
            let used = (|| -> Result<_> {
                check(export!(self.dll, "Adapter_DedicatedVRAMUsage_Get", (Ptr, i32, *mut i32))(
                    self.ctx, self.index, &mut mb))?;
                Ok(mb)
            })().ok().filter(|v| *v >= 0);
            // ADL_PMLOG_SENSORS: hotspot is 27, not 32.
            Ok(Telemetry {
                name: self.name.clone(), vendor: 0x1002, device: self.device,
                subsystem_vendor: self.sub as u16, subsystem: (self.sub >> 16) as u16,
                edge: sensor(8), hotspot: sensor(27), memory_temp: sensor(9),
                rpm: sensor(14), fan: sensor(15), power: sensor(23), core: sensor(1),
                memory: sensor(2), voltage: sensor(21), activity: sensor(19), total, used,
            })
        }
    }

    fn settings(&self) -> Result<Vec<Setting>> {
        unsafe {
            let mut init: Init = std::mem::zeroed();
            let mut cur: Current = std::mem::zeroed();
            init.count = COUNT as i32;
            cur.count = COUNT as i32;
            check(export!(self.dll, "Overdrive8_Init_Setting_Get", (Ptr, i32, *mut Init))(
                self.ctx, self.index, &mut init))?;
            check(export!(self.dll, "Overdrive8_Current_Setting_Get", (Ptr, i32, *mut Current))(
                self.ctx, self.index, &mut cur))?;
            let mut settings = Vec::new();
            for id in 0..init.count.min(cur.count).clamp(0, COUNT as i32) as usize {
                // adl_defines.h ADLOD8SettingId => ADLOD8FeatureControl bit.
                let bit = match id {
                    0 => 0, // GFXCLK_FMAX
                    8 => 2, // UCLK_FMAX
                    9 => 3, // POWER_PERCENTAGE
                    15 => 9, // FAN_ZERORPM_CONTROL
                    19..=28 => 13, // alternating temperature/speed pairs
                    _ => continue,
                };
                let Limit { min, max, default, .. } = init.limits[id];
                if init.caps & (1 << bit) != 0 && min < max && (min..=max).contains(&default) {
                    settings.push(Setting { id, min, max, default, value: cur.values[id] });
                }
            }
            if settings.iter().filter(|s| s.id >= 19).count() != 10 {
                settings.retain(|s| s.id < 19);
            }
            Ok(settings)
        }
    }

    fn update(&self, changes: Option<Vec<Change>>) -> Result<Vec<Setting>> {
        let live = self.settings()?;
        if live.is_empty() { return Err("Overdrive unavailable".into()); }
        let changes = changes.unwrap_or_else(|| live.iter().map(|s| Change {
            id: s.id, value: s.default,
        }).collect());
        let mut set = Set { count: COUNT as i32, entries: [[0; 3]; COUNT] };
        let mut curve = false;
        for Change { id, value } in changes {
            let s = live.iter().find(|s| s.id == id).ok_or("Unsupported setting")?;
            validate(s, value)?;
            set.entries[id] = [value, i32::from(value != s.value), 0];
            curve |= id >= 19;
        }
        if curve {
            let mut previous = None;
            for s in live.iter().filter(|s| s.id >= 19 && s.id % 2 == 1) {
                let [value, requested, _] = set.entries[s.id];
                let temp = if requested == 1 { value } else { s.value };
                if previous.is_some_and(|p| p >= temp) {
                    return Err("Fan temperatures must increase".into());
                }
                previous = Some(temp);
            }
        }
        if !set.entries.iter().any(|e| e[1] == 1) { return Ok(live); }
        unsafe {
            let mut out: Current = std::mem::zeroed();
            out.count = COUNT as i32;
            let code = export!(self.dll, "Overdrive8_Setting_Set",
                (Ptr, i32, *mut Set, *mut Current))(self.ctx, self.index, &mut set, &mut out);
            if code != 0 {
                return Err(format!("ADL {code}: Check administrator rights and AMD tuning support / 관리자 권한과 AMD 튜닝 지원 여부를 확인하세요"));
            }
        }
        let actual = self.settings()?;
        for (id, &[value, requested, _]) in set.entries.iter().enumerate() {
            if requested == 1 && !actual.iter().any(|s| s.id == id && s.value == value) {
                return Err("Driver did not confirm settings".into());
            }
        }
        Ok(actual)
    }

    // OpenRGB i2c_smbus_amdadl and ENESMBusInterface_i2c_smbus.
    fn transfer(&self, read: bool, bytes: &mut [u8]) -> Result<()> {
        let mut packet = I2c {
            size: size_of::<I2c>() as i32, line: 1, address: ADDRESS,
            offset: if read { 0x81 } else { 0 }, action: if read { 1 } else { 2 },
            speed: 100, len: bytes.len() as i32, data: bytes.as_mut_ptr(),
        };
        unsafe {
            check(export!(self.dll, "Display_WriteAndReadI2C", (Ptr, i32, *mut I2c))(
                self.ctx, self.index, &mut packet))
        }
    }

    fn read(&self, reg: u16) -> Result<u8> {
        self.transfer(false, &mut select(reg))?;
        let mut byte = [0];
        self.transfer(true, &mut byte)?;
        Ok(byte[0])
    }

    fn write(&self, reg: u16, value: u8) -> Result<()> {
        self.transfer(false, &mut select(reg))?;
        self.transfer(false, &mut packet(value))
    }

    fn detect_ene(&self) -> Result<(u16, u8)> {
        let mut fw = Vec::new();
        for reg in 0x1000..0x1010 {
            let byte = self.read(reg)?;
            if byte == 0 { break; }
            if !byte.is_ascii_graphic() { return Err(NA.into()); }
            fw.push(byte);
        }
        if fw.len() < 8 || !(fw.starts_with(b"AU") || fw.starts_with(b"ENE")) {
            return Err(NA.into());
        }
        // OpenRGB ENESMBusController: LED_COUNT_0107 and _1110 at offset 3.
        let v2 = matches!(fw.as_slice(), b"AUMA0-E6K5-0107" | b"AUMA0-E6K5-1110"
            | b"AUMA0-E6K5-1107" | b"AUMA0-E6K5-1111");
        let count = self.read(if v2 { 0x1c03 } else { 0x1c02 })?;
        if count == 0 || count > if v2 { 32 } else { 5 } { return Err(NA.into()); }
        Ok((if v2 { 0x8160 } else { 0x8010 }, count))
    }

    fn rgb(&self) -> Result<Rgb> {
        let (base, _) = self.ene.ok_or(NA)?;
        let direct = self.read(0x8020)? != 0;
        let addr = match (direct, base) {
            (true, 0x8160) => 0x8100,
            (true, _) => 0x8000,
            _ => base,
        };
        Ok(Rgb {
            mode: if direct { 1 } else { self.read(0x8021)? },
            color: [self.read(addr)?, self.read(addr + 2)?, self.read(addr + 1)?],
        })
    }
}

const ADDRESS: i32 = 0x67 << 1;

fn select(reg: u16) -> [u8; 3] {
    let [hi, lo] = reg.to_be_bytes();
    [0, hi, lo]
}

fn packet(value: u8) -> [u8; 2] { [1, value] }
fn rbg([r, g, b]: [u8; 3]) -> [u8; 3] { [r, b, g] }

fn colored(mode: u8) -> Result<bool> {
    match mode {
        1..=3 => Ok(true), // static, breathing, flashing
        0 | 4 | 5 => Ok(false), // off, spectrum cycle, rainbow
        _ => Err("Unsupported mode".into()),
    }
}

fn validate(s: &Setting, value: i32) -> Result<()> {
    if (s.min..=s.max).contains(&value) { Ok(()) } else { Err("Outside GPU limits".into()) }
}

static DEVICE: OnceLock<Result<Mutex<Adl>>> = OnceLock::new();

fn with_device<T>(f: impl FnOnce(&Adl) -> Result<T>) -> Result<T> {
    let device = DEVICE.get_or_init(|| unsafe { Adl::open() }.map(Mutex::new))
        .as_ref().map_err(String::clone)?;
    let guard = device.lock().map_err(|_| NA)?;
    f(&guard)
}

pub fn is_available() -> bool { with_device(|_| Ok(())).is_ok() }
pub fn has_rgb() -> bool { with_device(|a| Ok(a.ene.is_some())).unwrap_or(false) }
pub fn telemetry() -> Result<Telemetry> { with_device(Adl::sample) }
pub fn settings() -> Result<Vec<Setting>> { with_device(Adl::settings) }
pub fn set_settings(changes: Vec<Change>) -> Result<Vec<Setting>> {
    with_device(|a| a.update(Some(changes)))
}
pub fn reset_settings() -> Result<Vec<Setting>> { with_device(|a| a.update(None)) }
pub fn rgb() -> Result<Rgb> { with_device(Adl::rgb) }

pub fn set_rgb(rgb: Rgb, save: bool) -> Result<()> {
    with_device(|a| {
        let (base, count) = a.ene.ok_or(NA)?;
        let color = colored(rgb.mode)?;
        a.write(0x8020, 0)?;
        a.write(0x80a0, 1)?;
        if color {
            for led in 0..u16::from(count) {
                for (i, byte) in rbg(rgb.color).into_iter().enumerate() {
                    a.write(base + led * 3 + i as u16, byte)?;
                }
            }
        }
        a.write(0x8021, rgb.mode)?;
        a.write(0x8022, 2)?;
        a.write(0x8023, 0)?;
        a.write(0x80a0, 1)?;
        if save { a.write(0x80a0, 0xaa)?; }
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(target_pointer_width = "64")]
    fn sdk_layouts() {
        assert_eq!(size_of::<AdapterInfo>(), 1572);
        assert_eq!(size_of::<MemoryInfo2>(), 296);
        assert_eq!(size_of::<PmLog>(), 2052);
        assert_eq!(size_of::<Init>(), 1240);
        assert_eq!(size_of::<Current>(), 312);
        assert_eq!(size_of::<Set>(), 928);
        assert_eq!(size_of::<I2c>(), 40);
    }

    #[test]
    fn limits() {
        let s = Setting { id: 9, min: -10, max: 15, default: 0, value: 0 };
        for v in [-11, -10, 0, 15, 16] {
            assert_eq!(validate(&s, v).is_ok(), (-10..=15).contains(&v));
        }
    }

    #[test]
    fn ene_protocol() {
        assert_eq!(ADDRESS, 0xce);
        assert_eq!(select(0x8160), [0, 0x81, 0x60]);
        assert_eq!(packet(0xaa), [1, 0xaa]);
        assert_eq!(rbg([1, 2, 3]), [1, 3, 2]);
        for mode in 0..=5 {
            assert_eq!(colored(mode), Ok((1..=3).contains(&mode)));
        }
        assert!(colored(6).is_err());
    }

    #[test]
    fn no_adapter_is_normal() {
        if !is_available() {
            assert!(!has_rgb());
            assert!(telemetry().is_err() && settings().is_err() && rgb().is_err());
        }
    }
}
