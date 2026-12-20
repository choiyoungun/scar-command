//! ASUS Official Driver & BIOS Update Checker via ASUS public support JSON API.
//! Uses Windows native WinHTTP (zero extra TLS/HTTP crate overhead) + Win32_PnPSignedDriver matching.
use crate::capabilities::normalize_support_model;
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::HashSet;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriverUpdateItem {
    pub category: String,
    pub title: String,
    pub description: String,
    pub latest_version: String,
    pub local_version: Option<String>,
    pub release_date: String,
    pub file_size: String,
    pub download_url: String,
    pub is_bios: bool,
    /// "up_to_date" | "update_available" | "unknown"
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AsusUpdateReport {
    pub model: String,
    pub queried_model: String,
    pub local_bios: String,
    pub bios_items: Vec<DriverUpdateItem>,
    pub driver_items: Vec<DriverUpdateItem>,
    pub updates_available: usize,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Deserialize)]
struct AsusApiRoot {
    #[serde(rename = "Result")]
    result: Option<AsusApiResult>,
}

#[derive(Debug, Clone, Deserialize)]
struct AsusApiResult {
    #[serde(rename = "Obj", default)]
    obj: Vec<AsusCategoryObj>,
}

#[derive(Debug, Clone, Deserialize)]
struct AsusCategoryObj {
    #[serde(rename = "Name", default)]
    name: String,
    #[serde(rename = "Files", default)]
    files: Vec<AsusFileObj>,
}

#[derive(Debug, Clone, Deserialize)]
struct AsusFileObj {
    #[serde(rename = "Version", default)]
    version: Option<String>,
    #[serde(rename = "Title", default)]
    title: Option<String>,
    #[serde(rename = "Description", default)]
    description: Option<String>,
    #[serde(rename = "FileSize", default)]
    file_size: Option<String>,
    #[serde(rename = "ReleaseDate", default)]
    release_date: Option<String>,
    #[serde(rename = "DownloadUrl", default)]
    download_url: Option<AsusDownloadUrl>,
}

#[derive(Debug, Clone, Deserialize)]
struct AsusDownloadUrl {
    #[serde(rename = "Global", default)]
    global: Option<String>,
    #[serde(rename = "China", default)]
    china: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct LocalPnpDriver {
    #[serde(rename = "DeviceName", default)]
    device_name: Option<String>,
    #[serde(rename = "DriverVersion", default)]
    driver_version: Option<String>,
    #[serde(rename = "Manufacturer", default)]
    manufacturer: Option<String>,
    #[serde(rename = "DeviceClass", default)]
    device_class: Option<String>,
}

fn percent_encode_query(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

/// Strip basic HTML tags and collapse whitespace into a clean single-line summary.
pub fn strip_html_summary(raw: &str, max_chars: usize) -> String {
    let replaced = raw
        .replace("<br/>", " ")
        .replace("<br />", " ")
        .replace("<br>", " ")
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"");

    let mut plain = String::with_capacity(replaced.len());
    let mut in_tag = false;
    for ch in replaced.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => plain.push(ch),
            _ => {}
        }
    }

    let cleaned = plain
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_start_matches("Description :")
        .trim_start_matches("Description:")
        .trim()
        .to_string();

    if cleaned.chars().count() > max_chars {
        let mut s: String = cleaned.chars().take(max_chars.saturating_sub(1)).collect();
        s.push('…');
        s
    } else {
        cleaned
    }
}

/// Extract numeric BIOS version (e.g., "G733CX.318" -> Some(318), "4016" -> Some(4016)).
pub fn extract_bios_number(raw: &str) -> Option<u64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    // Prefer segment after '.' if present (e.g., "G713RS.327" -> "327")
    if let Some(after_dot) = trimmed.rsplit('.').next() {
        let digits: String = after_dot.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() {
            if let Ok(n) = digits.parse::<u64>() {
                return Some(n);
            }
        }
    }
    // Fallback: last contiguous digit run
    let mut best: Option<u64> = None;
    let mut cur = String::new();
    for c in trimmed.chars() {
        if c.is_ascii_digit() {
            cur.push(c);
        } else if !cur.is_empty() {
            if let Ok(n) = cur.parse::<u64>() {
                best = Some(n);
            }
            cur.clear();
        }
    }
    if !cur.is_empty() {
        if let Ok(n) = cur.parse::<u64>() {
            best = Some(n);
        }
    }
    best
}

/// Parse dotted version string into numeric tuple (e.g., "V1125.008.0515.2022" -> [1125, 8, 515, 2022]).
pub fn parse_version_parts(raw: &str) -> Vec<u64> {
    let s = raw.trim().trim_start_matches(|c| c == 'V' || c == 'v');
    // Take first whitespace-delimited token that contains digits
    let token = s
        .split_whitespace()
        .find(|t| t.chars().any(|c| c.is_ascii_digit()))
        .unwrap_or(s);
    let mut parts = Vec::new();
    for seg in token.split(|c: char| c == '.' || c == '-' || c == '_') {
        let digits: String = seg.chars().filter(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() {
            if let Ok(n) = digits.parse::<u64>() {
                parts.push(n);
            }
        }
    }
    parts
}

/// Compare two version strings numerically. Returns None if either has no numeric version.
pub fn compare_versions(local: &str, latest: &str) -> Option<Ordering> {
    let a = parse_version_parts(local);
    let b = parse_version_parts(latest);
    if a.is_empty() || b.is_empty() {
        return None;
    }
    let len = a.len().max(b.len());
    for i in 0..len {
        let va = *a.get(i).unwrap_or(&0);
        let vb = *b.get(i).unwrap_or(&0);
        match va.cmp(&vb) {
            Ordering::Equal => continue,
            ord => return Some(ord),
        }
    }
    Some(Ordering::Equal)
}

#[cfg(windows)]
fn winhttp_get_https(host: &str, path: &str) -> Result<String, String> {
    use windows_sys::Win32::Networking::WinHttp::{
        WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest, WinHttpQueryDataAvailable,
        WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse, WinHttpSendRequest,
        WinHttpSetTimeouts, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_FLAG_SECURE,
        WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
    };

    let ua: Vec<u16> = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) SCAR-COMMAND/1.1"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let host_w: Vec<u16> = host.encode_utf16().chain(Some(0)).collect();
    let path_w: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
    let verb_w: Vec<u16> = "GET".encode_utf16().chain(Some(0)).collect();

    unsafe {
        let h_session = WinHttpOpen(
            ua.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            std::ptr::null(),
            std::ptr::null(),
            0,
        );
        if h_session.is_null() {
            return Err("WinHttpOpen failed".into());
        }
        WinHttpSetTimeouts(h_session, 10_000, 10_000, 15_000, 20_000);

        let h_connect = WinHttpConnect(h_session, host_w.as_ptr(), 443, 0);
        if h_connect.is_null() {
            WinHttpCloseHandle(h_session);
            return Err("WinHttpConnect failed".into());
        }

        let h_request = WinHttpOpenRequest(
            h_connect,
            verb_w.as_ptr(),
            path_w.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            WINHTTP_FLAG_SECURE,
        );
        if h_request.is_null() {
            WinHttpCloseHandle(h_connect);
            WinHttpCloseHandle(h_session);
            return Err("WinHttpOpenRequest failed".into());
        }

        let sent = WinHttpSendRequest(
            h_request,
            std::ptr::null(),
            0,
            std::ptr::null(),
            0,
            0,
            0,
        );
        if sent == 0 || WinHttpReceiveResponse(h_request, std::ptr::null_mut()) == 0 {
            WinHttpCloseHandle(h_request);
            WinHttpCloseHandle(h_connect);
            WinHttpCloseHandle(h_session);
            return Err("ASUS support API request failed (network/timeout)".into());
        }

        let mut status_code: u32 = 0;
        let mut status_size: u32 = std::mem::size_of::<u32>() as u32;
        WinHttpQueryHeaders(
            h_request,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            std::ptr::null(),
            &mut status_code as *mut u32 as *mut core::ffi::c_void,
            &mut status_size,
            std::ptr::null_mut(),
        );

        let mut body = Vec::new();
        loop {
            let mut avail: u32 = 0;
            if WinHttpQueryDataAvailable(h_request, &mut avail) == 0 || avail == 0 {
                break;
            }
            let chunk_len = avail.min(65536) as usize;
            let mut buf = vec![0u8; chunk_len];
            let mut read: u32 = 0;
            if WinHttpReadData(
                h_request,
                buf.as_mut_ptr() as *mut core::ffi::c_void,
                chunk_len as u32,
                &mut read,
            ) == 0
                || read == 0
            {
                break;
            }
            body.extend_from_slice(&buf[..read as usize]);
        }

        WinHttpCloseHandle(h_request);
        WinHttpCloseHandle(h_connect);
        WinHttpCloseHandle(h_session);

        if status_code != 200 {
            return Err(format!("ASUS API returned HTTP {}", status_code));
        }
        String::from_utf8(body).map_err(|e| format!("Invalid UTF-8 from ASUS API: {}", e))
    }
}

#[cfg(not(windows))]
fn winhttp_get_https(_host: &str, _path: &str) -> Result<String, String> {
    Err("ASUS Driver API requires Windows".into())
}

#[cfg(windows)]
fn read_local_pnp_drivers() -> Vec<LocalPnpDriver> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let ps = "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName -and $_.DriverVersion } | Select-Object DeviceName, DriverVersion, Manufacturer, DeviceClass | ConvertTo-Json -Compress";
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-Command", ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let Ok(o) = out else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&o.stdout);
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    serde_json::from_str::<Vec<LocalPnpDriver>>(trimmed).unwrap_or_default()
}

#[cfg(not(windows))]
fn read_local_pnp_drivers() -> Vec<LocalPnpDriver> {
    Vec::new()
}

#[derive(Debug, Deserialize)]
struct LocalAppxPackage {
    #[serde(rename = "Name")]
    name: Option<String>,
    #[serde(rename = "Version")]
    version: Option<String>,
}

#[cfg(windows)]
fn read_local_appx_packages() -> Vec<LocalAppxPackage> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let ps = "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; @(Get-AppxPackage | Where-Object { $_.Name -match 'ASUS|MyASUS|ROG|ArmouryCrate|GlideX|ScreenXpert|Dolby' } | Select-Object Name, Version) | ConvertTo-Json -Compress";
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-Command", ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let Ok(o) = out else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&o.stdout);
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    if trimmed.starts_with('{') {
        serde_json::from_str::<LocalAppxPackage>(trimmed)
            .map(|p| vec![p])
            .unwrap_or_default()
    } else {
        serde_json::from_str::<Vec<LocalAppxPackage>>(trimmed).unwrap_or_default()
    }
}

#[cfg(not(windows))]
fn read_local_appx_packages() -> Vec<LocalAppxPackage> {
    Vec::new()
}

fn is_ms_store_version(ver: &str) -> bool {
    let v = ver.to_ascii_lowercase();
    v.contains("ms store") || v.contains("microsoft store")
}

fn find_local_appx_version(title: &str, appx_packages: &[LocalAppxPackage]) -> Option<String> {
    let ttl = title.to_ascii_lowercase();
    let mut best: Option<(i32, String)> = None;

    for pkg in appx_packages {
        let name = pkg.name.as_deref().unwrap_or("").to_ascii_lowercase();
        let ver = pkg.version.as_deref().unwrap_or("").trim();
        if name.is_empty() || ver.is_empty() {
            continue;
        }

        let mut score = 0;
        if ttl.contains("myasus") {
            if name.contains("b9eced6f.asuspcassistant") || name.contains("myasus") {
                score = 100;
            }
        } else if ttl.contains("armoury crate") || ttl.contains("armourycrate") {
            if name.contains("armourycrate") || name.contains("armoury") {
                score = 100;
            }
        } else if ttl.contains("glidex") {
            if name.contains("glidex") {
                score = 100;
            }
        } else if ttl.contains("screenxpert") {
            if name.contains("screenxpert") {
                score = 100;
            }
        } else if ttl.contains("aura creator") {
            if name.contains("auracreator") {
                score = 100;
            }
        } else if ttl.contains("dolby access") {
            if name.contains("dolbyaccess") {
                score = 100;
            }
        } else if ttl.contains("dolby") {
            if name.contains("dolby") {
                score = 80;
            }
        }

        if score > 0 {
            if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
                best = Some((score, ver.to_string()));
            }
        }
    }

    best.map(|(_, v)| v)
}

fn compute_driver_status(local_ver: Option<&str>, latest_ver: &str) -> &'static str {
    match local_ver {
        Some(loc) if !loc.trim().is_empty() => match compare_versions(loc, latest_ver) {
            Some(Ordering::Less) => "update_available",
            Some(Ordering::Equal | Ordering::Greater) => "up_to_date",
            None if is_ms_store_version(latest_ver) => "up_to_date",
            None => "unknown",
        },
        _ => "unknown",
    }
}

fn find_local_driver_version(
    category: &str,
    title: &str,
    local_drivers: &[LocalPnpDriver],
) -> Option<String> {
    let cat = category.to_ascii_lowercase();
    let ttl = title.to_ascii_lowercase();

    // Keyword matcher: returns highest-scoring installed driver version
    let mut best: Option<(i32, String)> = None;

    for drv in local_drivers {
        let name = drv.device_name.as_deref().unwrap_or("").to_ascii_lowercase();
        let ver = drv.driver_version.as_deref().unwrap_or("").trim();
        let mfr = drv.manufacturer.as_deref().unwrap_or("").to_ascii_lowercase();
        let cls = drv.device_class.as_deref().unwrap_or("").to_ascii_lowercase();
        if name.is_empty() || ver.is_empty() {
            continue;
        }

        let mut score = 0;

        // ASUS System Control Interface
        if ttl.contains("system control interface") {
            if name.contains("asus system control interface") {
                score = 100;
            }
        }
        // Precision Touchpad
        else if ttl.contains("touchpad") || cat.contains("pointing") {
            if name.contains("touchpad") {
                score = 95;
            }
        }
        // NXP / NFC / Proximity (must run before generic Networking/LAN check)
        else if ttl.contains("nfc") || ttl.contains("nxp") || ttl.contains("proximity") || cat.contains("nfc") {
            if name.contains("nfc") || name.contains("nxp") || name.contains("proximity") || mfr.contains("nxp") || cls == "proximity" {
                score = 90;
                if ttl.contains("nxp") && (name.contains("nxp") || mfr.contains("nxp")) {
                    score += 10;
                }
            }
        }
        // Realtek LAN / Intel LAN
        else if (ttl.contains("lan") || ttl.contains("ethernet") || cat == "lan" || cat == "networking")
            && !ttl.contains("wi-fi")
            && !ttl.contains("wlan")
            && !ttl.contains("wireless")
            && !ttl.contains("bluetooth") && !ttl.contains("nfc") && !ttl.contains("nxp")
        {
            if cls == "net" && (name.contains("gbe") || name.contains("ethernet") || name.contains("i225") || name.contains("i226") || name.contains("lan")) {
                score = 70;
                if ttl.contains("realtek") && (name.contains("realtek") || mfr.contains("realtek")) {
                    score += 25;
                }
                if ttl.contains("intel") && (name.contains("intel") || mfr.contains("intel")) {
                    score += 25;
                }
            }
        }
        // Wi-Fi / WLAN
        else if ttl.contains("wi-fi") || ttl.contains("wlan") || ttl.contains("wireless") || cat.contains("wireless") {
            if cls == "net" && (name.contains("wi-fi") || name.contains("wireless") || name.contains("ax2") || name.contains("be200") || name.contains("mt79")) {
                score = 70;
                if ttl.contains("intel") && name.contains("intel") {
                    score += 25;
                }
                if ttl.contains("mediatek") && (name.contains("mediatek") || name.contains("mt79")) {
                    score += 25;
                }
                if ttl.contains("realtek") && name.contains("realtek") {
                    score += 25;
                }
            }
        }
        // Bluetooth
        else if ttl.contains("bluetooth") || cat.contains("bluetooth") {
            if (cls == "bluetooth" || name.contains("bluetooth")) && !name.contains("enumerator") && !name.contains("avrcp") {
                score = 65;
                if ttl.contains("intel") && (name.contains("intel") || mfr.contains("intel")) {
                    score += 25;
                }
                if ttl.contains("mediatek") && (name.contains("mediatek") || mfr.contains("mediatek")) {
                    score += 25;
                }
                if ttl.contains("realtek") && (name.contains("realtek") || mfr.contains("realtek")) {
                    score += 25;
                }
            }
        }
        // Audio
        else if cat.contains("audio") || ttl.contains("audio") {
            if cls == "media" && !name.contains("nvidia") && !name.contains("display") {
                if ttl.contains("realtek") && name.contains("realtek") {
                    score = 90;
                } else if name.contains("high definition audio") {
                    score = 60;
                }
            }
        }
        // Graphics (NVIDIA / Intel / AMD)
        else if cat.contains("graphic") || cat.contains("vga") || ttl.contains("graphic") {
            if cls == "display" {
                if ttl.contains("nvidia") && name.contains("nvidia") {
                    score = 95;
                } else if ttl.contains("intel") && name.contains("intel") {
                    score = 95;
                } else if ttl.contains("amd") && name.contains("amd") {
                    score = 95;
                }
            }
        }
        // Thunderbolt
        else if ttl.contains("thunderbolt") {
            if name.contains("thunderbolt") && name.contains("controller") {
                score = 90;
            }
        }

        if score > 0 {
            if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
                best = Some((score, ver.to_string()));
            }
        }
    }

    best.map(|(_, v)| v)
}

fn fetch_json_pair(model: &str) -> Result<(AsusApiRoot, AsusApiRoot), String> {
    let enc = percent_encode_query(model);
    let bios_path = format!("/support/api/product.asmx/GetPDBIOS?website=global&model={}", enc);
    let drv_path = format!(
        "/support/api/product.asmx/GetPDDrivers?website=global&model={}&osid=52",
        enc
    );

    let bios_body = winhttp_get_https("www.asus.com", &bios_path)?;
    let drv_body = winhttp_get_https("www.asus.com", &drv_path)?;

    let bios: AsusApiRoot = serde_json::from_str(&bios_body)
        .map_err(|e| format!("Failed to parse ASUS BIOS JSON: {}", e))?;
    let drv: AsusApiRoot = serde_json::from_str(&drv_body)
        .map_err(|e| format!("Failed to parse ASUS Drivers JSON: {}", e))?;

    Ok((bios, drv))
}

fn has_any_entries(root: &AsusApiRoot) -> bool {
    root.result
        .as_ref()
        .map(|r| r.obj.iter().any(|o| !o.files.is_empty()))
        .unwrap_or(false)
}

fn current_timestamp_string() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{}", secs)
}

/// Fetch ASUS official BIOS & Driver updates for the given model and compare with installed versions.
pub fn fetch_asus_updates(
    support_model: &str,
    device_kind: &str,
    local_bios: &str,
) -> Result<AsusUpdateReport, String> {
    let normalized = normalize_support_model(support_model, device_kind);
    if normalized.is_empty() {
        return Err("No ASUS support model detected for this system".into());
    }

    let mut queried = normalized.clone();
    let (mut bios_root, mut drv_root) = fetch_json_pair(&queried)?;

    // Fallback: if no results and model has a hyphen suffix, try base prefix
    if !has_any_entries(&bios_root) && !has_any_entries(&drv_root) {
        if let Some((base, _)) = queried.split_once('-') {
            let base = base.trim();
            if !base.is_empty() && base != queried {
                if let Ok((b2, d2)) = fetch_json_pair(base) {
                    if has_any_entries(&b2) || has_any_entries(&d2) {
                        queried = base.to_string();
                        bios_root = b2;
                        drv_root = d2;
                    }
                }
            }
        }
    }

    let local_bios_num = extract_bios_number(local_bios);
    let mut bios_items = Vec::new();
    let mut seen_bios_ver = HashSet::new();

    if let Some(res) = bios_root.result {
        for cat in res.obj {
            let cat_lower = cat.name.to_ascii_lowercase();
            // Prefer actual BIOS entries (skip unrelated firmware tools if BIOS exists)
            if !cat_lower.contains("bios") {
                continue;
            }
            if let Some(f) = cat.files.first() {
                let ver = f.version.clone().unwrap_or_default().trim().to_string();
                let url = f
                    .download_url
                    .as_ref()
                    .and_then(|u| u.global.clone().or_else(|| u.china.clone()))
                    .unwrap_or_default();
                if ver.is_empty() || url.is_empty() || !seen_bios_ver.insert(ver.clone()) {
                    continue;
                }
                let latest_num = extract_bios_number(&ver);
                let status = match (local_bios_num, latest_num) {
                    (Some(loc), Some(lat)) if loc < lat => "update_available",
                    (Some(_), Some(_)) => "up_to_date",
                    _ => "unknown",
                };
                let title = f
                    .title
                    .as_deref()
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| s.trim().to_string())
                    .unwrap_or_else(|| format!("{} {}", queried, cat.name));
                bios_items.push(DriverUpdateItem {
                    category: cat.name.clone(),
                    title,
                    description: strip_html_summary(f.description.as_deref().unwrap_or(""), 160),
                    latest_version: ver,
                    local_version: if local_bios.trim().is_empty() {
                        None
                    } else {
                        Some(local_bios.trim().to_string())
                    },
                    release_date: f.release_date.clone().unwrap_or_default(),
                    file_size: f.file_size.clone().unwrap_or_default(),
                    download_url: url,
                    is_bios: true,
                    status: status.into(),
                });
            }
        }
    }

    let local_drivers = read_local_pnp_drivers();
    let local_appx = read_local_appx_packages();
    let mut driver_items = Vec::new();
    let mut seen_titles = HashSet::new();

    if let Some(res) = drv_root.result {
        for cat in res.obj {
            // Keep up to 3 top items per category so the list stays concise and useful
            let mut count_in_cat = 0usize;
            for f in cat.files {
                if count_in_cat >= 3 {
                    break;
                }
                let title = f.title.clone().unwrap_or_default().trim().to_string();
                let ver = f.version.clone().unwrap_or_default().trim().to_string();
                let url = f
                    .download_url
                    .as_ref()
                    .and_then(|u| u.global.clone().or_else(|| u.china.clone()))
                    .unwrap_or_default();
                if title.is_empty() || url.is_empty() {
                    continue;
                }
                // Skip pure MS Store placeholder links when they have no numeric version
                if ver.to_ascii_lowercase().contains("ms store") && count_in_cat > 0 {
                    continue;
                }
                let dedupe_key = format!("{}|{}", cat.name.to_ascii_lowercase(), title.to_ascii_lowercase());
                if !seen_titles.insert(dedupe_key) {
                    continue;
                }

                let local_ver = find_local_driver_version(&cat.name, &title, &local_drivers)
                    .or_else(|| find_local_appx_version(&title, &local_appx));
                let status = compute_driver_status(local_ver.as_deref(), &ver);

                driver_items.push(DriverUpdateItem {
                    category: cat.name.clone(),
                    title,
                    description: strip_html_summary(f.description.as_deref().unwrap_or(""), 140),
                    latest_version: if ver.is_empty() { "-".into() } else { ver },
                    local_version: local_ver,
                    release_date: f.release_date.clone().unwrap_or_default(),
                    file_size: f.file_size.clone().unwrap_or_default(),
                    download_url: url,
                    is_bios: false,
                    status: status.into(),
                });
                count_in_cat += 1;
            }
        }
    }

    let updates_available = bios_items
        .iter()
        .chain(driver_items.iter())
        .filter(|i| i.status == "update_available")
        .count();

    Ok(AsusUpdateReport {
        model: support_model.to_string(),
        queried_model: queried,
        local_bios: local_bios.to_string(),
        bios_items,
        driver_items,
        updates_available,
        fetched_at: current_timestamp_string(),
    })
}


// ============================================================================
// Microsoft Update Catalog (Official WHQL .cab) Lookup, Verify & Install
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogDriverItem {
    pub device_name: String,
    /// "Wi-Fi" | "Ethernet" | "Bluetooth"
    pub device_class: String,
    pub manufacturer: String,
    pub hardware_id: String,
    pub queried_id: String,
    pub installed_version: String,
    pub installed_date: String,
    pub catalog_update_id: Option<String>,
    pub catalog_title: Option<String>,
    pub catalog_version: Option<String>,
    pub catalog_date: Option<String>,
    pub catalog_size: Option<String>,
    pub catalog_products: Option<String>,
    /// "update_available" | "up_to_date" | "not_found"
    pub status: String,
    pub is_realtek_lan: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogScanReport {
    pub items: Vec<CatalogDriverItem>,
    pub updates_available: usize,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogInstallResult {
    pub ok: bool,
    pub update_id: String,
    pub cab_url: String,
    pub signature_verified: bool,
    pub signer_subject: String,
    pub realtek_power_reapplied: bool,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize)]
struct NetBtPnpDevice {
    #[serde(rename = "DeviceClass", default)]
    device_class: String,
    #[serde(rename = "DeviceName", default)]
    device_name: String,
    #[serde(rename = "Manufacturer", default)]
    manufacturer: String,
    #[serde(rename = "DriverVersion", default)]
    driver_version: String,
    #[serde(rename = "DriverDate", default)]
    driver_date: String,
    #[serde(rename = "HardWareID", default)]
    hardware_id: String,
}

#[derive(Debug, Clone)]
struct CatalogRow {
    update_id: String,
    title: String,
    products: String,
    date_iso: String,
    version: String,
    size_human: String,
}

#[cfg(windows)]
fn winhttp_post_form_https(host: &str, path: &str, form_body: &str) -> Result<String, String> {
    use windows_sys::Win32::Networking::WinHttp::{
        WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest,
        WinHttpQueryDataAvailable, WinHttpQueryHeaders, WinHttpReadData,
        WinHttpReceiveResponse, WinHttpSendRequest, WinHttpSetTimeouts,
        WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_FLAG_SECURE,
        WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
    };

    let ua: Vec<u16> = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) SCAR-COMMAND/1.2"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let host_w: Vec<u16> = host.encode_utf16().chain(Some(0)).collect();
    let path_w: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
    let verb_w: Vec<u16> = "POST".encode_utf16().chain(Some(0)).collect();
    let hdrs_w: Vec<u16> = "Content-Type: application/x-www-form-urlencoded\r\n"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let body_bytes = form_body.as_bytes();

    unsafe {
        let h_session = WinHttpOpen(
            ua.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            std::ptr::null(),
            std::ptr::null(),
            0,
        );
        if h_session.is_null() {
            return Err("WinHttpOpen failed".into());
        }
        WinHttpSetTimeouts(h_session, 10_000, 10_000, 15_000, 25_000);

        let h_connect = WinHttpConnect(h_session, host_w.as_ptr(), 443, 0);
        if h_connect.is_null() {
            WinHttpCloseHandle(h_session);
            return Err(format!("WinHttpConnect failed for {}", host));
        }

        let h_request = WinHttpOpenRequest(
            h_connect,
            verb_w.as_ptr(),
            path_w.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            WINHTTP_FLAG_SECURE,
        );
        if h_request.is_null() {
            WinHttpCloseHandle(h_connect);
            WinHttpCloseHandle(h_session);
            return Err("WinHttpOpenRequest failed".into());
        }

        let sent = WinHttpSendRequest(
            h_request,
            hdrs_w.as_ptr(),
            (hdrs_w.len() - 1) as u32,
            body_bytes.as_ptr() as *mut _,
            body_bytes.len() as u32,
            body_bytes.len() as u32,
            0,
        );
        if sent == 0 || WinHttpReceiveResponse(h_request, std::ptr::null_mut()) == 0 {
            WinHttpCloseHandle(h_request);
            WinHttpCloseHandle(h_connect);
            WinHttpCloseHandle(h_session);
            return Err("WinHTTP POST request failed".into());
        }

        let mut status_code: u32 = 0;
        let mut status_size: u32 = std::mem::size_of::<u32>() as u32;
        WinHttpQueryHeaders(
            h_request,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            std::ptr::null(),
            &mut status_code as *mut u32 as *mut _,
            &mut status_size,
            std::ptr::null_mut(),
        );

        let mut out = Vec::new();
        loop {
            let mut avail: u32 = 0;
            if WinHttpQueryDataAvailable(h_request, &mut avail) == 0 || avail == 0 {
                break;
            }
            let mut buf = vec![0u8; avail as usize];
            let mut read: u32 = 0;
            if WinHttpReadData(h_request, buf.as_mut_ptr() as *mut _, avail, &mut read) == 0
                || read == 0
            {
                break;
            }
            out.extend_from_slice(&buf[..read as usize]);
        }

        WinHttpCloseHandle(h_request);
        WinHttpCloseHandle(h_connect);
        WinHttpCloseHandle(h_session);

        if status_code >= 400 {
            return Err(format!("HTTP {} from {}{}", status_code, host, path));
        }
        Ok(String::from_utf8_lossy(&out).into_owned())
    }
}

#[cfg(not(windows))]
fn winhttp_post_form_https(_host: &str, _path: &str, _form_body: &str) -> Result<String, String> {
    Err("WinHTTP is only available on Windows".into())
}

#[cfg(windows)]
fn winhttp_download_https_file(url: &str, dest: &std::path::Path) -> Result<u64, String> {
    use std::io::Write;
    use windows_sys::Win32::Networking::WinHttp::{
        WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest,
        WinHttpQueryDataAvailable, WinHttpQueryHeaders, WinHttpReadData,
        WinHttpReceiveResponse, WinHttpSendRequest, WinHttpSetTimeouts,
        WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_FLAG_SECURE,
        WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
    };

    let stripped = url
        .strip_prefix("https://")
        .ok_or_else(|| "Only https:// download URLs are permitted".to_string())?;
    let (host, path_part) = stripped
        .split_once('/')
        .ok_or_else(|| "Invalid download URL".to_string())?;
    let host_lower = host.to_ascii_lowercase();
    if !(host_lower.ends_with(".windowsupdate.com") || host_lower.ends_with(".microsoft.com")) {
        return Err(format!("Refusing download from non-Microsoft host: {}", host));
    }
    let path = format!("/{}", path_part);

    let ua: Vec<u16> = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) SCAR-COMMAND/1.2"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let host_w: Vec<u16> = host.encode_utf16().chain(Some(0)).collect();
    let path_w: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
    let verb_w: Vec<u16> = "GET".encode_utf16().chain(Some(0)).collect();

    unsafe {
        let h_session = WinHttpOpen(
            ua.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            std::ptr::null(),
            std::ptr::null(),
            0,
        );
        if h_session.is_null() {
            return Err("WinHttpOpen failed".into());
        }
        WinHttpSetTimeouts(h_session, 15_000, 15_000, 30_000, 60_000);

        let h_connect = WinHttpConnect(h_session, host_w.as_ptr(), 443, 0);
        if h_connect.is_null() {
            WinHttpCloseHandle(h_session);
            return Err(format!("WinHttpConnect failed for {}", host));
        }

        let h_request = WinHttpOpenRequest(
            h_connect,
            verb_w.as_ptr(),
            path_w.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            WINHTTP_FLAG_SECURE,
        );
        if h_request.is_null() {
            WinHttpCloseHandle(h_connect);
            WinHttpCloseHandle(h_session);
            return Err("WinHttpOpenRequest failed".into());
        }

        let sent = WinHttpSendRequest(
            h_request,
            std::ptr::null(),
            0,
            std::ptr::null_mut(),
            0,
            0,
            0,
        );
        if sent == 0 || WinHttpReceiveResponse(h_request, std::ptr::null_mut()) == 0 {
            WinHttpCloseHandle(h_request);
            WinHttpCloseHandle(h_connect);
            WinHttpCloseHandle(h_session);
            return Err("Failed to download .cab from Microsoft Update Catalog".into());
        }

        let mut status_code: u32 = 0;
        let mut status_size: u32 = std::mem::size_of::<u32>() as u32;
        WinHttpQueryHeaders(
            h_request,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            std::ptr::null(),
            &mut status_code as *mut u32 as *mut _,
            &mut status_size,
            std::ptr::null_mut(),
        );
        if status_code >= 400 {
            WinHttpCloseHandle(h_request);
            WinHttpCloseHandle(h_connect);
            WinHttpCloseHandle(h_session);
            return Err(format!("Catalog .cab download returned HTTP {}", status_code));
        }

        let mut file = std::fs::File::create(dest)
            .map_err(|e| format!("Failed to create temp .cab file: {}", e))?;
        let mut total: u64 = 0;
        loop {
            let mut avail: u32 = 0;
            if WinHttpQueryDataAvailable(h_request, &mut avail) == 0 || avail == 0 {
                break;
            }
            let mut buf = vec![0u8; avail as usize];
            let mut read: u32 = 0;
            if WinHttpReadData(h_request, buf.as_mut_ptr() as *mut _, avail, &mut read) == 0
                || read == 0
            {
                break;
            }
            file.write_all(&buf[..read as usize])
                .map_err(|e| format!("Failed writing .cab: {}", e))?;
            total += read as u64;
        }

        WinHttpCloseHandle(h_request);
        WinHttpCloseHandle(h_connect);
        WinHttpCloseHandle(h_session);
        Ok(total)
    }
}

#[cfg(not(windows))]
fn winhttp_download_https_file(_url: &str, _dest: &std::path::Path) -> Result<u64, String> {
    Err("WinHTTP is only available on Windows".into())
}

/// Convert Microsoft Update Catalog date "M/D/YYYY" -> "YYYY-MM-DD".
pub fn parse_catalog_date_to_iso(raw: &str) -> String {
    let parts: Vec<&str> = raw.trim().split('/').collect();
    if parts.len() == 3 {
        if let (Ok(m), Ok(d), Ok(y)) = (
            parts[0].parse::<u32>(),
            parts[1].parse::<u32>(),
            parts[2].parse::<u32>(),
        ) {
            if (1..=12).contains(&m) && (1..=31).contains(&d) && (1990..=2100).contains(&y) {
                return format!("{:04}-{:02}-{:02}", y, m, d);
            }
        }
    }
    raw.trim().to_string()
}

/// Extract dotted version from a Catalog title when the Version column is "n/a".
fn extract_version_from_title(title: &str) -> String {
    // Look for tokens with >= 2 dots and digits (e.g., "(10.74.1128.2024)" or "1125.18.312.2024")
    for raw_tok in title.split_whitespace().rev() {
        let tok = raw_tok.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '.');
        let dot_count = tok.chars().filter(|&c| c == '.').count();
        if dot_count >= 2 && tok.chars().all(|c| c.is_ascii_digit() || c == '.') {
            return tok.to_string();
        }
    }
    String::new()
}

/// Shorten a PnP Hardware ID to its base VEN/DEV or VID/PID form for fallback search.
pub fn shorten_hardware_id(hwid: &str) -> Option<String> {
    let parts: Vec<&str> = hwid.split('&').collect();
    if parts.len() > 2 {
        Some(format!("{}&{}", parts[0], parts[1]))
    } else {
        None
    }
}

/// Parse Microsoft Update Catalog Search.aspx HTML into structured rows.
fn parse_catalog_search_html(html: &str) -> Vec<CatalogRow> {
    let mut rows = Vec::new();
    let mut cursor = 0usize;
    while let Some(rel_start) = html[cursor..].find("<tr id=\"") {
        let tr_start = cursor + rel_start;
        let id_start = tr_start + "<tr id=\"".len();
        let Some(id_end_rel) = html[id_start..].find('"') else {
            break;
        };
        let row_id = &html[id_start..id_start + id_end_rel];
        let Some(tr_end_rel) = html[tr_start..].find("</tr>") else {
            break;
        };
        let tr_html = &html[tr_start..tr_start + tr_end_rel + 5];
        cursor = tr_start + tr_end_rel + 5;

        // Update rows have id="<36-char-uuid>_R<idx>"
        let Some((uid, suffix)) = row_id.split_once('_') else {
            continue;
        };
        if uid.len() != 36 || !suffix.starts_with('R') {
            continue;
        }

        // Extract <td>...</td> cell texts
        let mut tds = Vec::new();
        let mut td_cur = 0usize;
        while let Some(td_open_rel) = tr_html[td_cur..].find("<td") {
            let td_open = td_cur + td_open_rel;
            let Some(gt_rel) = tr_html[td_open..].find('>') else {
                break;
            };
            let content_start = td_open + gt_rel + 1;
            let Some(td_close_rel) = tr_html[content_start..].find("</td>") else {
                break;
            };
            let raw_cell = &tr_html[content_start..content_start + td_close_rel];
            tds.push(strip_html_summary(raw_cell, 260));
            td_cur = content_start + td_close_rel + 5;
        }
        if tds.len() < 7 {
            continue;
        }

        let title = tds[1].clone();
        let products = tds[2].clone();
        let date_iso = parse_catalog_date_to_iso(&tds[4]);
        let ver_cell = tds[5].trim();
        let version = if ver_cell.is_empty() || ver_cell.eq_ignore_ascii_case("n/a") {
            extract_version_from_title(&title)
        } else {
            ver_cell.to_string()
        };
        let size_tokens: Vec<&str> = tds[6].split_whitespace().collect();
        let size_human = if size_tokens.len() >= 2 {
            format!("{} {}", size_tokens[0], size_tokens[1])
        } else {
            tds[6].clone()
        };

        rows.push(CatalogRow {
            update_id: uid.to_string(),
            title,
            products,
            date_iso,
            version,
            size_human,
        });
    }
    rows
}

fn product_priority_score(products: &str) -> i32 {
    let p = products.to_ascii_lowercase();
    if p.contains("arm64") || p.contains("server") {
        return -10;
    }
    if p.contains("windows 11") {
        if p.contains("25h2") || p.contains("24h2") {
            return 30;
        }
        return 20;
    }
    if p.contains("windows - client") || p.contains("windows 10") {
        return 10;
    }
    0
}

fn pick_best_catalog_row(rows: &[CatalogRow]) -> Option<CatalogRow> {
    let mut filtered: Vec<&CatalogRow> = rows
        .iter()
        .filter(|r| product_priority_score(&r.products) >= 0)
        .collect();
    if filtered.is_empty() {
        filtered = rows.iter().collect();
    }
    filtered.sort_by(|a, b| {
        b.date_iso
            .cmp(&a.date_iso)
            .then_with(|| {
                compare_versions(&a.version, &b.version)
                    .map(|ord| ord.reverse())
                    .unwrap_or(Ordering::Equal)
            })
            .then_with(|| {
                product_priority_score(&b.products).cmp(&product_priority_score(&a.products))
            })
    });
    filtered.first().cloned().cloned()
}

fn compare_catalog_status(
    installed_ver: &str,
    installed_date: &str,
    catalog_ver: &str,
    catalog_date: &str,
) -> String {
    let a = parse_version_parts(installed_ver);
    let b = parse_version_parts(catalog_ver);
    // When both share the same major branch (e.g. 24.x vs 24.y or 1125.x vs 1125.y), compare version.
    if !a.is_empty() && !b.is_empty() && a[0] == b[0] {
        return match compare_versions(installed_ver, catalog_ver) {
            Some(Ordering::Less) => "update_available".to_string(),
            Some(Ordering::Equal | Ordering::Greater) => "up_to_date".to_string(),
            None => "up_to_date".to_string(),
        };
    }
    // Different major driver branches (e.g. Realtek NetAdapterCx 1125.* vs NDIS 10.*): compare ISO date.
    if installed_date.len() == 10 && catalog_date.len() == 10 {
        if catalog_date > installed_date {
            return "update_available".to_string();
        }
        return "up_to_date".to_string();
    }
    match compare_versions(installed_ver, catalog_ver) {
        Some(Ordering::Less) => "update_available".to_string(),
        _ => "up_to_date".to_string(),
    }
}

#[cfg(windows)]
fn detect_net_bt_pnp_devices() -> Vec<NetBtPnpDevice> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let ps = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $devs = Get-CimInstance Win32_PnPSignedDriver -ErrorAction SilentlyContinue | Where-Object {
  $_.DeviceClass -in @('Net','Bluetooth') -and $_.HardWareID -and ($_.HardWareID -match '^(PCI\\VEN_|USB\\VID_)')
} | Select-Object DeviceClass, DeviceName, Manufacturer, DriverVersion, @{Name='DriverDate';Expression={if($_.DriverDate){$_.DriverDate.ToString('yyyy-MM-dd')}else{''}}}, HardWareID
if ($devs) { @($devs) | ConvertTo-Json -Depth 3 -Compress } else { '[]' }
"#;

    let out = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            ps,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let Ok(output) = out else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        return Vec::new();
    }
    if text.starts_with('[') {
        serde_json::from_str::<Vec<NetBtPnpDevice>>(&text).unwrap_or_default()
    } else {
        serde_json::from_str::<NetBtPnpDevice>(&text)
            .map(|d| vec![d])
            .unwrap_or_default()
    }
}

#[cfg(not(windows))]
fn detect_net_bt_pnp_devices() -> Vec<NetBtPnpDevice> {
    Vec::new()
}

fn query_catalog_for_hwid(hwid: &str) -> (String, Option<CatalogRow>) {
    let path = format!("/Search.aspx?q={}", percent_encode_query(hwid));
    if let Ok(html) = winhttp_get_https("www.catalog.update.microsoft.com", &path) {
        let rows = parse_catalog_search_html(&html);
        if let Some(best) = pick_best_catalog_row(&rows) {
            return (hwid.to_string(), Some(best));
        }
    }
    if let Some(short_id) = shorten_hardware_id(hwid) {
        let path2 = format!("/Search.aspx?q={}", percent_encode_query(&short_id));
        if let Ok(html2) = winhttp_get_https("www.catalog.update.microsoft.com", &path2) {
            let rows2 = parse_catalog_search_html(&html2);
            if let Some(best2) = pick_best_catalog_row(&rows2) {
                return (short_id, Some(best2));
            }
        }
    }
    (hwid.to_string(), None)
}

/// Scan installed physical Wi-Fi, Ethernet, and Bluetooth devices against Microsoft Update Catalog.
pub fn scan_catalog_drivers() -> Result<CatalogScanReport, String> {
    let devs = detect_net_bt_pnp_devices();
    let mut seen_hwids = HashSet::new();
    let mut items = Vec::new();

    for d in devs {
        let hwid_upper = d.hardware_id.trim().to_ascii_uppercase();
        if hwid_upper.is_empty() || !seen_hwids.insert(hwid_upper.clone()) {
            continue;
        }
        let name_lower = d.device_name.to_ascii_lowercase();
        let mfg_lower = d.manufacturer.to_ascii_lowercase();
        let dev_class = if d.device_class.eq_ignore_ascii_case("bluetooth") {
            "Bluetooth".to_string()
        } else if name_lower.contains("wi-fi")
            || name_lower.contains("wifi")
            || name_lower.contains("wireless")
            || name_lower.contains("802.11")
            || name_lower.contains("ax2")
            || name_lower.contains("mt79")
        {
            "Wi-Fi".to_string()
        } else {
            "Ethernet".to_string()
        };

        let is_realtek_lan = dev_class == "Ethernet"
            && (mfg_lower.contains("realtek")
                || name_lower.contains("realtek")
                || hwid_upper.contains("VEN_10EC"));

        let (queried_id, best) = query_catalog_for_hwid(&d.hardware_id);
        let (uid, title, ver, date, size, products, status) = match best {
            Some(row) => {
                let st = compare_catalog_status(
                    &d.driver_version,
                    &d.driver_date,
                    &row.version,
                    &row.date_iso,
                );
                (
                    Some(row.update_id),
                    Some(row.title),
                    Some(row.version),
                    Some(row.date_iso),
                    Some(row.size_human),
                    Some(row.products),
                    st,
                )
            }
            None => (None, None, None, None, None, None, "not_found".to_string()),
        };

        items.push(CatalogDriverItem {
            device_name: d.device_name,
            device_class: dev_class,
            manufacturer: d.manufacturer,
            hardware_id: d.hardware_id,
            queried_id,
            installed_version: d.driver_version,
            installed_date: d.driver_date,
            catalog_update_id: uid,
            catalog_title: title,
            catalog_version: ver,
            catalog_date: date,
            catalog_size: size,
            catalog_products: products,
            status,
            is_realtek_lan,
        });
    }

    let updates_available = items
        .iter()
        .filter(|i| i.status == "update_available")
        .count();

    Ok(CatalogScanReport {
        items,
        updates_available,
        fetched_at: current_timestamp_string(),
    })
}

fn is_valid_uuid(s: &str) -> bool {
    s.len() == 36
        && s.chars()
            .enumerate()
            .all(|(i, c)| match i {
                8 | 13 | 18 | 23 => c == '-',
                _ => c.is_ascii_hexdigit(),
            })
}

/// Resolve official Microsoft Update Catalog .cab download URL for an Update ID.
pub fn resolve_catalog_cab_url(update_id: &str) -> Result<String, String> {
    if !is_valid_uuid(update_id) {
        return Err("Invalid Microsoft Update Catalog UUID".into());
    }
    let payload_json = format!(
        "[{{\"size\":0,\"languages\":\"\",\"uidInfo\":\"{id}\",\"updateID\":\"{id}\"}}]",
        id = update_id
    );
    let form_body = format!("updateIDs={}", percent_encode_query(&payload_json));
    let html = winhttp_post_form_https(
        "www.catalog.update.microsoft.com",
        "/DownloadDialog.aspx",
        &form_body,
    )?;

    // Find official .cab URL inside downloadInformation[0].files[0].url = '...';
    for quote in ['\'', '"'] {
        let mut cur = 0usize;
        while let Some(pos) = html[cur..].find("http") {
            let start = cur + pos;
            let rest = &html[start..];
            let Some(end) = rest.find(quote) else {
                break;
            };
            let candidate = &rest[..end];
            if candidate.ends_with(".cab") && candidate.contains("windowsupdate.com") {
                let https_url = if let Some(after) = candidate.strip_prefix("http://") {
                    format!("https://{}", after)
                } else {
                    candidate.to_string()
                };
                return Ok(https_url);
            }
            cur = start + 4;
        }
    }
    Err("Could not resolve official .cab download URL from Microsoft Update Catalog".into())
}

#[derive(Debug, Deserialize)]
struct SigVerifyPayload {
    valid: bool,
    #[serde(default)]
    subject: String,
    #[serde(default)]
    reason: String,
}

#[derive(Debug, Deserialize)]
struct InstallExecPayload {
    ok: bool,
    #[serde(default, rename = "pnputil_exit")]
    _pnputil_exit: i32,
    #[serde(default)]
    realtek_reapplied: bool,
    #[serde(default)]
    message: String,
}

/// Download official WHQL .cab from Microsoft Update Catalog, verify Authenticode signature,
/// extract and install via pnputil in a single UAC elevation, and re-disable Realtek LAN
/// power-saving properties when installing a Realtek Ethernet driver.
pub fn install_catalog_driver(
    update_id: &str,
    is_realtek_lan: bool,
) -> Result<CatalogInstallResult, String> {
    #[cfg(not(windows))]
    {
        let _ = (update_id, is_realtek_lan);
        return Err("Windows only".into());
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let cab_url = resolve_catalog_cab_url(update_id)?;

        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let work_dir = std::env::temp_dir().join(format!("scar_catalog_{}", stamp));
        let extract_dir = work_dir.join("extracted");
        std::fs::create_dir_all(&extract_dir)
            .map_err(|e| format!("Failed to create temp directory: {}", e))?;
        let cab_path = work_dir.join("driver.cab");

        let bytes = winhttp_download_https_file(&cab_url, &cab_path)?;
        if bytes < 1024 {
            let _ = std::fs::remove_dir_all(&work_dir);
            return Err("Downloaded .cab file is unexpectedly small or empty".into());
        }

        // Step 1: Verify Authenticode / WHQL signature (no UAC needed)
        let cab_ps = cab_path.to_string_lossy().replace('\'', "''");
        let ext_ps = extract_dir.to_string_lossy().replace('\'', "''");
        let verify_ps = format!(
            r#"
$ErrorActionPreference = 'Stop'
$cab = '{cab_ps}'
$ext = '{ext_ps}'
$sig = Get-AuthenticodeSignature -FilePath $cab
if ($sig.Status -eq 'Valid') {{
  [PSCustomObject]@{{ valid=$true; subject=[string]$sig.SignerCertificate.Subject; reason='CAB Authenticode Valid' }} | ConvertTo-Json -Compress
  exit 0
}}
& expand.exe -F:* $cab $ext | Out-Null
$cats = Get-ChildItem -Path $ext -Filter '*.cat' -Recurse -ErrorAction SilentlyContinue
if (-not $cats -or $cats.Count -eq 0) {{
  [PSCustomObject]@{{ valid=$false; subject=''; reason='CAB not signed and no .cat catalog found' }} | ConvertTo-Json -Compress
  exit 0
}}
$allOk = $true; $subj = ''
foreach ($c in $cats) {{
  $cs = Get-AuthenticodeSignature -FilePath $c.FullName
  if ($cs.Status -ne 'Valid') {{ $allOk = $false }}
  elseif (-not $subj) {{ $subj = [string]$cs.SignerCertificate.Subject }}
}}
[PSCustomObject]@{{ valid=$allOk; subject=$subj; reason=(if($allOk){{'CAT WHQL Valid'}}else{{'CAT signature invalid'}}) }} | ConvertTo-Json -Compress
"#
        );

        let v_out = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &verify_ps,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Signature verification failed to run: {}", e))?;

        let v_txt = String::from_utf8_lossy(&v_out.stdout).trim().to_string();
        let sig_info: SigVerifyPayload = serde_json::from_str(&v_txt).unwrap_or(SigVerifyPayload {
            valid: false,
            subject: String::new(),
            reason: "Failed to parse signature check output".into(),
        });

        if !sig_info.valid {
            let _ = std::fs::remove_dir_all(&work_dir);
            return Err(format!(
                "Driver signature verification failed: {}",
                sig_info.reason
            ));
        }

        // Step 2: Single UAC elevation to expand .cab + pnputil /add-driver /install + Realtek hook
        let script_path = work_dir.join("install_driver.ps1");
        let result_path = work_dir.join("result.json");
        let res_ps = result_path.to_string_lossy().replace('\'', "''");
        let rtk_hook = if is_realtek_lan {
            crate::modules::net_stabilize::realtek_post_install_ps_snippet()
        } else {
            ""
        };
        let is_rtk_ps = if is_realtek_lan { "$true" } else { "$false" };

        let install_script = format!(
            r#"
$ErrorActionPreference = 'Continue'
$cab = '{cab_ps}'
$ext = '{ext_ps}'
$infs = Get-ChildItem -Path $ext -Filter '*.inf' -Recurse -ErrorAction SilentlyContinue
if (-not $infs -or $infs.Count -eq 0) {{
  & expand.exe -F:* $cab $ext | Out-Null
  $infs = Get-ChildItem -Path $ext -Filter '*.inf' -Recurse -ErrorAction SilentlyContinue
}}
if (-not $infs -or $infs.Count -eq 0) {{
  [PSCustomObject]@{{ ok=$false; pnputil_exit=1; realtek_reapplied=$false; message='No .inf driver file found inside .cab' }} | ConvertTo-Json -Compress | Set-Content -Path '{res_ps}' -Encoding UTF8
  exit 1
}}
$pnpOut = & pnputil.exe /add-driver "$ext\*.inf" /install /subdirs 2>&1
$pnpCode = $LASTEXITCODE
$ok = ($pnpCode -eq 0 -or $pnpCode -eq 3010 -or $pnpCode -eq 259)
$rtkReapplied = $false
if ($ok -and {is_rtk_ps}) {{
  Start-Sleep -Seconds 2
{rtk_hook}
  $rtkReapplied = $true
}}
$msg = if ($pnpCode -eq 3010) {{ 'Driver installed (reboot recommended).' }} elseif ($pnpCode -eq 259) {{ 'Driver package added; device already up to date.' }} elseif ($pnpCode -eq 0) {{ 'Driver installed successfully.' }} else {{ "pnputil exited with code $pnpCode" }}
[PSCustomObject]@{{ ok=$ok; pnputil_exit=$pnpCode; realtek_reapplied=$rtkReapplied; message=$msg }} | ConvertTo-Json -Compress | Set-Content -Path '{res_ps}' -Encoding UTF8
exit $(if ($ok) {{ 0 }} else {{ 1 }})
"#
        );

        std::fs::write(&script_path, &install_script)
            .map_err(|e| format!("Failed to write install script: {}", e))?;

        let exec_res = crate::modules::net_stabilize::run_ps_script_elevated(&script_path);
        let res_json = std::fs::read_to_string(&result_path).unwrap_or_default();
        let _ = std::fs::remove_dir_all(&work_dir);

        let _exit_code = exec_res?;
        let parsed: InstallExecPayload = serde_json::from_str(res_json.trim()).unwrap_or(
            InstallExecPayload {
                ok: false,
                _pnputil_exit: -1,
                realtek_reapplied: false,
                message: "Driver install did not produce a status report.".into(),
            },
        );

        if !parsed.ok {
            return Err(parsed.message);
        }

        Ok(CatalogInstallResult {
            ok: true,
            update_id: update_id.to_string(),
            cab_url,
            signature_verified: true,
            signer_subject: sig_info.subject,
            realtek_power_reapplied: parsed.realtek_reapplied,
            message: parsed.message,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bios_number_extraction_works() {
        assert_eq!(extract_bios_number("G733CX.318"), Some(318));
        assert_eq!(extract_bios_number("G713RS.327"), Some(327));
        assert_eq!(extract_bios_number("308"), Some(308));
        assert_eq!(extract_bios_number("4016"), Some(4016));
        assert_eq!(extract_bios_number(""), None);
    }

    #[test]
    fn version_comparison_handles_prefixes_and_padding() {
        assert_eq!(compare_versions("3.1.24.0", "3.1.28.0"), Some(Ordering::Less));
        assert_eq!(compare_versions("3.1.73.0", "3.1.28.0"), Some(Ordering::Greater));
        assert_eq!(
            compare_versions("1125.8.515.2022", "V1125.008.0515.2022"),
            Some(Ordering::Equal)
        );
        assert_eq!(compare_versions("308", "310"), Some(Ordering::Less));
        assert_eq!(compare_versions("1.2", "1.2.0.0"), Some(Ordering::Equal));
        assert_eq!(compare_versions("1.2", "latest version at the MS store"), None);
    }

    #[test]
    fn html_stripping_produces_clean_summary() {
        let s = strip_html_summary("Description :<br/>Realtek LAN Driver<br/><b>Windows 11</b>", 100);
        assert_eq!(s, "Realtek LAN Driver Windows 11");
    }

    #[test]
    fn nxp_nfc_does_not_match_realtek_lan() {
        let local = vec![LocalPnpDriver {
            device_name: Some("Realtek PCIe 2.5GbE Family Controller".into()),
            driver_version: Some("1125.8.515.2022".into()),
            manufacturer: Some("Realtek".into()),
            device_class: Some("Net".into()),
        }];
        assert_eq!(find_local_driver_version("Networking", "NXP NFC Driver", &local), None);
        let local_with_nfc = vec![local[0].clone(), LocalPnpDriver {
            device_name: Some("NXP NearFieldProximity Provider".into()),
            driver_version: Some("12.0.5.0".into()),
            manufacturer: Some("NXP".into()),
            device_class: Some("Proximity".into()),
        }];
        assert_eq!(find_local_driver_version("Networking", "NXP NFC Driver", &local_with_nfc), Some("12.0.5.0".into()));
    }

    #[test]
    fn live_asus_api_fetches_g733cx_g713rs_and_desktop_board() {
        let rep = fetch_asus_updates("G733CX", "laptop", "G733CX.318").expect("G733CX fetch failed");
        println!(
            "G733CX -> bios={} drivers={} updates={}",
            rep.bios_items.len(),
            rep.driver_items.len(),
            rep.updates_available
        );
        assert!(!rep.bios_items.is_empty(), "G733CX should return BIOS");
        assert!(!rep.driver_items.is_empty(), "G733CX should return drivers");

        let rep2 = fetch_asus_updates("G713RS", "laptop", "G713RS.327").expect("G713RS fetch failed");
        println!(
            "G713RS -> bios={} drivers={} updates={}",
            rep2.bios_items.len(),
            rep2.driver_items.len(),
            rep2.updates_available
        );
        assert!(!rep2.bios_items.is_empty(), "G713RS should return BIOS");
        assert!(!rep2.driver_items.is_empty(), "G713RS should return drivers");

        let rep3 = fetch_asus_updates("ROG STRIX B650E-F GAMING WIFI", "desktop", "3208")
            .expect("B650E-F fetch failed");
        println!(
            "B650E-F -> bios={} latest={:?} drivers={}",
            rep3.bios_items.len(),
            rep3.bios_items.first().map(|b| &b.latest_version),
            rep3.driver_items.len()
        );
        assert!(!rep3.bios_items.is_empty(), "Desktop motherboard should return BIOS");
        assert!(!rep3.driver_items.is_empty(), "Desktop motherboard should return drivers");
    }

    #[test]
    fn catalog_helpers_parse_dates_and_short_hwid() {
        assert_eq!(parse_catalog_date_to_iso("11/27/2024"), "2024-11-27");
        assert_eq!(parse_catalog_date_to_iso("4/12/2026"), "2026-04-12");
        assert_eq!(
            shorten_hardware_id("PCI\\VEN_8086&DEV_7AF0&SUBSYS_00948086&REV_11"),
            Some("PCI\\VEN_8086&DEV_7AF0".to_string())
        );
        assert_eq!(shorten_hardware_id("USB\\VID_8087&PID_0033"), None);
    }

    #[test]
    fn live_catalog_scan_and_url_resolve_read_only() {
        let rep = scan_catalog_drivers().expect("Catalog scan failed");
        println!("CATALOG SCAN: {} devices, {} updates", rep.items.len(), rep.updates_available);
        for it in &rep.items {
            println!(
                "  [{}] {} ({}) installed={} ({}) -> catalog={:?} ({:?}) status={} realtek_lan={}",
                it.device_class,
                it.device_name,
                it.hardware_id,
                it.installed_version,
                it.installed_date,
                it.catalog_version,
                it.catalog_date,
                it.status,
                it.is_realtek_lan
            );
        }
        assert!(!rep.items.is_empty(), "Expected at least one physical Net/BT device");
        if let Some(uid) = rep.items.iter().find_map(|i| i.catalog_update_id.as_deref()) {
            let url = resolve_catalog_cab_url(uid).expect("CAB URL resolve failed");
            println!("RESOLVED CAB URL: {}", url);
            assert!(url.starts_with("https://") && url.ends_with(".cab"));
        }
    }


    #[test]
    fn appx_matching_and_ms_store_status() {
        let pkgs = vec![
            LocalAppxPackage {
                name: Some("B9ECED6F.ASUSPCAssistant".into()),
                version: Some("4.0.82.0".into()),
            },
            LocalAppxPackage {
                name: Some("DolbyLaboratories.DolbyAccess".into()),
                version: Some("3.27.14810.0".into()),
            },
        ];
        assert_eq!(find_local_appx_version("MyASUS", &pkgs), Some("4.0.82.0".into()));
        assert_eq!(find_local_appx_version("Dolby Access", &pkgs), Some("3.27.14810.0".into()));
        assert_eq!(
            compute_driver_status(Some("4.0.82.0"), "latest version at the MS store"),
            "up_to_date"
        );
        assert_eq!(
            compute_driver_status(None, "latest version at the MS store"),
            "unknown"
        );
        assert_eq!(
            compute_driver_status(Some("1.0.0.0"), "2.0.0.0"),
            "update_available"
        );
    }

    #[test]
    #[ignore]
    fn live_myasus_appx_detection() {
        let pkgs = read_local_appx_packages();
        println!("APPX FOUND: {}", pkgs.len());
        let myasus = find_local_appx_version("MyASUS", &pkgs);
        println!("MyASUS detected version: {:?}", myasus);
        assert!(myasus.is_some(), "Expected MyASUS (B9ECED6F.ASUSPCAssistant) on this laptop");
        let rep = fetch_asus_updates("G733CX", "laptop", "G733CX.318").expect("G733CX fetch failed");
        for it in rep.driver_items.iter().filter(|d| d.title.to_ascii_lowercase().contains("myasus")) {
            println!("MyASUS entry -> title={} latest={} local={:?} status={}", it.title, it.latest_version, it.local_version, it.status);
            assert!(it.local_version.is_some(), "MyASUS local_version should be populated");
            assert_eq!(it.status, "up_to_date", "MyASUS status should be up_to_date");
        }
    }
}
