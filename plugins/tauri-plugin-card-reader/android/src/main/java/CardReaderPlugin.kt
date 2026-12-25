package com.itasimo.cardreader

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.ByteArrayOutputStream

/** Dumps are a few KB, but a project can hold hundreds of them. */
private const val MAX_FILE_SIZE = 16 * 1024 * 1024
private const val PACKAGE_CLASSIC = "com.nxp.mifare"

@InvokeArg
class ScanArgs {
    var keys: Array<String> = emptyArray()
    lateinit var onProgress: Channel
}

@InvokeArg
class SaveArgs {
    lateinit var name: String
    lateinit var data: String // Base64
}

@InvokeArg
class ColorArgs {
    lateinit var background: String
    var isDark: Boolean = true
}

@TauriPlugin
class CardReaderPlugin(private val activity: Activity) : Plugin(activity) {
    private class Scan(val invoke: Invoke, val keys: List<ByteArray>, val onProgress: Channel) {
        @Volatile var isCancelled = false
        @Volatile var isReading = false
    }

    private val nfc: NfcAdapter? = NfcAdapter.getDefaultAdapter(activity)
    private val lock = Any()
    private var scan: Scan? = null
    private val received = mutableListOf<Uri>()

    override fun load(webView: WebView) {
        // Android draws apps under its bars and its keyboard: keep the page out of there.
        val content = activity.findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(content)
        receive(activity.intent)
    }

    // Reading

    @Command
    fun status(invoke: Invoke) {
        val result = JSObject()
        result.put("available", nfc != null)
        result.put("enabled", nfc?.isEnabled == true)
        result.put("classic", activity.packageManager.hasSystemFeature(PACKAGE_CLASSIC))
        invoke.resolve(result)
    }

    /** Waits for a card and reads it. */
    @Command
    fun scan(invoke: Invoke) {
        if (nfc == null) return invoke.reject("noNfc", "noNfc")
        if (!nfc.isEnabled) return invoke.reject("nfcOff", "nfcOff")
        val args = invoke.parseArgs(ScanArgs::class.java)
        val keys = args.keys.filter { it.matches(Regex("[0-9A-Fa-f]{12}")) }.map { it.toBytes() }
        stopScan()
        synchronized(lock) { scan = Scan(invoke, keys, args.onProgress) }
        activity.runOnUiThread { listen() }
    }

    @Command
    fun cancel(invoke: Invoke) {
        stopScan()
        activity.runOnUiThread { if (!activity.isDestroyed) nfc?.disableReaderMode(activity) }
        invoke.resolve()
    }

    @Command
    fun openSettings(invoke: Invoke) {
        activity.startActivity(Intent(Settings.ACTION_NFC_SETTINGS))
        invoke.resolve()
    }

    private fun stopScan() {
        val old = synchronized(lock) { scan.also { scan = null } } ?: return
        old.isCancelled = true
        // While it reads, the reading itself answers.
        if (!old.isReading) old.invoke.reject("cancelled", "cancelled")
    }

    private fun listen() {
        val options = Bundle()
        // Looking for the card too often gets in the way of long readings.
        options.putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 5000)
        nfc?.enableReaderMode(activity, ::onTag, NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK, options)
    }

    /** Called on its own thread, with each card that comes near. */
    private fun onTag(tag: Tag) {
        val current = synchronized(lock) { scan?.takeIf { !it.isReading }?.also { it.isReading = true } } ?: return
        try {
            val result = CardReader(tag, current.keys, { current.isCancelled }) { done, total ->
                val progress = JSObject()
                progress.put("done", done)
                progress.put("total", total)
                current.onProgress.send(progress)
            }.read()
            current.invoke.resolve(result)
        } catch (error: ReadException) {
            current.invoke.reject(error.code, error.code)
        } catch (error: SecurityException) {
            // Android says so when the card was taken away and put back
            current.invoke.reject("cardLost", "cardLost", error)
        } catch (error: Exception) {
            current.invoke.reject(error.message ?: "error", "unexpected", error)
        } finally {
            synchronized(lock) { if (scan === current) scan = null }
        }
        // Still on the phone when the app stops listening, the card would open another app.
        nfc?.ignore(tag, 1000, null, null)
    }

    override fun onResume() {
        if (synchronized(lock) { scan } != null) listen()
    }

    // Files

    @Command
    fun saveFile(invoke: Invoke) {
        val args = invoke.parseArgs(SaveArgs::class.java)
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
        intent.addCategory(Intent.CATEGORY_OPENABLE)
        intent.type = "application/octet-stream" // Any other type would add its own extension to the name
        intent.putExtra(Intent.EXTRA_TITLE, args.name)
        startActivityForResult(invoke, intent, "onSaveChosen")
    }

    @ActivityCallback
    fun onSaveChosen(invoke: Invoke, result: ActivityResult) {
        val answer = JSObject()
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            answer.put("saved", false)
            return invoke.resolve(answer)
        }
        try {
            val bytes = Base64.decode(invoke.parseArgs(SaveArgs::class.java).data, Base64.DEFAULT)
            val output = activity.contentResolver.openOutputStream(uri, "wt") ?: throw Exception("cannot write there")
            output.use { it.write(bytes) }
            answer.put("saved", true)
            invoke.resolve(answer)
        } catch (error: Exception) {
            invoke.reject(error.message ?: "cannot write there", error)
        }
    }

    override fun onNewIntent(intent: Intent) = receive(intent)

    /** Remembers the files another app sent or asked to open. */
    @Suppress("DEPRECATION")
    private fun receive(intent: Intent?) {
        val uris: List<Uri> = when (intent?.action) {
            Intent.ACTION_VIEW -> listOfNotNull(intent.data)
            Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            else -> return
        }
        // Only what the other app has the right to give; never a path, which could be a private file of this app.
        synchronized(received) { received.addAll(uris.filter { it.scheme == "content" && it.authority?.startsWith(activity.packageName) != true }) }
        activity.intent = Intent(Intent.ACTION_MAIN) // Not again when the screen is made anew
    }

    /** Files received since the last call. */
    @Command
    fun takeFiles(invoke: Invoke) {
        val uris = synchronized(received) { received.toList().also { received.clear() } }
        Thread {
            try {
                val files = JSArray()
                for (uri in uris) {
                    val file = JSObject()
                    // One that cannot be read arrives empty, so that the app names it when it says it cannot open it.
                    val bytes = try {
                        readFile(uri)
                    } catch (error: Exception) {
                        ByteArray(0)
                    }
                    file.put("name", nameOf(uri))
                    file.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
                    files.put(file)
                }
                val result = JSObject()
                result.put("files", files)
                invoke.resolve(result)
            } catch (error: Exception) {
                invoke.reject(error.message ?: "cannot read the file", error)
            }
        }.start()
    }

    private fun nameOf(uri: Uri): String {
        try {
            activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst() && !it.isNull(0)) return it.getString(0)
            }
        } catch (_: Exception) {
            // Not every app gives a name
        }
        return uri.lastPathSegment?.substringAfterLast('/') ?: "dump"
    }

    private fun readFile(uri: Uri): ByteArray {
        val input = activity.contentResolver.openInputStream(uri) ?: throw Exception("cannot read the file")
        input.use {
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val count = it.read(buffer)
                if (count < 0) return output.toByteArray()
                output.write(buffer, 0, count)
                if (output.size() > MAX_FILE_SIZE) throw Exception("file too large")
            }
        }
    }

    // Looks

    /** Colors what is around the page, so that the bars of Android follow the theme. */
    @Command
    fun setColors(invoke: Invoke) {
        val args = invoke.parseArgs(ColorArgs::class.java)
        val background = try {
            Color.parseColor(args.background)
        } catch (error: IllegalArgumentException) {
            return invoke.reject("not a color", error)
        }
        activity.runOnUiThread {
            activity.findViewById<View>(android.R.id.content).setBackgroundColor(background)
            val bars = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
            bars.isAppearanceLightStatusBars = !args.isDark
            bars.isAppearanceLightNavigationBars = !args.isDark
        }
        invoke.resolve()
    }
}
