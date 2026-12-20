use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultStatus {
    pub path: String,
    pub exists: bool,
    pub mounted: bool,
    pub drive_letter: String,
    pub size_mb: u64,
}

pub fn vault_path() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    base.join("ScarCommand").join("ShadowVault.vhdx")
}

fn run_ps(script: &str) -> Result<String, String> {
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script]);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let out = cmd.output().map_err(|e| e.to_string())?;
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if out.status.success() {
        Ok(stdout)
    } else {
        Err(if stderr.is_empty() { stdout } else { stderr })
    }
}

fn run_diskpart_elevated(script_name: &str, content: &str) -> Result<(), String> {
    let dp_path = std::env::temp_dir().join(script_name);
    std::fs::write(&dp_path, content).map_err(|e| e.to_string())?;
    let dp_str = dp_path.to_string_lossy().replace('\'', "''");
    let ps = format!(
        "Start-Process -FilePath 'diskpart.exe' -ArgumentList '/s \"{}\"' -Verb RunAs -WindowStyle Hidden -Wait",
        dp_str
    );
    run_ps(&ps).map(|_| ())
}

pub fn get_vault_status(drive_letter: &str) -> VaultStatus {
    let p = vault_path();
    let exists = p.exists();
    let size_mb = if exists {
        std::fs::metadata(&p).map(|m| m.len() / (1024 * 1024)).unwrap_or(0)
    } else {
        0
    };
    let letter = drive_letter.trim().trim_end_matches(':').to_uppercase();
    let mounted = PathBuf::from(format!("{}:\\", letter)).exists();
    VaultStatus {
        path: p.to_string_lossy().to_string(),
        exists,
        mounted,
        drive_letter: letter,
        size_mb,
    }
}

pub fn create_and_format_vault(size_mb: u32, drive_letter: &str) -> Result<String, String> {
    let p = vault_path();
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let letter = drive_letter.trim().trim_end_matches(':').to_uppercase();
    let p_str = p.to_string_lossy();
    let dp_content = format!(
        "create vdisk file=\"{0}\" maximum={1} type=expandable\r\nselect vdisk file=\"{0}\"\r\nattach vdisk\r\ncreate partition primary\r\nformat fs=ntfs quick label=SHADOW_VAULT\r\nassign letter={2}\r\nexit\r\n",
        p_str, size_mb.max(256), letter
    );
    run_diskpart_elevated("scar_create_vault.txt", &dp_content)?;
    Ok(format!("Shadow Vault created & mounted at {}:", letter))
}

pub fn mount_vault(drive_letter: &str, open_explorer: bool) -> Result<String, String> {
    let p = vault_path();
    if !p.exists() {
        return Err("ShadowVault.vhdx does not exist yet. Create it first in Keystone II tab.".into());
    }
    let letter = drive_letter.trim().trim_end_matches(':').to_uppercase();
    let dp_content = format!(
        "select vdisk file=\"{0}\"\r\nattach vdisk\r\nselect partition 1\r\nassign letter={1}\r\nexit\r\n",
        p.to_string_lossy(), letter
    );
    run_diskpart_elevated("scar_mount_vault.txt", &dp_content)?;
    if open_explorer {
        let mut ex = Command::new("explorer.exe");
        ex.arg(format!("{}:\\", letter));
        let _ = ex.spawn();
    }
    Ok(format!("Shadow Vault mounted at {}:", letter))
}

pub fn unmount_vault() -> Result<String, String> {
    let p = vault_path();
    if !p.exists() {
        return Ok("No Shadow Vault to unmount".into());
    }
    let dp_content = format!(
        "select vdisk file=\"{0}\"\r\ndetach vdisk\r\nexit\r\n",
        p.to_string_lossy()
    );
    run_diskpart_elevated("scar_unmount_vault.txt", &dp_content)?;
    Ok("Shadow Vault unmounted & hidden".into())
}

#[cfg(windows)]
pub fn lock_workstation() {
    unsafe {
        windows_sys::Win32::System::Shutdown::LockWorkStation();
    }
}

#[cfg(not(windows))]
pub fn lock_workstation() {}

#[cfg(windows)]
pub fn minimize_all_windows() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, PostMessageW, WM_COMMAND};
    let cls: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
    unsafe {
        let hwnd = FindWindowW(cls.as_ptr(), std::ptr::null());
        if !hwnd.is_null() {
            PostMessageW(hwnd, WM_COMMAND, 419, 0);
        }
    }
}

#[cfg(not(windows))]
pub fn minimize_all_windows() {}

pub fn launch_custom_app(path: &str) {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return;
    }
    let _ = Command::new("cmd")
        .args(["/C", "start", "", trimmed])
        .spawn();
}