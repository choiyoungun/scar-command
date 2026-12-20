# Shared Cross-App Modules (`src-tauri/src/modules/`)

Vendor-neutral Rust modules designed for 100% compatibility between **SCAR COMMAND** and **A16 Command**.

## Conventions
- Pure Rust + `windows-sys` + `serde` (no ASUS ATKACPI or Gigabyte WMI dependencies).
- Every module exposes `pub fn is_available() -> bool`.
- All child processes (`powercfg`, `powershell`) use `CREATE_NO_WINDOW` (`0x08000000`).
- JSON field names use `snake_case` matching SCAR COMMAND's existing DTO convention.

## Modules & Tauri Commands

### 1. `power_options.rs` — Windows Power Options (`powercfg`)
- `is_available() -> bool`
- `get_power_options() -> PowerOptionsSnapshot`
- `set_power_plan(guid: String) -> Result<PowerOptionsSnapshot, String>`
- `set_cpu_boost_mode(ac: Option<u32>, dc: Option<u32>) -> Result<PowerOptionsSnapshot, String>`
  - Values: `0`=Disabled, `1`=Enabled, `2`=Aggressive, `3`=Efficient Enabled, `4`=Efficient Aggressive
- `set_power_timeouts(screen_off_ac_min: Option<u32>, screen_off_dc_min: Option<u32>, sleep_ac_min: Option<u32>, sleep_dc_min: Option<u32>) -> Result<PowerOptionsSnapshot, String>`
- `set_lid_action(ac: Option<u32>, dc: Option<u32>) -> Result<PowerOptionsSnapshot, String>`
  - Values: `0`=Do nothing, `1`=Sleep, `2`=Hibernate, `3`=Shut down

### 2. `razer_mouse.rs` — Razer Mouse USB HID (Zero Synapse)
- `is_available() -> bool`
- `get_razer_mouse_status() -> RazerMouseStatus`
- `set_razer_dpi(dpi_x: u16, dpi_y: u16) -> Result<RazerMouseStatus, String>`
- `set_razer_polling_rate(hz: u16) -> Result<RazerMouseStatus, String>` (`125` | `500` | `1000`)
- `set_razer_rgb(mode: String, r: u8, g: u8, b: u8, brightness: u8) -> Result<RazerMouseStatus, String>`
  - Modes: `"static"` | `"breathing"` | `"spectrum"` | `"off"`

### 3. `keyboard_ctl.rs` — Universal BT/USB Keyboard Control & Low-Level Hook
- `is_available() -> bool`
- `get_keyboard_devices() -> Vec<KeyboardDeviceInfo>`
- `get_keyboard_ctl_config() -> KeyboardCtlConfig`
- `set_keyboard_ctl_config(cfg: KeyboardCtlConfig) -> Result<KeyboardCtlConfig, String>`
