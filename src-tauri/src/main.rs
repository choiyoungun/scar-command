#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if let Some(pos) = args.iter().position(|a| a == "--probe") {
        let sys = sysinfo::System::new_all();
        let hw = scar_command_lib::hardware::detect(&sys);
        let power = scar_command_lib::modules::power_options::get_power_options();
        let razer = scar_command_lib::modules::razer_mouse::get_razer_mouse_status();
        let keyboards = scar_command_lib::modules::keyboard_ctl::detect_keyboards();
        let payload = serde_json::json!({
            "version": env!("CARGO_PKG_VERSION"),
            "hardware": hw,
            "power_options": power,
            "razer_mouse": razer,
            "keyboards": keyboards,
        });
        let text = serde_json::to_string_pretty(&payload).unwrap_or_default();
        if let Some(out_path) = args.get(pos + 1) {
            let _ = std::fs::write(out_path, &text);
        } else {
            println!("{}", text);
        }
        return;
    }
    scar_command_lib::run();
}
