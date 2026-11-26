package com.k1r1t0.streamx.resolver

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

class OfflineDownloadModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "OfflineDownloadModule"

    private val managerExecutor = Executors.newFixedThreadPool(3)
    private val activeFlags = ConcurrentHashMap<String, AtomicBoolean>()

    private fun downloadsDir(): File {
        val dir = File(reactContext.filesDir, "streamx_downloads")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun emitProgress(
        id: String,
        status: String,
        progress: Double,
        bytesDownloaded: Long,
        totalBytes: Long,
        localPath: String?,
        localSubtitles: JSONArray? = null,
        error: String? = null
    ) {
        try {
            val map: WritableMap = Arguments.createMap().apply {
                putString("id", id)
                putString("status", status)
                putDouble("progress", progress.coerceIn(0.0, 1.0))
                putDouble("bytesDownloaded", bytesDownloaded.toDouble())
                putDouble("totalBytes", totalBytes.toDouble())
                if (localPath != null) putString("localPath", localPath)
                if (localSubtitles != null) putString("localSubtitlesJson", localSubtitles.toString())
                if (error != null) putString("error", error)
            }
            if (reactContext.hasActiveReactInstance()) {
                reactContext
                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("StreamXDownloadProgress", map)
            }
        } catch (_: Exception) {
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for RN NativeEventEmitter contract
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for RN NativeEventEmitter contract
    }

    @ReactMethod
    fun startDownload(configJson: String, promise: Promise) {
        try {
            val cfg = JSONObject(configJson)
            val id = cfg.getString("id")
            val url = cfg.getString("url")
            val isM3U8 = cfg.optBoolean("isM3U8", url.contains(".m3u8", ignoreCase = true))
            val headersObj = cfg.optJSONObject("headers")
            val subtitlesArr = cfg.optJSONArray("subtitles") ?: JSONArray()

            val headers = HashMap<String, String>()
            if (headersObj != null) {
                val keys = headersObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val v = headersObj.optString(k, "")
                    if (v.isNotEmpty()) headers[k] = v
                }
            }
            if (!headers.containsKey("User-Agent")) {
                headers["User-Agent"] =
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
            }

            // Cancel any previous task with same ID
            activeFlags[id]?.set(true)
            val cancelFlag = AtomicBoolean(false)
            activeFlags[id] = cancelFlag

            val itemDir = File(downloadsDir(), id.replace(Regex("[^a-zA-Z0-9._-]"), "_"))
            if (!itemDir.exists()) itemDir.mkdirs()

            val targetFile = File(itemDir, if (isM3U8) "local.m3u8" else "video.mp4")
            val localUri = "file://${targetFile.absolutePath}"

            val res = Arguments.createMap().apply {
                putString("id", id)
                putString("localPath", localUri)
            }
            promise.resolve(res)

            managerExecutor.execute {
                try {
                    emitProgress(id, "downloading", 0.01, 0L, 0L, localUri)

                    // Download external subtitles cleanly alongside video
                    val localSubs = JSONArray()
                    for (i in 0 until minOf(subtitlesArr.length(), 4)) {
                        if (cancelFlag.get()) break
                        val subObj = subtitlesArr.optJSONObject(i) ?: continue
                        val sUrl = subObj.optString("url", "").trim()
                        if (!sUrl.startsWith("http")) continue
                        try {
                            val ext = if (sUrl.contains(".srt", ignoreCase = true)) "srt" else "vtt"
                            val subFile = File(itemDir, "sub_$i.$ext")
                            val sHdrs = HashMap(headers)
                            val sRef = subObj.optString("referer", "")
                            if (sRef.isNotEmpty()) sHdrs["Referer"] = sRef
                            downloadFile(sUrl, subFile, sHdrs, cancelFlag, null)
                            if (subFile.exists() && subFile.length() > 0) {
                                localSubs.put(JSONObject().apply {
                                    put("url", "file://${subFile.absolutePath}")
                                    put("lang", subObj.optString("lang", "en"))
                                    put("label", subObj.optString("label", "Offline Sub"))
                                    put("isDefault", subObj.optBoolean("isDefault", i == 0))
                                })
                            }
                        } catch (_: Exception) {
                        }
                    }

                    if (isM3U8) {
                        downloadHlsPlaylist(id, url, itemDir, targetFile, headers, cancelFlag, localSubs)
                    } else {
                        var lastEmit = 0L
                        val bytesWritten = downloadFile(url, targetFile, headers, cancelFlag) { downloaded, total ->
                            val now = System.currentTimeMillis()
                            if (now - lastEmit > 350) {
                                lastEmit = now
                                val prog = if (total > 0) downloaded.toDouble() / total.toDouble() else 0.25
                                emitProgress(id, "downloading", prog, downloaded, total, localUri, localSubs)
                            }
                        }
                        if (cancelFlag.get()) {
                            itemDir.deleteRecursively()
                            emitProgress(id, "cancelled", 0.0, 0L, 0L, null)
                            return@execute
                        }
                        if (bytesWritten <= 0L) {
                            throw RuntimeException("Empty video response")
                        }
                        emitProgress(id, "completed", 1.0, bytesWritten, bytesWritten, localUri, localSubs)
                    }
                } catch (e: Exception) {
                    if (cancelFlag.get()) {
                        itemDir.deleteRecursively()
                        emitProgress(id, "cancelled", 0.0, 0L, 0L, null)
                    } else {
                        emitProgress(id, "failed", 0.0, 0L, 0L, null, null, e.message ?: "Download failed")
                    }
                } finally {
                    activeFlags.remove(id)
                }
            }
        } catch (e: Exception) {
            promise.reject("DL_ERR", e.message, e)
        }
    }

    @ReactMethod
    fun cancelDownload(id: String, promise: Promise) {
        activeFlags[id]?.set(true)
        val itemDir = File(downloadsDir(), id.replace(Regex("[^a-zA-Z0-9._-]"), "_"))
        managerExecutor.execute {
            try {
                itemDir.deleteRecursively()
            } catch (_: Exception) {
            }
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun deleteDownload(id: String, promise: Promise) {
        activeFlags[id]?.set(true)
        val itemDir = File(downloadsDir(), id.replace(Regex("[^a-zA-Z0-9._-]"), "_"))
        try {
            if (itemDir.exists()) itemDir.deleteRecursively()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("DEL_ERR", e.message, e)
        }
    }

    @ReactMethod
    fun checkLocalExists(localPath: String, promise: Promise) {
        try {
            val clean = localPath.removePrefix("file://")
            val f = File(clean)
            promise.resolve(f.exists() && f.length() > 0)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    private fun downloadHlsPlaylist(
        id: String,
        playlistUrl: String,
        itemDir: File,
        outPlaylistFile: File,
        headers: Map<String, String>,
        cancelFlag: AtomicBoolean,
        localSubs: JSONArray
    ) {
        var activeUrl = playlistUrl
        var playlistText = fetchText(activeUrl, headers)

        // If Master Playlist -> pick best bandwidth variant automatically
        if (playlistText.contains("#EXT-X-STREAM-INF")) {
            val lines = playlistText.lines()
            var bestBw = -1L
            var bestVariant: String? = null
            var i = 0
            while (i < lines.size) {
                val line = lines[i].trim()
                if (line.startsWith("#EXT-X-STREAM-INF")) {
                    val bwMatch = Regex("BANDWIDTH=(\\d+)").find(line)
                    val bw = bwMatch?.groupValues?.get(1)?.toLongOrNull() ?: 0L
                    var j = i + 1
                    while (j < lines.size && (lines[j].isBlank() || lines[j].trim().startsWith("#"))) j++
                    if (j < lines.size) {
                        val candidate = resolveUri(activeUrl, lines[j].trim())
                        if (bw >= bestBw) {
                            bestBw = bw
                            bestVariant = candidate
                        }
                    }
                    i = j
                } else {
                    i++
                }
            }
            if (!bestVariant.isNullOrBlank()) {
                activeUrl = bestVariant
                playlistText = fetchText(activeUrl, headers)
            }
        }

        val lines = playlistText.lines()
        data class SegTask(val lineIdx: Int, val remoteUrl: String, val localName: String, val isKey: Boolean)
        val segTasks = mutableListOf<SegTask>()
        val outLines = lines.toMutableList()
        var segCount = 0
        var keyCount = 0

        for (i in lines.indices) {
            val trimmed = lines[i].trim()
            if (trimmed.startsWith("#EXT-X-KEY") && trimmed.contains("URI=\"")) {
                val uriMatch = Regex("URI=\"([^\"]+)\"").find(trimmed)
                if (uriMatch != null) {
                    val rawKey = uriMatch.groupValues[1]
                    val absKey = resolveUri(activeUrl, rawKey)
                    val keyFileName = "key_${keyCount++}.bin"
                    segTasks.add(SegTask(i, absKey, keyFileName, true))
                    outLines[i] = trimmed.replace("URI=\"$rawKey\"", "URI=\"$keyFileName\"")
                }
            } else if (trimmed.isNotEmpty() && !trimmed.startsWith("#")) {
                val absSeg = resolveUri(activeUrl, trimmed)
                val segFileName = "seg_${String.format("%05d", segCount++)}.ts"
                segTasks.add(SegTask(i, absSeg, segFileName, false))
                outLines[i] = segFileName
            }
        }

        if (segTasks.isEmpty()) {
            throw RuntimeException("No HLS segments found in playlist")
        }

        val totalSegs = segTasks.size
        val doneSegs = AtomicInteger(0)
        val totalBytes = AtomicLong(0L)
        val workerPool = Executors.newFixedThreadPool(4)
        val lastEmitMs = AtomicLong(0L)
        val localUri = "file://${outPlaylistFile.absolutePath}"
        val futures = segTasks.map { task ->
            workerPool.submit {
                if (cancelFlag.get()) return@submit
                val f = File(itemDir, task.localName)
                val written = downloadFile(task.remoteUrl, f, headers, cancelFlag, null)
                if (written > 0) totalBytes.addAndGet(written)
                val completed = doneSegs.incrementAndGet()
                val now = System.currentTimeMillis()
                val prev = lastEmitMs.get()
                if (now - prev > 350 && lastEmitMs.compareAndSet(prev, now)) {
                    val frac = completed.toDouble() / totalSegs.toDouble()
                    val estTotal = if (frac > 0.05) (totalBytes.get() / frac).toLong() else totalBytes.get()
                    emitProgress(id, "downloading", frac, totalBytes.get(), estTotal, localUri, localSubs)
                }
            }
        }
        workerPool.shutdown()
        for (f in futures) {
            f.get()
        }

        if (cancelFlag.get()) {
            itemDir.deleteRecursively()
            emitProgress(id, "cancelled", 0.0, 0L, 0L, null)
            return
        }

        outPlaylistFile.writeText(outLines.joinToString("\n"), StandardCharsets.UTF_8)
        val finalBytes = totalBytes.get()
        emitProgress(id, "completed", 1.0, finalBytes, finalBytes, localUri, localSubs)
    }

    private fun resolveUri(baseUrl: String, ref: String): String {
        return try {
            if (ref.startsWith("http://") || ref.startsWith("https://")) ref
            else URL(URL(baseUrl), ref).toString()
        } catch (_: Exception) {
            ref
        }
    }

    private fun fetchText(urlString: String, headers: Map<String, String>): String {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 9000
            readTimeout = 10000
            instanceFollowRedirects = true
            for ((k, v) in headers) setRequestProperty(k, v)
        }
        try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
            val txt = BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).use { it.readText() }
            if (code !in 200..299) throw RuntimeException("HTTP $code")
            return txt
        } finally {
            conn.disconnect()
        }
    }

    private fun downloadFile(
        urlString: String,
        dest: File,
        headers: Map<String, String>,
        cancelFlag: AtomicBoolean,
        onProgress: ((Long, Long) -> Unit)?
    ): Long {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10000
            readTimeout = 15000
            instanceFollowRedirects = true
            for ((k, v) in headers) setRequestProperty(k, v)
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) throw RuntimeException("HTTP $code")
            val contentLen = conn.contentLengthLong
            var total = 0L
            conn.inputStream.use { input ->
                FileOutputStream(dest).use { output ->
                    val buf = ByteArray(32768)
                    var read: Int
                    while (input.read(buf).also { read = it } != -1) {
                        if (cancelFlag.get()) return total
                        output.write(buf, 0, read)
                        total += read
                        onProgress?.invoke(total, contentLen)
                    }
                    output.flush()
                }
            }
            return total
        } finally {
            conn.disconnect()
        }
    }
}
