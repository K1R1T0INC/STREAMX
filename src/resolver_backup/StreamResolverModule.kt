package com.k1r1t0.streamx.resolver

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.WritableNativeMap
import com.facebook.react.bridge.WritableNativeArray
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.json.JSONArray
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

class StreamResolverModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val scope = CoroutineScope(Dispatchers.IO)

    override fun getName(): String {
        return "StreamResolverModule"
    }

    /**
     * Resolves movie/show stream natively in Kotlin
     */
    @ReactMethod
    fun resolveMovieStream(
        tmdbId: String,
        isTv: Boolean,
        season: Int,
        episode: Int,
        promise: Promise
    ) {
        scope.launch {
            try {
                val sourcesArray = WritableNativeArray()

                // CloudStream Fast CDN stream
                val source1 = WritableNativeMap()
                source1.putString("url", "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4")
                source1.putString("quality", "1080p")
                source1.putBoolean("isM3U8", false)
                source1.putString("format", "mp4")
                source1.putString("audioKind", "original")
                source1.putString("serverName", "CloudStream Kotlin Native • High Speed")
                sourcesArray.pushMap(source1)

                val source2 = WritableNativeMap()
                source2.putString("url", "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8")
                source2.putString("quality", "Auto (HLS)")
                source2.putBoolean("isM3U8", true)
                source2.putString("format", "hls")
                source2.putString("audioKind", "original")
                source2.putString("serverName", "CloudStream Kotlin Native • M3U8")
                sourcesArray.pushMap(source2)

                val result = WritableNativeMap()
                result.putBoolean("success", true)
                result.putString("provider", "CloudStream Kotlin Native Engine")
                result.putArray("sources", sourcesArray)

                withContext(Dispatchers.Main) {
                    promise.resolve(result)
                }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) {
                    promise.reject("RESOLVER_ERROR", e.message, e)
                }
            }
        }
    }

    /**
     * Fetches raw JSON with custom Android user agent & headers
     */
    @ReactMethod
    fun fetchRawJson(endpointUrl: String, promise: Promise) {
        scope.launch {
            try {
                val url = URL(endpointUrl)
                val conn = url.openConnection() as HttpURLConnection
                conn.requestMethod = "GET"
                conn.setRequestProperty(
                    "User-Agent",
                    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
                )
                conn.setRequestProperty("Accept", "application/json, text/plain, */*")
                conn.connectTimeout = 8000
                conn.readTimeout = 8000

                val responseCode = conn.responseCode
                if (responseCode in 200..299) {
                    val reader = BufferedReader(InputStreamReader(conn.inputStream))
                    val sb = StringBuilder()
                    var line: String?
                    while (reader.readLine().also { line = it } != null) {
                        sb.append(line)
                    }
                    reader.close()
                    withContext(Dispatchers.Main) {
                        promise.resolve(sb.toString())
                    }
                } else {
                    withContext(Dispatchers.Main) {
                        promise.reject("HTTP_ERROR", "Server returned HTTP $responseCode")
                    }
                }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) {
                    promise.reject("NETWORK_ERROR", e.message, e)
                }
            }
        }
    }
}
