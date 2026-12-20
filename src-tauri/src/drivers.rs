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

                let local_ver = find_local_driver_version(&cat.name, &title, &local_drivers);
                let status = match (&local_ver, compare_versions(local_ver.as_deref().unwrap_or(""), &ver)) {
                    (Some(_), Some(Ordering::Less)) => "update_available",
                    (Some(_), Some(Ordering::Equal | Ordering::Greater)) => "up_to_date",
                    _ => "unknown",
                };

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
}
