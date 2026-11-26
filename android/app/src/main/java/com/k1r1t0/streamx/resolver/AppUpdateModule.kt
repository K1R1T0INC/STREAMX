package com.k1r1t0.streamx.resolver

import android.content.Intent
import android.content.pm.PackageInfo
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

class AppUpdateModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AppUpdateModule"

    private val defaultRepo = "K1R1T0INC/STREAMX"
    private val updateDirName = "streamx_updates"

    private val apiClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private val downloadClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private val executor = Executors.newCachedThreadPool()
    private val downloadCancelled = AtomicBoolean(false)
    private val activeCall = AtomicReference<Call?>(null)

    @ReactMethod
    fun addListener(eventName: String) {
        // Required stub for React Native NativeEventEmitter compatibility
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required stub for React Native NativeEventEmitter compatibility
    }

    private fun emitProgress(
        status: String,
        bytesRead: Long,
        totalBytes: Long,
        progress: Double,
        fileName: String,
        filePath: String = "",
        error: String = ""
    ) {
        if (!reactContext.hasActiveReactInstance()) return
        val map = Arguments.createMap().apply {
            putString("status", status)
            putDouble("bytesRead", bytesRead.toDouble())
            putDouble("totalBytes", totalBytes.toDouble())
            putDouble("progress", progress)
            putString("fileName", fileName)
            putString("filePath", filePath)
            putString("error", error)
        }
        try {
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("StreamXAppUpdateProgress", map)
        } catch (_: Throwable) {
        }
    }

    private fun readPackageInfo(): PackageInfo {
        val pm = reactContext.packageManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(
                reactContext.packageName,
                android.content.pm.PackageManager.PackageInfoFlags.of(0)
            )
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(reactContext.packageName, 0)
        }
    }

    private fun getVersionCodeCompat(info: PackageInfo): Long {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.longVersionCode
        } else {
            @Suppress("DEPRECATION")
            info.versionCode.toLong()
        }
    }

    private fun getUpdateDirectory(): File {
        val dir = File(reactContext.filesDir, updateDirName)
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun sanitizeFileName(rawName: String): String {
        val cleaned = rawName.replace(Regex("[^A-Za-z0-9._-]"), "_")
        return if (cleaned.endsWith(".apk", ignoreCase = true)) cleaned else "$cleaned.apk"
    }

    private data class SemverParts(
        val nums: List<Int>,
        val isPrerelease: Boolean
    ) : Comparable<SemverParts> {
        override fun compareTo(other: SemverParts): Int {
            val maxLen = maxOf(nums.size, other.nums.size)
            for (i in 0 until maxLen) {
                val a = nums.getOrElse(i) { 0 }
                val b = other.nums.getOrElse(i) { 0 }
                if (a != b) return a.compareTo(b)
            }
            if (this.isPrerelease != other.isPrerelease) {
                return if (this.isPrerelease) -1 else 1
            }
            return 0
        }
    }

    private fun parseSemver(rawVersion: String): SemverParts {
        val clean = rawVersion.trim().removePrefix("v").removePrefix("V")
        val dashIdx = clean.indexOf('-')
        val core = if (dashIdx >= 0) clean.substring(0, dashIdx) else clean
        val isPre = dashIdx >= 0
        val nums = Regex("\\d+")
            .findAll(core)
            .mapNotNull { it.value.toIntOrNull() }
            .toList()
        return SemverParts(
            nums = if (nums.isEmpty()) listOf(0) else nums,
            isPrerelease = isPre
        )
    }

    private fun selectBestApkAsset(assets: JSONArray?): JSONObject? {
        if (assets == null || assets.length() == 0) return null
        val apkAssets = mutableListOf<JSONObject>()
        for (i in 0 until assets.length()) {
            val asset = assets.optJSONObject(i) ?: continue
            val name = asset.optString("name", "")
            val url = asset.optString("browser_download_url", "")
            if (name.endsWith(".apk", ignoreCase = true) && url.isNotEmpty()) {
                apkAssets.add(asset)
            }
        }
        if (apkAssets.isEmpty()) return null

        val abis = Build.SUPPORTED_ABIS ?: arrayOf("arm64-v8a")
        for (abi in abis) {
            val matched = apkAssets.firstOrNull {
                it.optString("name", "").contains(abi, ignoreCase = true)
            }
            if (matched != null) return matched
        }

        val universal = apkAssets.firstOrNull {
            val lower = it.optString("name", "").lowercase()
            lower.contains("universal") || lower.contains("-all") || lower.contains("_all")
        }
        if (universal != null) return universal

        val generic = apkAssets.firstOrNull {
            val lower = it.optString("name", "").lowercase()
            !lower.contains("x86_64") &&
                !lower.contains("x86") &&
                !lower.contains("armeabi") &&
                !lower.contains("arm64")
        }
        return generic ?: apkAssets.first()
    }

    @ReactMethod
    fun getInstalledAppInfo(promise: Promise) {
        try {
            val pkg = readPackageInfo()
            val versionName = pkg.versionName ?: "1.0.0"
            val versionCode = getVersionCodeCompat(pkg)
            val primaryAbi = Build.SUPPORTED_ABIS?.firstOrNull() ?: "arm64-v8a"
            val canInstall = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                reactContext.packageManager.canRequestPackageInstalls()
            } else {
                true
            }
            val map = Arguments.createMap().apply {
                putString("packageName", reactContext.packageName)
                putString("versionName", versionName)
                putDouble("versionCode", versionCode.toDouble())
                putString("deviceAbi", primaryAbi)
                putBoolean("canInstallPackages", canInstall)
                putString("repoUrl", "https://github.com/$defaultRepo")
            }
            promise.resolve(map)
        } catch (t: Throwable) {
            promise.reject("APP_INFO_ERROR", t.message ?: "Failed to read installed app metadata", t)
        }
    }

    @ReactMethod
    fun checkGitHubUpdate(ownerRepo: String?, promise: Promise) {
        val targetRepo = ownerRepo?.trim().takeIf { !it.isNullOrEmpty() } ?: defaultRepo
        executor.execute {
            try {
                val pkg = readPackageInfo()
                val currentVersion = pkg.versionName ?: "1.0.0"
                val primaryAbi = Build.SUPPORTED_ABIS?.firstOrNull() ?: "arm64-v8a"

                val req = Request.Builder()
                    .url("https://api.github.com/repos/$targetRepo/releases?per_page=15")
                    .header("User-Agent", "StreamX-Updater")
                    .header("Accept", "application/vnd.github+json")
                    .build()

                val bodyStr = apiClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        throw IllegalStateException("GitHub API returned HTTP ${resp.code}")
                    }
                    resp.body?.string() ?: "[]"
                }

                val releases = JSONArray(bodyStr)
                val candidates = mutableListOf<Pair<JSONObject, JSONObject?>>()
                for (i in 0 until releases.length()) {
                    val rel = releases.optJSONObject(i) ?: continue
                    if (rel.optBoolean("draft", false)) continue
                    val bestApk = selectBestApkAsset(rel.optJSONArray("assets"))
                    candidates.add(rel to bestApk)
                }

                // Prefer releases that include at least one downloadable APK asset
                val pool = candidates.filter { it.second != null }.ifEmpty { candidates }
                val selectedPair = pool.maxWithOrNull { a, b ->
                    val va = parseSemver(a.first.optString("tag_name", "0.0.0"))
                    val vb = parseSemver(b.first.optString("tag_name", "0.0.0"))
                    va.compareTo(vb)
                }

                if (selectedPair == null) {
                    val emptyMap = Arguments.createMap().apply {
                        putString("currentVersion", currentVersion)
                        putString("latestVersion", currentVersion)
                        putString("tagName", "v$currentVersion")
                        putString("releaseName", "No releases published yet")
                        putString("releaseNotes", "")
                        putString("publishedAt", "")
                        putString("htmlUrl", "https://github.com/$targetRepo/releases")
                        putBoolean("prerelease", false)
                        putBoolean("hasUpdate", false)
                        putString("assetName", "")
                        putDouble("assetSizeBytes", 0.0)
                        putString("downloadUrl", "")
                        putString("deviceAbi", primaryAbi)
                        putString("downloadedFilePath", "")
                    }
                    promise.resolve(emptyMap)
                    return@execute
                }

                val rel = selectedPair.first
                val asset = selectedPair.second
                val tagName = rel.optString("tag_name", currentVersion)
                val latestVersion = tagName.removePrefix("v").removePrefix("V").ifEmpty { currentVersion }
                val assetName = asset?.optString("name", "") ?: ""
                val assetSize = asset?.optLong("size", 0L) ?: 0L
                val downloadUrl = asset?.optString("browser_download_url", "") ?: ""

                val hasUpdate = parseSemver(latestVersion) > parseSemver(currentVersion)

                var downloadedFilePath = ""
                if (assetName.isNotEmpty()) {
                    val candidateFile = File(getUpdateDirectory(), sanitizeFileName(assetName))
                    if (candidateFile.exists() && candidateFile.length() > 100_000L &&
                        (assetSize <= 0L || candidateFile.length() == assetSize)
                    ) {
                        downloadedFilePath = candidateFile.absolutePath
                    }
                }

                val out = Arguments.createMap().apply {
                    putString("currentVersion", currentVersion)
                    putString("latestVersion", latestVersion)
                    putString("tagName", tagName)
                    putString("releaseName", rel.optString("name", tagName).ifEmpty { tagName })
                    putString("releaseNotes", rel.optString("body", ""))
                    putString("publishedAt", rel.optString("published_at", ""))
                    putString("htmlUrl", rel.optString("html_url", "https://github.com/$targetRepo/releases"))
                    putBoolean("prerelease", rel.optBoolean("prerelease", false))
                    putBoolean("hasUpdate", hasUpdate)
                    putString("assetName", assetName)
                    putDouble("assetSizeBytes", assetSize.toDouble())
                    putString("downloadUrl", downloadUrl)
                    putString("deviceAbi", primaryAbi)
                    putString("downloadedFilePath", downloadedFilePath)
                }
                promise.resolve(out)
            } catch (t: Throwable) {
                promise.reject("UPDATE_CHECK_ERROR", t.message ?: "Failed to check GitHub releases", t)
            }
        }
    }

    @ReactMethod
    fun downloadApkUpdate(downloadUrl: String, fileName: String, expectedSizeBytes: Double, promise: Promise) {
        val safeName = sanitizeFileName(fileName.ifBlank { "StreamX-update.apk" })
        val expectedSize = expectedSizeBytes.toLong().coerceAtLeast(0L)

        // Cancel any previous in-flight download
        downloadCancelled.set(true)
        try {
            activeCall.getAndSet(null)?.cancel()
        } catch (_: Throwable) {
        }

        executor.execute {
            downloadCancelled.set(false)
            val updateDir = getUpdateDirectory()

            // Remove old APKs / partial files before downloading the new update
            updateDir.listFiles()?.forEach { old ->
                if (old.name != safeName) {
                    old.delete()
                }
            }

            val finalFile = File(updateDir, safeName)
            val tempFile = File(updateDir, "$safeName.part")

            if (finalFile.exists() && finalFile.length() > 100_000L &&
                (expectedSize <= 0L || finalFile.length() == expectedSize)
            ) {
                emitProgress("ready", finalFile.length(), finalFile.length(), 1.0, safeName, finalFile.absolutePath)
                val cachedMap = Arguments.createMap().apply {
                    putString("filePath", finalFile.absolutePath)
                    putString("fileName", safeName)
                    putDouble("sizeBytes", finalFile.length().toDouble())
                }
                promise.resolve(cachedMap)
                return@execute
            }

            if (tempFile.exists()) tempFile.delete()

            try {
                emitProgress("downloading", 0L, expectedSize, 0.0, safeName)
                val req = Request.Builder()
                    .url(downloadUrl)
                    .header("User-Agent", "StreamX-Updater")
                    .header("Accept", "application/octet-stream")
                    .build()

                val call = downloadClient.newCall(req)
                activeCall.set(call)

                call.execute().use { resp ->
                    if (!resp.isSuccessful) {
                        throw IllegalStateException("Download failed with HTTP ${resp.code}")
                    }
                    val body = resp.body ?: throw IllegalStateException("Empty APK response body")
                    val contentLen = body.contentLength()
                    val totalBytes = when {
                        contentLen > 0 -> contentLen
                        expectedSize > 0 -> expectedSize
                        else -> -1L
                    }

                    var bytesRead = 0L
                    var lastEmitMs = 0L
                    val buf = ByteArray(32 * 1024)

                    body.byteStream().use { input ->
                        FileOutputStream(tempFile).use { output ->
                            while (true) {
                                if (downloadCancelled.get()) {
                                    throw InterruptedException("Download cancelled")
                                }
                                val read = input.read(buf)
                                if (read == -1) break
                                output.write(buf, 0, read)
                                bytesRead += read

                                val now = System.currentTimeMillis()
                                if (now - lastEmitMs >= 150L) {
                                    lastEmitMs = now
                                    val prog = if (totalBytes > 0) {
                                        (bytesRead.toDouble() / totalBytes.toDouble()).coerceIn(0.0, 0.99)
                                    } else {
                                        0.0
                                    }
                                    emitProgress("downloading", bytesRead, totalBytes.coerceAtLeast(bytesRead), prog, safeName)
                                }
                            }
                            output.flush()
                        }
                    }

                    if (bytesRead < 100_000L || (contentLen > 0L && bytesRead < contentLen)) {
                        throw IllegalStateException("Downloaded APK is incomplete ($bytesRead bytes)")
                    }

                    if (finalFile.exists()) finalFile.delete()
                    if (!tempFile.renameTo(finalFile)) {
                        tempFile.copyTo(finalFile, overwrite = true)
                        tempFile.delete()
                    }

                    emitProgress("ready", bytesRead, bytesRead, 1.0, safeName, finalFile.absolutePath)
                    val result = Arguments.createMap().apply {
                        putString("filePath", finalFile.absolutePath)
                        putString("fileName", safeName)
                        putDouble("sizeBytes", finalFile.length().toDouble())
                    }
                    promise.resolve(result)
                }
            } catch (ie: InterruptedException) {
                tempFile.delete()
                emitProgress("cancelled", 0L, expectedSize, 0.0, safeName, "", "Download cancelled")
                promise.reject("DOWNLOAD_CANCELLED", "Download cancelled", ie)
            } catch (t: Throwable) {
                tempFile.delete()
                val msg = t.message ?: "APK download failed"
                emitProgress("error", 0L, expectedSize, 0.0, safeName, "", msg)
                promise.reject("DOWNLOAD_ERROR", msg, t)
            } finally {
                activeCall.set(null)
            }
        }
    }

    @ReactMethod
    fun cancelApkDownload(promise: Promise) {
        downloadCancelled.set(true)
        try {
            activeCall.getAndSet(null)?.cancel()
        } catch (_: Throwable) {
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun canInstallPackages(promise: Promise) {
        val allowed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            reactContext.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
        promise.resolve(allowed)
    }

    @ReactMethod
    fun openInstallPermissionSettings(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${reactContext.packageName}")
                ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                val activity = reactContext.currentActivity
                if (activity != null) {
                    activity.startActivity(intent)
                } else {
                    reactContext.startActivity(intent)
                }
            }
            promise.resolve(true)
        } catch (t: Throwable) {
            promise.reject("PERMISSION_INTENT_ERROR", t.message ?: "Unable to open install permission screen", t)
        }
    }

    @ReactMethod
    fun installApk(filePath: String, promise: Promise) {
        try {
            val file = File(filePath)
            if (!file.exists() || file.length() < 100_000L) {
                promise.reject("INVALID_APK", "Downloaded APK file not found or invalid")
                return
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !reactContext.packageManager.canRequestPackageInstalls()
            ) {
                promise.reject(
                    "PERMISSION_REQUIRED",
                    "Allow 'Install unknown apps' permission for StreamX to install updates."
                )
                return
            }

            val apkUri = FileProvider.getUriForFile(
                reactContext,
                "${reactContext.packageName}.fileprovider",
                file
            )

            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }

            val activity = reactContext.currentActivity
            if (activity != null) {
                activity.startActivity(installIntent)
            } else {
                reactContext.startActivity(installIntent)
            }
            promise.resolve(true)
        } catch (t: Throwable) {
            promise.reject("INSTALL_ERROR", t.message ?: "Failed to launch Android package installer", t)
        }
    }

    @ReactMethod
    fun clearCachedUpdates(promise: Promise) {
        try {
            val updateDir = getUpdateDirectory()
            updateDir.listFiles()?.forEach { it.delete() }
            promise.resolve(true)
        } catch (t: Throwable) {
            promise.reject("CLEAR_ERROR", t.message ?: "Failed to clear cached APKs", t)
        }
    }
}
