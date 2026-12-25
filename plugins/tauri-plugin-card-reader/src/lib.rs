//! Reads cards with the NFC of an Android phone. The work is done in Kotlin, under `android`: this side only
//! registers it. Kotlin returns what the card answered, byte by byte; `packages/core/src/reading.js` makes a dump of it.

use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("card-reader")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.itasimo.cardreader", "CardReaderPlugin")?;
            Ok(())
        })
        .build()
}
