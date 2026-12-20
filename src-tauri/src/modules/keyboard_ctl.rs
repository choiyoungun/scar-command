//! Vendor-neutral Universal Bluetooth/USB Keyboard Module.
//! - Detects connected Bluetooth & USB keyboards (including BT battery % via PnP DEVPKEY when supported).
//! - Provides OS-level Gaming Mode (Win key lock, CapsLock disable/swap to Ctrl), custom key remapping,
//!   and hotkey text macros via a dedicated background Win32 `WH_KEYBOARD_LL` hook thread.
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex, OnceLock};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct KeyboardDeviceInfo {
    pub name: String,
    /// "bluetooth" | "usb"
    pub connection_type: String,
    pub instance_id: String,
    pub battery_pct: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct KeyRemap {
    pub id: String,
    pub from_key: String,
    pub to_key: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct KeyboardMacro {
    pub id: String,
    pub name: String,
    pub trigger_key: String,
    #[serde(default)]
    pub require_ctrl: bool,
    #[serde(default)]
    pub require_alt: bool,
    pub text: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct KeyboardCtlConfig {
    #[serde(default)]
    pub win_key_lock: bool,
    /// "normal" | "disable" | "ctrl"
    #[serde(default = "default_caps_mode")]
    pub caps_lock_mode: String,
    #[serde(default)]
    pub remaps: Vec<KeyRemap>,
    #[serde(default)]
    pub macros: Vec<KeyboardMacro>,
}

fn default_caps_mode() -> String {
    "normal".into()
}

impl Default for KeyboardCtlConfig {
    fn default() -> Self {
        Self {
            win_key_lock: false,
            caps_lock_mode: "normal".into(),
            remaps: Vec::new(),
            macros: Vec::new(),
        }
    }
}

impl KeyboardCtlConfig {
    pub fn needs_hook(&self) -> bool {
        self.win_key_lock
            || self.caps_lock_mode != "normal"
            || self.remaps.iter().any(|r| r.enabled && key_name_to_vk(&r.from_key).is_some() && key_name_to_vk(&r.to_key).is_some())
            || self.macros.iter().any(|m| m.enabled && !m.text.is_empty() && key_name_to_vk(&m.trigger_key).is_some())
    }
}

/// Map a human-readable key name to a Windows Virtual-Key code.
pub fn key_name_to_vk(name: &str) -> Option<u16> {
    let k = name.trim().to_ascii_lowercase();
    match k.as_str() {
        "capslock" | "caps" => Some(0x14),
        "lctrl" | "leftctrl" | "ctrl" => Some(0xA2),
        "rctrl" | "rightctrl" => Some(0xA3),
        "lshift" | "leftshift" | "shift" => Some(0xA0),
        "rshift" | "rightshift" => Some(0xA1),
        "lalt" | "leftalt" | "alt" => Some(0xA4),
        "ralt" | "rightalt" => Some(0xA5),
        "lwin" | "leftwin" => Some(0x5B),
        "rwin" | "rightwin" => Some(0x5C),
        "esc" | "escape" => Some(0x1B),
        "tab" => Some(0x09),
        "space" => Some(0x20),
        "enter" | "return" => Some(0x0D),
        "backspace" => Some(0x08),
        "insert" | "ins" => Some(0x2D),
        "delete" | "del" => Some(0x2E),
        "home" => Some(0x24),
        "end" => Some(0x23),
        "pageup" | "pgup" => Some(0x21),
        "pagedown" | "pgdn" => Some(0x22),
        "printscreen" | "prtsc" => Some(0x2C),
        "scrolllock" => Some(0x91),
        "pause" => Some(0x13),
        "apps" | "menu" => Some(0x5D),
        "f1" => Some(0x70),
        "f2" => Some(0x71),
        "f3" => Some(0x72),
        "f4" => Some(0x73),
        "f5" => Some(0x74),
        "f6" => Some(0x75),
        "f7" => Some(0x76),
        "f8" => Some(0x77),
        "f9" => Some(0x78),
        "f10" => Some(0x79),
        "f11" => Some(0x7A),
        "f12" => Some(0x7B),
        "f13" => Some(0x7C),
        "f14" => Some(0x7D),
        "f15" => Some(0x7E),
        "f16" => Some(0x7F),
        "f17" => Some(0x80),
        "f18" => Some(0x81),
        "f19" => Some(0x82),
        "f20" => Some(0x83),
        "f21" => Some(0x84),
        "f22" => Some(0x85),
        "f23" => Some(0x86),
        "f24" => Some(0x87),
        _ => {
            if k.len() == 1 {
                let b = k.as_bytes()[0];
                if b.is_ascii_lowercase() {
                    return Some((b - b'a' + 0x41) as u16);
                }
                if b.is_ascii_digit() {
                    return Some(b as u16);
                }
            }
            None
        }
    }
}

pub fn is_available() -> bool {
    cfg!(windows)
}

#[cfg(windows)]
pub fn detect_keyboards() -> Vec<KeyboardDeviceInfo> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let ps = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$results = @()
$seen = @{}

# 1. Bluetooth keyboards / HID devices (with DEVPKEY_Device_BatteryPlusCharging when available)
$btDevs = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object {
    $_.InstanceId -match '^BTHENUM\DEV_|^BTHLE\DEV_' -and $_.Status -eq 'OK'
}
foreach ($d in $btDevs) {
    $name = $d.FriendlyName
    if (-not $name) { continue }
    $id = $d.InstanceId
    $mac = ''
    if ($id -match 'DEV_([0-9A-Fa-f]{12})') { $mac = $Matches[1].ToUpper() }
    # Check if this BT device has an associated Keyboard or HID child or keyboard-like name
    $isKbd = ($name -match 'Keychron|BK620|Keyboard|K[0-9]|HHKB|Realforce|Leopold|Logi|MX Keys|Anne|Ducky|Filco|Nuphy|CROAD')
    if (-not $isKbd -and $mac) {
        $child = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object {
            ($_.Class -eq 'Keyboard' -or $_.FriendlyName -match 'Bluetooth HID') -and $_.InstanceId -match $mac
        } | Select-Object -First 1
        if ($child) { $isKbd = $true }
    }
    if (-not $isKbd) { continue }

    $bat = $null
    $prop = Get-PnpDeviceProperty -InstanceId $id -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2' -ErrorAction SilentlyContinue
    if ($prop -and $prop.Data -ne $null) { $bat = [int]$prop.Data }

    $key = if ($mac) { "BT:$mac" } else { "BT:$name" }
    if (-not $seen.ContainsKey($key)) {
        $seen[$key] = $true
        $results += [PSCustomObject]@{
            name = $name
            connection_type = 'bluetooth'
            instance_id = $id
            battery_pct = $bat
        }
    }
}

# 2. USB external keyboards (deduplicated by VID+PID, skipping internal PS/2 & Razer mouse keyboard interfaces)
$usbKbds = Get-PnpDevice -PresentOnly -Class Keyboard -ErrorAction SilentlyContinue | Where-Object {
    $_.Status -eq 'OK' -and $_.InstanceId -match 'VID_([0-9A-Fa-f]{4})&PID_([0-9A-Fa-f]{4})'
}
foreach ($d in $usbKbds) {
    if ($d.InstanceId -match 'VID_([0-9A-Fa-f]{4})&PID_([0-9A-Fa-f]{4})') {
        $vid = $Matches[1].ToUpper()
        $pidHex = $Matches[2].ToUpper()
        if ($vid -eq '0B05' -or $vid -eq '1532') { continue } # skip ASUS laptop internal Aura / Razer mouse virtual kbd
        $key = "USB:$vid:$pidHex"
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = $true
        $label = $d.FriendlyName
        if ($vid -eq '0C45' -and $pidHex -eq '7633') {
            $label = 'USB Mechanical Keyboard (Sonix VID_0C45)'
        } elseif (-not $label -or $label -match '^HID') {
            $label = "USB Keyboard (VID_$vid&PID_$pidHex)"
        }
        $results += [PSCustomObject]@{
            name = $label
            connection_type = 'usb'
            instance_id = $d.InstanceId
            battery_pct = $null
        }
    }
}

ConvertTo-Json -InputObject @($results) -Compress
"#;

    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-Command", ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let Ok(o) = out else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&o.stdout);
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed == "null" {
        return Vec::new();
    }
    serde_json::from_str::<Vec<KeyboardDeviceInfo>>(trimmed).unwrap_or_default()
}

#[cfg(not(windows))]
pub fn detect_keyboards() -> Vec<KeyboardDeviceInfo> {
    Vec::new()
}

#[cfg(windows)]
mod hook {
    use super::*;
    use std::thread::JoinHandle;
    use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
        KEYEVENTF_KEYUP, KEYEVENTF_UNICODE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, PostThreadMessageW, SetWindowsHookExW,
        TranslateMessage, UnhookWindowsHookEx, KBDLLHOOKSTRUCT, MSG, WH_KEYBOARD_LL, WM_KEYDOWN,
        WM_KEYUP, WM_QUIT, WM_SYSKEYDOWN, WM_SYSKEYUP,
    };

    const LLKHF_INJECTED: u32 = 0x10;

    #[derive(Clone)]
    struct CompiledRemap {
        from_vk: u16,
        to_vk: u16,
    }

    #[derive(Clone)]
    struct CompiledMacro {
        trigger_vk: u16,
        require_ctrl: bool,
        require_alt: bool,
        text: String,
    }

    #[derive(Clone, Default)]
    struct CompiledConfig {
        win_key_lock: bool,
        caps_lock_mode: String,
        remaps: Vec<CompiledRemap>,
        macros: Vec<CompiledMacro>,
    }

    struct HookManager {
        thread_id: u32,
        handle: Option<JoinHandle<()>>,
    }

    static COMPILED_CFG: OnceLock<Arc<Mutex<CompiledConfig>>> = OnceLock::new();
    static MANAGER: OnceLock<Mutex<HookManager>> = OnceLock::new();

    fn cfg_store() -> &'static Arc<Mutex<CompiledConfig>> {
        COMPILED_CFG.get_or_init(|| Arc::new(Mutex::new(CompiledConfig::default())))
    }

    fn mgr_store() -> &'static Mutex<HookManager> {
        MANAGER.get_or_init(|| Mutex::new(HookManager { thread_id: 0, handle: None }))
    }

    fn send_vk(vk: u16, key_up: bool) {
        unsafe {
            let input = INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: vk,
                        wScan: 0,
                        dwFlags: if key_up { KEYEVENTF_KEYUP } else { 0 },
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            };
            SendInput(1, &input, std::mem::size_of::<INPUT>() as i32);
        }
    }

    fn send_unicode_text(text: String) {
        std::thread::spawn(move || {
            let utf16: Vec<u16> = text.encode_utf16().collect();
            let mut inputs = Vec::with_capacity(utf16.len() * 2);
            for unit in utf16 {
                inputs.push(INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: 0,
                            wScan: unit,
                            dwFlags: KEYEVENTF_UNICODE,
                            time: 0,
                            dwExtraInfo: 0,
                        },
                    },
                });
                inputs.push(INPUT {
                    r#type: INPUT_KEYBOARD,
                    Anonymous: INPUT_0 {
                        ki: KEYBDINPUT {
                            wVk: 0,
                            wScan: unit,
                            dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                            time: 0,
                            dwExtraInfo: 0,
                        },
                    },
                });
            }
            if !inputs.is_empty() {
                unsafe {
                    SendInput(
                        inputs.len() as u32,
                        inputs.as_ptr(),
                        std::mem::size_of::<INPUT>() as i32,
                    );
                }
            }
        });
    }

    unsafe extern "system" fn ll_keyboard_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code >= 0 && lparam != 0 {
            let kb = &*(lparam as *const KBDLLHOOKSTRUCT);
            // Ignore our own injected keys to prevent infinite recursion
            if (kb.flags & LLKHF_INJECTED) == 0 {
                let vk = kb.vkCode as u16;
                let is_down = wparam as u32 == WM_KEYDOWN || wparam as u32 == WM_SYSKEYDOWN;
                let is_up = wparam as u32 == WM_KEYUP || wparam as u32 == WM_SYSKEYUP;

                if let Ok(cfg) = cfg_store().try_lock() {
                    // 1. Gaming Mode: Win Key Lock
                    if cfg.win_key_lock && (vk == 0x5B || vk == 0x5C) {
                        return 1;
                    }

                    // 2. CapsLock mode
                    if vk == 0x14 {
                        if cfg.caps_lock_mode == "disable" {
                            return 1;
                        } else if cfg.caps_lock_mode == "ctrl" {
                            if is_down {
                                send_vk(0xA2, false);
                                return 1;
                            } else if is_up {
                                send_vk(0xA2, true);
                                return 1;
                            }
                        }
                    }

                    // 3. Custom Key Remaps
                    for remap in &cfg.remaps {
                        if remap.from_vk == vk {
                            if is_down {
                                send_vk(remap.to_vk, false);
                                return 1;
                            } else if is_up {
                                send_vk(remap.to_vk, true);
                                return 1;
                            }
                        }
                    }

                    // 4. Hotkey Macros (trigger on keydown)
                    if is_down && !cfg.macros.is_empty() {
                        let ctrl_down = (GetAsyncKeyState(0x11) as u16 & 0x8000) != 0;
                        let alt_down = (GetAsyncKeyState(0x12) as u16 & 0x8000) != 0;
                        for mac in &cfg.macros {
                            if mac.trigger_vk == vk
                                && (!mac.require_ctrl || ctrl_down)
                                && (!mac.require_alt || alt_down)
                            {
                                send_unicode_text(mac.text.clone());
                                return 1;
                            }
                        }
                    }
                }
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }

    pub fn sync_hook(cfg: &KeyboardCtlConfig) {
        let compiled = CompiledConfig {
            win_key_lock: cfg.win_key_lock,
            caps_lock_mode: cfg.caps_lock_mode.clone(),
            remaps: cfg
                .remaps
                .iter()
                .filter(|r| r.enabled)
                .filter_map(|r| {
                    Some(CompiledRemap {
                        from_vk: key_name_to_vk(&r.from_key)?,
                        to_vk: key_name_to_vk(&r.to_key)?,
                    })
                })
                .collect(),
            macros: cfg
                .macros
                .iter()
                .filter(|m| m.enabled && !m.text.is_empty())
                .filter_map(|m| {
                    Some(CompiledMacro {
                        trigger_vk: key_name_to_vk(&m.trigger_key)?,
                        require_ctrl: m.require_ctrl,
                        require_alt: m.require_alt,
                        text: m.text.clone(),
                    })
                })
                .collect(),
        };

        if let Ok(mut guard) = cfg_store().lock() {
            *guard = compiled;
        }

        let want_active = cfg.needs_hook();
        let mut mgr = mgr_store().lock().unwrap();

        if !want_active {
            if mgr.thread_id != 0 {
                unsafe {
                    PostThreadMessageW(mgr.thread_id, WM_QUIT, 0, 0);
                }
                mgr.thread_id = 0;
            }
            if let Some(h) = mgr.handle.take() {
                let _ = h.join();
            }
            return;
        }

        if mgr.handle.is_some() {
            // Already running; updated compiled config is live immediately.
            return;
        }

        let (tx, rx) = std::sync::mpsc::channel::<u32>();
        let handle = std::thread::spawn(move || unsafe {
            let tid = GetCurrentThreadId();
            let _ = tx.send(tid);
            let hhook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(ll_keyboard_proc), std::ptr::null_mut(), 0);
            if hhook.is_null() {
                return;
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            UnhookWindowsHookEx(hhook);
        });

        if let Ok(tid) = rx.recv() {
            mgr.thread_id = tid;
        }
        mgr.handle = Some(handle);
    }

    pub fn stop_hook() {
        sync_hook(&KeyboardCtlConfig::default());
    }
}

pub fn apply_config(cfg: &KeyboardCtlConfig) {
    #[cfg(windows)]
    {
        hook::sync_hook(cfg);
    }
    #[cfg(not(windows))]
    {
        let _ = cfg;
    }
}

pub fn shutdown_hook() {
    #[cfg(windows)]
    {
        hook::stop_hook();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_common_keys_to_vk() {
        assert_eq!(key_name_to_vk("CapsLock"), Some(0x14));
        assert_eq!(key_name_to_vk("Ctrl"), Some(0xA2));
        assert_eq!(key_name_to_vk("Insert"), Some(0x2D));
        assert_eq!(key_name_to_vk("Delete"), Some(0x2E));
        assert_eq!(key_name_to_vk("F13"), Some(0x7C));
        assert_eq!(key_name_to_vk("a"), Some(0x41));
        assert_eq!(key_name_to_vk("1"), Some(0x31));
        assert_eq!(key_name_to_vk("NonExistentKey"), None);
    }

    #[test]
    fn hook_only_activates_when_feature_enabled() {
        let mut cfg = KeyboardCtlConfig::default();
        assert!(!cfg.needs_hook());

        cfg.win_key_lock = true;
        assert!(cfg.needs_hook());

        cfg.win_key_lock = false;
        cfg.remaps.push(KeyRemap {
            id: "1".into(),
            from_key: "Insert".into(),
            to_key: "Delete".into(),
            enabled: false,
        });
        assert!(!cfg.needs_hook());
        cfg.remaps[0].enabled = true;
        assert!(cfg.needs_hook());
    }
}
