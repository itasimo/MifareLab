/// Everything this app does by itself is in the plugin: NFC, saving files, files sent by other apps.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_card_reader::init())
        .run(tauri::generate_context!())
        .expect("failed to start MifareLab");
}
