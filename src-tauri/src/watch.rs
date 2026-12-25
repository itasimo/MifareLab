//! Follows a folder chosen by the user and hands over the dumps that appear in it.
//!
//! The path stays on this side: the page only gets its text to show, and can never choose one by itself.

use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

/// Dumps are a few KB; anything larger in the folder is something else.
const MAX_DUMP_SIZE: u64 = 1024 * 1024;
const MAX_FILES_PER_POLL: usize = 50;

/// Time of the last change and size: when both stay the same, the program that writes the file is done.
type Mark = (u64, u64);

#[derive(Default)]
pub struct Watch {
    folder: Option<PathBuf>,
    /// Files older than this were there before.
    since: u64,
    pending: HashMap<PathBuf, Mark>,
    done: HashMap<PathBuf, Mark>,
}

pub type WatchState = Mutex<Watch>;

#[derive(Serialize)]
pub struct FoundFile {
    name: String,
    bytes: Vec<u8>,
    /// Milliseconds since 1970.
    time: u64,
}

fn millis(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .map_or(0, |passed| passed.as_millis() as u64)
}

fn mark(path: &Path) -> Option<Mark> {
    let info = fs::metadata(path).ok()?;
    if !info.is_file() || info.len() == 0 || info.len() > MAX_DUMP_SIZE {
        return None;
    }
    // A copied file keeps its old date of change, but is created now.
    let changed = info.modified().map_or(0, millis);
    let created = info.created().map_or(0, millis);
    Some((changed.max(created), info.len()))
}

impl Watch {
    fn start(folder: PathBuf, since: u64) -> Self {
        Watch {
            folder: Some(folder),
            since,
            ..Watch::default()
        }
    }

    /// Files that appeared or changed, once they have stopped growing.
    fn poll(&mut self, extensions: &[String]) -> Result<Vec<FoundFile>, String> {
        let Some(folder) = &self.folder else {
            return Ok(Vec::new());
        };
        let mut found = Vec::new();
        for entry in fs::read_dir(folder).map_err(|e| e.to_string())?.flatten() {
            let path = entry.path();
            let known = path
                .extension()
                .map(|end| end.to_string_lossy().to_lowercase())
                .is_some_and(|end| extensions.contains(&end));
            if !known || found.len() == MAX_FILES_PER_POLL {
                continue;
            }
            let Some(now) = mark(&path) else { continue };
            if now.0 <= self.since || self.done.get(&path) == Some(&now) {
                continue;
            }
            if self.pending.insert(path.clone(), now) != Some(now) {
                continue;
            }
            // Still open in the program that writes it: try again at the next poll.
            let Ok(bytes) = fs::read(&path) else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            found.push(FoundFile {
                name,
                bytes,
                time: now.0,
            });
            self.pending.remove(&path);
            self.done.insert(path, now);
        }
        found.sort_by_key(|file| file.time);
        Ok(found)
    }
}

/// The folder is remembered as two lines: the time up to which files were read, and the path.
fn memory(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("watch.txt"))
}

fn parse_memory(text: &str) -> Option<(PathBuf, u64)> {
    let (since, folder) = text.split_once('\n')?;
    let folder = folder.trim_end();
    if folder.is_empty() {
        return None;
    }
    Some((PathBuf::from(folder), since.trim().parse().ok()?))
}

fn remember(app: &AppHandle, folder: &Path, since: u64) -> Result<(), String> {
    let (Some(file), Some(folder)) = (memory(app), folder.to_str()) else {
        return Ok(());
    };
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(file, format!("{since}\n{folder}\n")).map_err(|e| e.to_string())
}

pub fn restore(app: &AppHandle) -> Watch {
    memory(app)
        .and_then(|file| fs::read_to_string(file).ok())
        .and_then(|text| parse_memory(&text))
        .map_or_else(Watch::default, |(folder, since)| Watch::start(folder, since))
}

fn text(folder: &Option<PathBuf>) -> Option<String> {
    folder.as_ref().map(|path| path.display().to_string())
}

/// Lets the user choose the folder. Returns the one in use, also when they cancel.
#[tauri::command]
pub async fn watch_pick(
    app: AppHandle,
    state: State<'_, WatchState>,
) -> Result<Option<String>, String> {
    let picked = app.dialog().file().blocking_pick_folder();
    if let Some(folder) = picked.map(FilePath::into_path) {
        let folder = folder.map_err(|e| e.to_string())?;
        let now = millis(SystemTime::now());
        remember(&app, &folder, now)?;
        *state.lock().unwrap() = Watch::start(folder, now);
    }
    let watch = state.lock().unwrap();
    Ok(text(&watch.folder))
}

#[tauri::command]
pub fn watch_status(state: State<WatchState>) -> Option<String> {
    text(&state.lock().unwrap().folder)
}

#[tauri::command]
pub fn watch_stop(app: AppHandle, state: State<WatchState>) -> Result<(), String> {
    *state.lock().unwrap() = Watch::default();
    match memory(&app) {
        Some(file) if file.exists() => fs::remove_file(file).map_err(|e| e.to_string()),
        _ => Ok(()),
    }
}

#[tauri::command]
pub fn watch_poll(
    app: AppHandle,
    state: State<WatchState>,
    extensions: Vec<String>,
) -> Result<Vec<FoundFile>, String> {
    let mut watch = state.lock().unwrap();
    let found = watch.poll(&extensions)?;
    if let (Some(last), Some(folder)) = (found.last(), &watch.folder) {
        remember(&app, folder, last.time)?;
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(files: &[FoundFile]) -> Vec<&str> {
        files.iter().map(|file| file.name.as_str()).collect()
    }

    #[test]
    fn reports_new_dumps_once_when_they_are_complete() {
        let dir = std::env::temp_dir().join(format!("mifarelab-watch-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("old.bin"), [1]).unwrap();
        let since = mark(&dir.join("old.bin")).unwrap().0;
        let extensions = ["bin".to_string(), "eml".to_string()];
        let mut watch = Watch::start(dir.clone(), since);
        assert!(watch.poll(&extensions).unwrap().is_empty());

        std::thread::sleep(std::time::Duration::from_millis(30));
        fs::write(dir.join("new.BIN"), [1, 2]).unwrap();
        fs::write(dir.join("notes.doc"), [1]).unwrap();
        fs::write(dir.join("huge.bin"), vec![0; MAX_DUMP_SIZE as usize + 1]).unwrap();
        assert!(watch.poll(&extensions).unwrap().is_empty());
        let found = watch.poll(&extensions).unwrap();
        assert_eq!(names(&found), ["new.BIN"]);
        assert_eq!(found[0].bytes, [1, 2]);
        assert!(watch.poll(&extensions).unwrap().is_empty());

        // The same file written again is a new dump.
        std::thread::sleep(std::time::Duration::from_millis(30));
        fs::write(dir.join("new.BIN"), [3, 4, 5]).unwrap();
        watch.poll(&extensions).unwrap();
        assert_eq!(names(&watch.poll(&extensions).unwrap()), ["new.BIN"]);

        fs::remove_dir_all(&dir).unwrap();
        assert!(watch.poll(&extensions).is_err());
        assert!(Watch::default().poll(&extensions).unwrap().is_empty());
    }

    #[test]
    fn reads_its_memory() {
        let folder = PathBuf::from("C:\\My dumps");
        assert_eq!(parse_memory("12\nC:\\My dumps\n"), Some((folder, 12)));
        assert_eq!(parse_memory("12\n\n"), None);
        assert_eq!(parse_memory("x\nC:\\a"), None);
        assert_eq!(parse_memory(""), None);
    }
}
