//! Reads cards with a USB reader. It never writes to a card, and tries only the keys it is given.

mod card;
mod pn532;

use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};

use serde::Serialize;
use serialport::SerialPortType;
use tauri::{ipc::Channel, State};

use card::{CardReader, Key, Reading};
use pn532::Pn532;

/// Makers of the USB-to-serial chips found on PN532 boards and cables: WCH, Silicon Labs, FTDI and Prolific. Other
/// serial devices are left alone, since bytes they do not expect could disturb them.
const ADAPTERS: [u16; 4] = [0x1a86, 0x10c4, 0x0403, 0x067b];

/// A problem the app knows how to explain; `code` is the name of its text.
#[derive(Debug, Clone, Serialize)]
pub struct ReadError {
    pub code: &'static str,
    pub message: String,
}

impl ReadError {
    pub fn new(code: &'static str) -> Self {
        Self::with(code, code.to_owned())
    }
    pub fn with(code: &'static str, message: String) -> Self {
        Self { code, message }
    }
}

#[derive(Default)]
pub struct Shared {
    /// Changes when a scan starts or is cancelled: the one before notices and ends.
    turn: AtomicU64,
    /// Held by the scan that uses the port.
    port: Mutex<()>,
}
pub type ReaderState = Arc<Shared>;

#[derive(Serialize)]
pub struct Status {
    available: bool,
    enabled: bool,
    classic: bool,
}

#[derive(Clone, Serialize)]
pub struct Progress {
    done: u32,
    total: u32,
}

fn adapters() -> Vec<String> {
    let ports = serialport::available_ports().unwrap_or_default();
    ports
        .into_iter()
        .filter(|port| matches!(&port.port_type, SerialPortType::UsbPort(usb) if ADAPTERS.contains(&usb.vid)))
        // On macOS each port has two names, and opening the `tty` one waits for a modem.
        .filter(|port| !port.port_name.starts_with("/dev/tty."))
        .map(|port| port.port_name)
        .collect()
}

fn connect() -> Result<Pn532, ReadError> {
    let mut problem = ReadError::new("noNfc");
    for name in adapters() {
        match Pn532::open(&name) {
            Ok(Some(reader)) => return Ok(reader),
            Ok(None) => problem = ReadError::new("readerSilent"),
            Err(error) => problem = error,
        }
    }
    Err(problem)
}

/// Waits for a card and reads it. `skip` is the UID of one to leave alone until it is taken away.
fn scan(keys: &[Key], skip: Option<String>, is_cancelled: &dyn Fn() -> bool, on_progress: &dyn Fn(u32, u32)) -> Result<Reading, ReadError> {
    let mut link = connect()?;
    let mut reader = CardReader::new(&mut link, is_cancelled, on_progress)?.skipping(skip);
    loop {
        if let Some(reading) = reader.poll(keys)? {
            return Ok(reading);
        }
        thread::sleep(Duration::from_millis(100));
    }
}

fn parse_key(text: &str) -> Option<Key> {
    let mut key = [0; 6];
    if text.len() != 12 || !text.is_ascii() {
        return None;
    }
    for (at, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[at * 2..at * 2 + 2], 16).ok()?;
    }
    Some(key)
}

/// Whether something that can be a reader is connected.
#[tauri::command]
pub async fn reader_status() -> Status {
    Status { available: !adapters().is_empty(), enabled: true, classic: true }
}

#[tauri::command]
pub async fn reader_scan(state: State<'_, ReaderState>, keys: Vec<String>, skip: Option<String>, on_progress: Channel<Progress>) -> Result<Reading, ReadError> {
    let shared = state.inner().clone();
    let turn = shared.turn.fetch_add(1, Ordering::SeqCst) + 1;
    let keys: Vec<Key> = keys.iter().filter_map(|key| parse_key(key)).collect();
    let work = move || {
        let _port = shared.port.lock().unwrap_or_else(|broken| broken.into_inner());
        let is_cancelled = || shared.turn.load(Ordering::SeqCst) != turn;
        scan(&keys, skip, &is_cancelled, &|done, total| {
            let _ = on_progress.send(Progress { done, total });
        })
    };
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| ReadError::with("unexpected", error.to_string()))?
}

#[tauri::command]
pub fn reader_cancel(state: State<'_, ReaderState>) {
    state.turn.fetch_add(1, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_keys_as_text() {
        assert_eq!(parse_key("A0A1a2A3A4A5"), Some([0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5]));
        assert_eq!(parse_key("A0A1"), None);
        assert_eq!(parse_key("GGGGGGGGGGGG"), None);
        assert_eq!(parse_key("èèèèèè"), None);
    }

    /// Needs a reader with a card on it: `cargo test -p mifarelab -- --ignored --nocapture`. Prints the reading.
    #[test]
    #[ignore]
    fn reads_a_real_card() {
        let start = std::time::Instant::now();
        let is_late = || start.elapsed().as_secs() > 20;
        let keys = [[0xff; 6], [0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5], [0xd3, 0xf7, 0xd3, 0xf7, 0xd3, 0xf7]];
        let reading = scan(&keys, None, &is_late, &|_, _| {}).unwrap();
        println!("{}", serde_json::to_string(&reading).unwrap());
        eprintln!("{} ms", start.elapsed().as_millis());
    }
}
