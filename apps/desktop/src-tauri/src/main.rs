// Do not open a console window next to the app on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod reader;
mod watch;

use std::{fs, path::Path};

use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};

/// Dumps are a few KB, but a project can hold hundreds of them.
const MAX_FILE_SIZE: u64 = 16 * 1024 * 1024;

#[derive(Serialize)]
struct PickedFile {
    name: String,
    bytes: Vec<u8>,
}

fn read_dump(path: &Path) -> Result<PickedFile, String> {
    let size = fs::metadata(path).map_err(|e| e.to_string())?.len();
    if size > MAX_FILE_SIZE {
        return Err(format!("{}: file too large", path.display()));
    }
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(PickedFile { name, bytes })
}

/// Lets the user pick dump files and returns their contents.
///
/// The page never handles paths, so it can only read files the user chose.
#[tauri::command]
async fn open_dumps(app: AppHandle, extensions: Vec<String>) -> Result<Vec<PickedFile>, String> {
    let extensions: Vec<&str> = extensions.iter().map(String::as_str).collect();
    let picked = app
        .dialog()
        .file()
        .add_filter("NFC dumps", &extensions)
        .add_filter("*", &["*"])
        .blocking_pick_files()
        .unwrap_or_default();

    picked
        .into_iter()
        .map(|file| {
            let path = file.into_path().map_err(|e| e.to_string())?;
            read_dump(&path)
        })
        .collect()
}

/// Asks where to save a file and writes it. Returns `false` if the user cancels.
#[tauri::command]
async fn save_file(app: AppHandle, name: String, bytes: Vec<u8>) -> Result<bool, String> {
    let target = app.dialog().file().set_file_name(name).blocking_save_file();
    match target.map(FilePath::into_path) {
        None => Ok(false),
        Some(path) => {
            let path = path.map_err(|e| e.to_string())?;
            fs::write(path, bytes).map_err(|e| e.to_string())?;
            Ok(true)
        }
    }
}

#[tauri::command]
fn set_devtools(window: WebviewWindow, open: bool) {
    if open {
        window.open_devtools();
    } else {
        window.close_devtools();
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let state = watch::WatchState::new(watch::restore(app.handle()));
            app.manage(state);
            app.manage(reader::ReaderState::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_dumps,
            save_file,
            set_devtools,
            watch::watch_pick,
            watch::watch_status,
            watch::watch_stop,
            watch::watch_poll,
            reader::reader_status,
            reader::reader_scan,
            reader::reader_cancel
        ])
        .run(tauri::generate_context!())
        .expect("failed to start MifareLab");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_small_files_and_rejects_large_ones() {
        let dir = std::env::temp_dir().join(format!("mifarelab-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let small = dir.join("card.mfd");
        let large = dir.join("large.bin");
        fs::write(&small, [1, 2, 3]).unwrap();
        fs::write(&large, vec![0; MAX_FILE_SIZE as usize + 1]).unwrap();

        let file = read_dump(&small).unwrap();
        assert_eq!(file.name, "card.mfd");
        assert_eq!(file.bytes, [1, 2, 3]);
        assert!(read_dump(&large).is_err());

        fs::remove_dir_all(&dir).unwrap();
    }
}
