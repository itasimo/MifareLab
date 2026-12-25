const COMMANDS: &[&str] = &["status", "scan", "cancel", "open_settings", "save_file", "take_files", "set_colors"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
