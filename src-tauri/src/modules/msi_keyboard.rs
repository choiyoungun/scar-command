//! MSI Vigor RGB. Only modify offsets verified in USB captures.
use serde::{Deserialize, Serialize};

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct MsiKeyboardStatus {
    pub connected: bool,
    pub model: Option<String>,
    pub vid: Option<String>,
    pub pid: Option<String>,
    pub effect: Option<String>,
    pub color: Option<[u8; 3]>,
    pub brightness: Option<u8>,
    pub speed: Option<u8>,
}

const EFFECTS: [(&str, u8); 10] = [
    ("overlap", 0),
    ("static", 1),
    ("breathing", 2),
    ("wave", 3),
    ("radar", 4),
    ("whirlpool", 6),
    ("horizon", 8),
    ("ripple", 9),
    ("reactive", 10),
    ("off", 12),
];

fn effect_id(name: &str) -> Result<u8, String> {
    EFFECTS
        .iter()
        .find(|e| e.0 == name)
        .map(|e| e.1)
        .ok_or_else(|| format!("Unknown MSI effect: {name}"))
}

#[allow(dead_code)]
pub fn is_available() -> bool {
    get_msi_keyboard_status().is_ok_and(|s| s.connected)
}

pub fn get_msi_keyboard_status() -> Result<MsiKeyboardStatus, String> {
    #[cfg(windows)]
    {
        windows::access(None)
    }
    #[cfg(not(windows))]
    {
        Ok(Default::default())
    }
}

pub fn set_msi_keyboard_rgb(
    effect: &str,
    color: [u8; 3],
    brightness: Option<u8>,
    speed: Option<u8>,
    save: bool,
) -> Result<MsiKeyboardStatus, String> {
    let id = effect_id(effect)?;
    #[cfg(windows)]
    {
        windows::access(Some((
            Settings {
                id,
                color,
                brightness: brightness
                    .filter(|_| matches!(id, 0 | 2))
                    .map(|v| v.clamp(1, 5)),
                speed: speed.filter(|_| id == 2).map(|v| v.clamp(1, 3)),
            },
            save,
        )))
    }
    #[cfg(not(windows))]
    {
        let _ = (id, color, brightness, speed, save);
        Err("MSI keyboard disconnected".into())
    }
}

#[cfg(any(windows, test))]
struct Settings {
    id: u8,
    color: [u8; 3],
    brightness: Option<u8>,
    speed: Option<u8>,
}

#[cfg(any(windows, test))]
impl Settings {
    fn block(&self) -> Option<u8> {
        match self.id {
            0 if self.brightness.is_some() => Some(0),
            1 => Some(1),
            2 if self.speed.is_some() || self.brightness.is_some() => Some(2),
            _ => None,
        }
    }
    fn update(&self, mut data: [u8; 64]) -> [u8; 64] {
        data[1] = 0x21;
        if self.id == 1 {
            data[48..51].copy_from_slice(&self.color);
        }
        if let Some(level) = self.brightness {
            let value = level.clamp(1, 5) * 0x33;
            match self.id {
                0 => {
                    data[15] = value;
                    data[39] = value;
                }
                2 => data[11] = value,
                _ => {}
            }
        }
        if self.id == 2 {
            if let Some(speed) = self.speed {
                data[14] = [3, 5, 8][usize::from(speed.clamp(1, 3) - 1)];
            }
        }
        data
    }
    fn apply(&self) -> [u8; 5] {
        [0x51, 0x28, 0, 0, self.id]
    }
}

#[cfg(any(windows, test))]
fn packet(command: &[u8]) -> [u8; 65] {
    let mut out = [0; 65];
    out[1..][..command.len()].copy_from_slice(command);
    out
}

#[cfg(any(windows, test))]
fn reply(raw: &[u8]) -> Option<[u8; 64]> {
    if raw.len() == 65 {
        raw[1..].try_into().ok()
    } else {
        raw.try_into().ok()
    }
}

#[cfg(windows)]
mod windows {
    use super::*;
    use hidapi::{HidApi, HidDevice};
    use std::sync::Mutex;

    // Serialize discovery and the entire transaction, including the final echo.
    static CACHE: Mutex<Option<(Vec<u8>, MsiKeyboardStatus)>> = Mutex::new(None);

    pub(super) fn access(change: Option<(Settings, bool)>) -> Result<MsiKeyboardStatus, String> {
        let mut cache = CACHE.lock().map_err(|e| e.to_string())?;
        let api = HidApi::new().map_err(|e| e.to_string())?;
        let found = api
            .device_list()
            .filter(|d| d.vendor_id() == 0xdb0 && matches!(d.product_id(), 0xb7a | 0xb5b))
            .filter(|d| match (d.usage_page(), d.usage()) {
                (0xff00, 1) => true,
                (0, 0 | 1) | (0xff00, 0) => d.interface_number() == 1,
                _ => false,
            })
            .max_by_key(|d| d.usage_page() == 0xff00 && d.usage() == 1);
        let Some(info) = found else {
            *cache = None;
            return if change.is_some() {
                Err("MSI keyboard disconnected".into())
            } else {
                Ok(Default::default())
            };
        };
        let path = info.path().to_bytes();
        let mut status = cache
            .as_ref()
            .filter(|(p, _)| p.as_slice() == path)
            .map(|(_, s)| s.clone())
            .unwrap_or_default();
        status.connected = true;
        status.model = Some(
            if info.product_id() == 0xb7a {
                "MSI Vigor GK71 Sonic"
            } else {
                "MSI Vigor GK50 Elite"
            }
            .into(),
        );
        status.vid = Some("0DB0".into());
        status.pid = Some(format!("{:04X}", info.product_id()));
        if let Some((settings, save)) = change {
            let dev = info.open_device(&api).map_err(|e| e.to_string())?;
            *cache = None;
            let result = (|| -> Result<(), String> {
                exchange(&dev, &[0x41, 0x80])?;
                if let Some(n) = settings.block() {
                    let block = exchange(&dev, &[0x56, 0x20, n])?;
                    exchange(&dev, &settings.update(block))?;
                }
                exchange(&dev, &settings.apply())?;
                if save {
                    exchange(&dev, &[0x50, 0x55])?;
                }
                Ok(())
            })();
            let end = exchange(&dev, &[0x41, 0]);
            result?;
            end?;
            status.effect = EFFECTS
                .iter()
                .find(|e| e.1 == settings.id)
                .map(|e| e.0.to_owned());
            status.color = (settings.id == 1).then_some(settings.color);
            status.brightness = settings.brightness;
            status.speed = settings.speed;
        }
        *cache = Some((path.to_vec(), status.clone()));
        Ok(status)
    }

    fn exchange(dev: &HidDevice, cmd: &[u8]) -> Result<[u8; 64], String> {
        let written = dev.write(&packet(cmd)).map_err(|e| e.to_string())?;
        let read = cmd.starts_with(&[0x56, 0x20]);
        let mut last = None;
        for _ in 0..4 {
            let mut buf = [0; 65];
            let len = dev.read_timeout(&mut buf, 500).map_err(|e| e.to_string())?;
            if written != 65 {
                return Err("Short MSI HID write".into());
            }
            let Some(data) = reply(&buf[..len]) else {
                continue;
            };
            if !read {
                return Ok(data);
            }
            if data[..3] == cmd[..3] && data[3] == 0 {
                if data[4..].iter().any(|&v| v != 0) {
                    return Ok(data);
                }
                last = Some(data);
            }
        }
        last.ok_or_else(|| "MSI HID reply timeout".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn settings(id: u8) -> Settings {
        Settings {
            id,
            color: [1, 2, 3],
            brightness: Some(9),
            speed: Some(0),
        }
    }
    #[test]
    fn effects_and_packets() {
        for (name, id) in EFFECTS {
            assert_eq!(effect_id(name), Ok(id));
            assert_eq!(EFFECTS.iter().find(|e| e.1 == id).unwrap().0, name);
            let p = packet(&settings(id).apply());
            assert_eq!(p.len(), 65);
            assert_eq!(&p[..6], &[0, 0x51, 0x28, 0, 0, id]);
            assert_eq!(reply(&p), reply(&p[1..]));
            assert!(p[6..].iter().all(|&b| b == 0));
        }
        assert!(effect_id("unknown").is_err());
        assert_eq!(&packet(&[0x41, 0x80])[..4], &[0, 0x41, 0x80, 0]);
    }
    #[test]
    fn preserves_block() {
        let mut block = [0xab; 64];
        block[..4].copy_from_slice(&[0x56, 0x20, 1, 0]);
        let actual = settings(1).update(block);
        block[1] = 0x21;
        block[48..51].copy_from_slice(&[1, 2, 3]);
        assert_eq!(actual, block);
        assert_eq!(settings(3).block(), None);
    }
    #[test]
    fn levels() {
        let mut s = settings(2);
        for (v, b, speed) in [
            (0, 51, 3),
            (1, 51, 3),
            (2, 102, 5),
            (3, 153, 8),
            (4, 204, 8),
            (5, 255, 8),
            (9, 255, 8),
        ] {
            s.brightness = Some(v);
            s.speed = Some(v);
            let data = s.update([0; 64]);
            assert_eq!((data[11], data[14]), (b, speed));
        }
        let overlap = settings(0).update([0; 64]);
        assert_eq!((overlap[15], overlap[39]), (255, 255));
    }
    #[test]
    fn status_without_hardware() {
        if let Ok(status) = get_msi_keyboard_status() {
            assert_eq!(status.connected, status.model.is_some());
            if !status.connected {
                assert!(status.effect.is_none());
            }
        }
    }
}
