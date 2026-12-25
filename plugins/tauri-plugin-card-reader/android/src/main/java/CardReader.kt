package com.itasimo.cardreader

import android.nfc.Tag
import android.nfc.TagLostException
import android.nfc.tech.MifareClassic
import android.nfc.tech.NfcA
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import java.io.IOException

/** A problem the app knows how to explain; `code` is the name of its text. */
class ReadException(val code: String) : Exception(code)

fun ByteArray.toHex() = joinToString("") { "%02X".format(it) }
fun String.toBytes() = chunked(2).map { it.toInt(16).toByte() }.toByteArray()

/**
 * Reads everything a card gives, without writing. It returns the answers as they are: what they mean is decided in
 * `packages/core/src/reading.js`.
 *
 * @param keys Keys to try on MIFARE Classic, in order
 * @param onProgress Called with how many sectors or pages were done, and how many there are (0 when unknown)
 */
class CardReader(
    private val tag: Tag,
    private val keys: List<ByteArray>,
    private val isCancelled: () -> Boolean,
    private val onProgress: (done: Int, total: Int) -> Unit,
) {
    fun read(): JSObject {
        val nfcA = NfcA.get(tag) ?: throw ReadException("unsupportedCard")
        val result = JSObject()
        result.put("uid", tag.id.toHex())
        result.put("atqa", nfcA.atqa.reversedArray().toHex()) // Android gives the low byte first
        result.put("sak", nfcA.sak.toInt() and 0xff)
        val sak = nfcA.sak.toInt()
        when {
            tag.techList.contains(MifareClassic::class.java.name) -> readClassic(result)
            // Bit 4 of SAK says MIFARE Classic, but this phone has no chip for it.
            sak and 0x08 != 0 -> throw ReadException("phoneWithoutClassic")
            sak == 0 -> readPages(nfcA, result)
            else -> throw ReadException("unsupportedCard")
        }
        return result
    }

    private fun checkCancelled() {
        if (isCancelled()) throw ReadException("cancelled")
    }

    // MIFARE Classic

    private fun readClassic(result: JSObject) {
        val card = MifareClassic.get(tag) ?: throw ReadException("phoneWithoutClassic")
        val blocks = JSObject()
        val found = JSArray()
        // Cards often use the same few keys, so those that worked are tried first.
        val order = keys.toMutableList()
        try {
            card.connect()
            card.timeout = 1000
            for (sector in 0 until card.sectorCount) {
                onProgress(sector, card.sectorCount)
                val keyA = findKey(card, sector, order, false)
                if (keyA != null) readSector(card, sector, keyA, false, blocks)
                val keyB = findKey(card, sector, order, true)
                if (keyB != null) readSector(card, sector, keyB, true, blocks)
                val entry = JSObject()
                entry.put("sector", sector)
                if (keyA != null) entry.put("keyA", keyA.toHex())
                if (keyB != null) entry.put("keyB", keyB.toHex())
                found.put(entry)
            }
            onProgress(card.sectorCount, card.sectorCount)
        } finally {
            closeQuietly { card.close() }
        }
        result.put("kind", "classic")
        result.put("sectors", card.sectorCount)
        result.put("blocks", blocks)
        result.put("keys", found)
    }

    private fun findKey(card: MifareClassic, sector: Int, order: MutableList<ByteArray>, isB: Boolean): ByteArray? {
        for (key in order.toList()) {
            checkCancelled()
            if (!authenticate(card, sector, key, isB)) continue
            order.remove(key)
            order.add(0, key)
            return key
        }
        return null
    }

    private fun authenticate(card: MifareClassic, sector: Int, key: ByteArray, isB: Boolean): Boolean {
        repeat(2) {
            try {
                return if (isB) card.authenticateSectorWithKeyB(sector, key) else card.authenticateSectorWithKeyA(sector, key)
            } catch (_: IOException) {
                reconnect(card)
            }
        }
        // The card answers again after each new connection, so it is there and just refuses.
        return false
    }

    /** Fails only when the card is gone. */
    private fun reconnect(card: MifareClassic) {
        closeQuietly { card.close() }
        try {
            card.connect()
        } catch (_: IOException) {
            throw ReadException("cardLost")
        }
    }

    /** Reads the blocks that are still missing. A block the key cannot read ends the session, so it logs in again. */
    private fun readSector(card: MifareClassic, sector: Int, key: ByteArray, isB: Boolean, blocks: JSObject) {
        val first = card.sectorToBlock(sector)
        for (block in first until first + card.getBlockCountInSector(sector)) {
            if (blocks.has(block.toString())) continue
            checkCancelled()
            try {
                val bytes = card.readBlock(block)
                if (bytes.size == MifareClassic.BLOCK_SIZE) blocks.put(block.toString(), bytes.toHex())
            } catch (_: IOException) {
                reconnect(card)
                if (!authenticate(card, sector, key, isB)) return
            }
        }
    }

    // MIFARE Ultralight and NTAG

    private fun readPages(card: NfcA, result: JSObject) {
        try {
            card.connect()
            card.timeout = 500
            val version = ask(card, 0x60)?.takeIf { it.size == 8 }
            if (version != null) {
                result.put("version", version.toHex())
                ask(card, 0x3c, 0)?.takeIf { it.size == 32 }?.let { result.put("signature", it.toHex()) }
            }
            val pages = JSObject()
            var page = 0
            // Each READ gives four pages. The card refuses the first address after its memory.
            while (page < 256) {
                checkCancelled()
                val bytes = ask(card, 0x30, page)?.takeIf { it.size == 16 } ?: break
                pages.put(page.toString(), bytes.toHex())
                page += 4
                onProgress(page, 0)
            }
            if (page == 0) throw ReadException("cardLost")
            result.put("pages", pages)
            if (version != null) {
                val counters = JSArray()
                for (i in 0..2) {
                    val value = ask(card, 0x39, i)?.takeIf { it.size == 3 } ?: continue
                    val counter = JSObject()
                    counter.put("index", i)
                    counter.put("value", value.toHex())
                    ask(card, 0x3e, i)?.takeIf { it.size == 1 }?.let { counter.put("tearing", it.toHex()) }
                    counters.put(counter)
                }
                result.put("counters", counters)
            }
        } catch (_: TagLostException) {
            throw ReadException("cardLost")
        } finally {
            closeQuietly { card.close() }
        }
        result.put("kind", "pages")
    }

    /**
     * Sends a command. A refusal comes back as a short answer or as an error, depending on the phone, and always puts
     * the card to sleep: connecting again wakes it, and tells a refusal from a card that is gone.
     */
    private fun ask(card: NfcA, vararg command: Int): ByteArray? {
        val answer = try {
            card.transceive(command.map { it.toByte() }.toByteArray())
        } catch (_: IOException) {
            null
        }
        // 0A is ACK; a tearing flag is one byte too, but never one of the NAK values.
        if (answer != null && !(answer.size == 1 && answer[0].toInt() in listOf(0, 1, 4, 5))) return answer
        closeQuietly { card.close() }
        try {
            card.connect()
        } catch (_: IOException) {
            throw ReadException("cardLost")
        }
        return null
    }

    private fun closeQuietly(close: () -> Unit) {
        try {
            close()
        } catch (_: IOException) {
            // Already gone
        }
    }
}
