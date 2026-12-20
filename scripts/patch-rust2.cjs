const fs = require("fs");
const dir = "C:/Projects/scar-command/src-tauri/src";
let cfg = fs.readFileSync(dir + "/config.rs", "utf8");
cfg = cfg.replace(/let subkey: Vec<u16> = .*?;/, 'let subkey: Vec<u16> = r"Software\\Microsoft\\Windows\\CurrentVersion\\Run".encode_utf16().chain(Some(0)).collect();');
fs.writeFileSync(dir + "/config.rs", cfg);
let acpi = fs.readFileSync(dir + "/acpi.rs", "utf8");
acpi = acpi.replace(/let path: Vec<u16> = .*?;/, 'let path: Vec<u16> = r"\\\\.\\ATKACPI".encode_utf16().chain(Some(0)).collect();');
fs.writeFileSync(dir + "/acpi.rs", acpi);
console.log("Fixed raw strings cleanly");