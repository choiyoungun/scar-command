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

### 4. `net_stabilize.rs` — Network & Bluetooth Stabilization (Single-UAC)
- `is_available() -> bool`
- `get_net_stabilize_status() -> NetStabilizeStatus` (read-only, no UAC required)
  - Inspects Windows Fast Startup (`HiberbootEnabled`), `powercfg` AC/DC (PCIe ASPM, Wireless Adapter Power Saving, USB Selective Suspend), WMI `root\wmi` `MSPower_DeviceEnable` for USB Root Hubs / Bluetooth / LAN / Wi-Fi, and Intel/Realtek NIC advanced properties (`MIMOPowerSaveMode`, `uAPSDSupport`, `EnableGreenEthernet`, `PowerSavingMode`, `*EEE`).
- `apply_net_stabilize(req: NetStabilizeRequest) -> Result<NetStabilizeApplyResult, String>`
  - Batches selected fixes into a single hidden UAC elevation (`ShellExecuteExW` `runas` + `SW_HIDE`, or direct when already elevated).
- Helper exports for reuse: `is_process_elevated()`, `run_ps_script_elevated(path)`, `realtek_post_install_ps_snippet()`.

### 5. `msi_keyboard.rs` — MSI Vigor USB HID RGB

- `get_msi_keyboard_status() -> MsiKeyboardStatus` detects GK71 Sonic and GK50 Elite. Settings reflect the last successful apply in this process, or null.
- `set_msi_keyboard_rgb(effect, r, g, b, brightness?, speed?, save?)` updates static RGB, overlap/breathing brightness (1–5) and breathing speed (1–3). Saving defaults to true.
- For A16 Command, include `hidapi` 2.6 under Windows dependencies and run both calls on blocking workers. Other platforms report disconnected.

## ASUS AMD GPU RGB & Settings

Copy amd_gpu.rs into A16 Command and export it from mod.rs. Requires Windows x64,
serde derive and windows-sys 0.59 with Win32_Foundation and Win32_System_LibraryLoader.
Call is_available() and has_rgb() on a worker. Discovery caches the first usable
active discrete Radeon and its System32 ADL context until restart. All calls serialize.
telemetry() returns optional PMLog sensors and VRAM in MiB. settings() exposes
supported OD8 IDs and live limits. Pass only edited Change entries to set_settings().
reset_settings() restores exposed controls only. Writes may require elevation.
rgb() reads the first LED as the uniform color. set_rgb(rgb, false) previews all
LEDs on detected ASUS ENE cards. Reserve true for explicit flash saves.
