package com.k1r1t0.streamx.resolver

import android.app.Activity
import android.content.Context
import android.media.AudioManager
import android.provider.Settings
import android.view.WindowManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Base64
import java.util.Locale
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

class StreamResolverModule(private val reactCtx: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactCtx) {

    override fun getName(): String = "StreamResolverModule"

    private val executor = Executors.newCachedThreadPool()

    private data class ResolvedStream(
        val url: String,
        val quality: String,
        val isM3U8: Boolean,
        val format: String,
        val audioKind: String,
        val audioLang: String,
        val serverName: String,
        val provider: String,
        val referer: String? = null,
        val headers: Map<String, String> = emptyMap()
    )

    private data class ResolvedSubtitle(
        val url: String,
        val lang: String,
        val label: String,
        val isDefault: Boolean = false,
        val referer: String? = null
    )

    private data class ProviderBundle(
        val streams: MutableList<ResolvedStream> = mutableListOf(),
        val subtitles: MutableList<ResolvedSubtitle> = mutableListOf(),
        val error: String? = null
    )

    companion object {
        private const val DEFAULT_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
        private const val DEFAULT_CNC_REPO =
            "https://raw.githubusercontent.com/NivinCNC/CNCVerse-Cloud-Stream-Extension/refs/heads/builds/CNC.json"
        private val DEVELOPER_CLOUDSTREAM_REPOS = listOf(
            "https://raw.githubusercontent.com/NivinCNC/CNCVerse-Cloud-Stream-Extension/refs/heads/builds/CNC.json",
            "https://raw.githubusercontent.com/KSHITIJ8473/raghav/builds/repo.json",
            "https://raw.githubusercontent.com/dipender98/Indflix/builds/repo.json",
            "https://raw.githubusercontent.com/kotlinsyd/plaviohd/builds/repo.json",
            "https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/refs/heads/builds/repo.json"
        )

        private val repoCache = ConcurrentHashMap<String, Pair<Long, JSONArray>>()
        @Volatile private var streamFlixConfigCache: Pair<Long, JSONObject>? = null
        @Volatile private var streamFlixDataCache: Pair<Long, JSONArray>? = null
        @Volatile private var newTvBaseCache: Pair<Long, String>? = null
        @Volatile private var movieBoxTokenCache: Pair<Long, String>? = null
        @Volatile private var index111477Cache: ConcurrentHashMap<String, Pair<Long, String>> = ConcurrentHashMap()
    }

    // =========================================================================
    // NATIVE PLAYER CONTROLS: BRIGHTNESS, HARDWARE VOLUME & SUBTITLE CACHE
    // (Matching MX Player / Isekai MainActivity behavior)
    // =========================================================================
    @ReactMethod
    fun setWindowBrightness(brightness: Double, promise: Promise) {
        val activity: Activity? = reactCtx.currentActivity
        if (activity == null) {
            promise.resolve(false)
            return
        }
        activity.runOnUiThread {
            try {
                val lp = activity.window.attributes
                lp.screenBrightness = if (brightness < 0.0) {
                    WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                } else {
                    brightness.toFloat().coerceIn(0.01f, 1.0f)
                }
                activity.window.attributes = lp
                promise.resolve(true)
            } catch (_: Exception) {
                promise.resolve(false)
            }
        }
    }

    @ReactMethod
    fun getWindowBrightness(promise: Promise) {
        val activity: Activity? = reactCtx.currentActivity
        if (activity == null) {
            promise.resolve(0.5)
            return
        }
        activity.runOnUiThread {
            try {
                val cur = activity.window.attributes.screenBrightness
                if (cur >= 0f) {
                    promise.resolve(cur.toDouble())
                } else {
                    val sys = Settings.System.getInt(
                        activity.contentResolver,
                        Settings.System.SCREEN_BRIGHTNESS,
                        128
                    )
                    promise.resolve((sys / 255.0).coerceIn(0.05, 1.0))
                }
            } catch (_: Exception) {
                promise.resolve(0.5)
            }
        }
    }

    @ReactMethod
    fun getSystemVolume(promise: Promise) {
        try {
            val am = reactCtx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val cur = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            promise.resolve(cur.toDouble() / max.toDouble())
        } catch (_: Exception) {
            promise.resolve(0.8)
        }
    }

    @ReactMethod
    fun setSystemVolume(fraction: Double, promise: Promise) {
        try {
            val am = reactCtx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            val target = Math.round(fraction.coerceIn(0.0, 1.0) * max).toInt().coerceIn(0, max)
            am.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
            promise.resolve(target.toDouble() / max.toDouble())
        } catch (_: Exception) {
            promise.resolve(fraction)
        }
    }

    @ReactMethod
    fun downloadSubtitleToCache(urlString: String, referer: String?, promise: Promise) {
        executor.execute {
            try {
                if (urlString.startsWith("file://") || urlString.startsWith("/")) {
                    promise.resolve(urlString)
                    return@execute
                }
                val dir = File(reactCtx.cacheDir, "streamx_subs")
                if (!dir.exists()) dir.mkdirs()
                val ext = if (urlString.contains(".srt", ignoreCase = true)) "srt" else "vtt"
                val fileName = "${md5Hex(urlString)}.$ext"
                val dest = File(dir, fileName)
                if (dest.exists() && dest.length() > 16) {
                    promise.resolve("file://${dest.absolutePath}")
                    return@execute
                }
                val headers = HashMap<String, String>()
                headers["User-Agent"] = DEFAULT_UA
                if (!referer.isNullOrBlank()) headers["Referer"] = referer
                val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 7000
                    readTimeout = 8000
                    instanceFollowRedirects = true
                    for ((k, v) in headers) setRequestProperty(k, v)
                }
                try {
                    val code = conn.responseCode
                    if (code !in 200..299) throw RuntimeException("HTTP $code")
                    conn.inputStream.use { inp ->
                        FileOutputStream(dest).use { out ->
                            inp.copyTo(out)
                        }
                    }
                    promise.resolve("file://${dest.absolutePath}")
                } finally {
                    conn.disconnect()
                }
            } catch (e: Exception) {
                promise.resolve(urlString)
            }
        }
    }

    // =========================================================================
    // STREAM & REPO RESOLUTION METHODS
    // =========================================================================
    @ReactMethod
    fun fetchRawJson(urlString: String, promise: Promise) {
        executor.execute {
            try {
                promise.resolve(httpGet(urlString, timeoutMs = 9000))
            } catch (e: Exception) {
                promise.reject("FETCH_ERR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun fetchCloudStreamRepo(repoUrl: String, promise: Promise) {
        executor.execute {
            try {
                val targetUrl = repoUrl.ifBlank { DEFAULT_CNC_REPO }
                val repoStr = httpGet(targetUrl, timeoutMs = 8000)
                val repoJson = JSONObject(repoStr)
                val pluginLists = repoJson.optJSONArray("pluginLists") ?: JSONArray()
                val combinedPlugins = JSONArray()
                for (i in 0 until pluginLists.length()) {
                    val listUrl = pluginLists.optString(i, "").trim()
                    if (listUrl.isEmpty()) continue
                    try {
                        val arr = JSONArray(httpGet(listUrl, timeoutMs = 8000))
                        for (j in 0 until arr.length()) combinedPlugins.put(arr.get(j))
                    } catch (_: Exception) {
                    }
                }
                repoCache[targetUrl] = Pair(System.currentTimeMillis(), combinedPlugins)

                val out = Arguments.createMap()
                out.putString("name", repoJson.optString("name", "CNCVerse"))
                out.putString("description", repoJson.optString("description", ""))
                out.putInt("manifestVersion", repoJson.optInt("manifestVersion", 1))
                out.putString("pluginsJson", combinedPlugins.toString())
                promise.resolve(out)
            } catch (e: Exception) {
                promise.reject("REPO_ERR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun resolveMovieStream(
        tmdbId: String,
        isTv: Boolean,
        season: Int,
        episode: Int,
        promise: Promise
    ) {
        val query = JSONObject().apply {
            put("tmdbId", tmdbId)
            put("mediaType", if (isTv) "tv" else "movie")
            put("season", season)
            put("episode", episode)
        }
        resolveAllMovieStreams(query.toString(), promise)
    }

    @ReactMethod
    fun resolveAllMovieStreams(queryJson: String, promise: Promise) {
        executor.execute {
            try {
                val q = JSONObject(queryJson)
                val repoUrlsFromQuery = jsonArrayToList(q.optJSONArray("repoUrls"))
                val activeRepos = (DEVELOPER_CLOUDSTREAM_REPOS + repoUrlsFromQuery).distinct()
                val title = q.optString("title", "").trim()
                val originalTitle = q.optString("originalTitle", "").trim()
                val year = q.optString("year", "").trim()
                val tmdbId = q.optString("tmdbId", "").trim()
                val imdbId = q.optString("imdbId", "").trim()
                val mediaType = q.optString("mediaType", "movie").trim().lowercase(Locale.ROOT)
                val isTv = mediaType == "tv" || mediaType == "series"
                val season = q.optInt("season", 1).coerceAtLeast(1)
                val episode = q.optInt("episode", 1).coerceAtLeast(1)

                val stremioUrls = jsonArrayToList(q.optJSONArray("stremioUrls"))
                val nuviaUrls = jsonArrayToList(q.optJSONArray("nuviaUrls"))

                // Sync & cache all 5 developer CloudStream repo manifests in parallel
                val pluginCountFuture = executor.submit(Callable { ensureAllRepoPlugins(activeRepos) })

                val tasks = mutableListOf<Pair<String, Callable<ProviderBundle>>>()

                // 1. PlavioHD Aggregator (Dexter/Cinejoy/Vidrock/MultiMovies/SpaceDom/NetMirror from plaviohd repo)
                tasks.add("PlavioHD Multi" to Callable {
                    resolvePlavioHd(isTv, imdbId, tmdbId, season, episode)
                })

                // 2. MovieBox (h5-api.aoneroom.com - 1080p/720p/480p/360p MP4 + Hindi/English + Captions)
                tasks.add("MovieBox" to Callable {
                    resolveMovieBox(title, originalTitle, year, isTv, season, episode)
                })

                // 3. CastleTV (CastleTvProvider - Multi-Audio HLS)
                tasks.add("CastleTV" to Callable {
                    resolveCastleTv(title, originalTitle, year, isTv, season, episode)
                })

                // 4. NetMirror (Netflix & Prime Video validated multi-audio/sub HLS)
                tasks.add("NetMirror" to Callable {
                    resolveNetMirror(title, isTv, season, episode)
                })

                // 5. 111477 Direct 4K/1080p Index (from Phisher repo)
                tasks.add("Direct 4K/HD Index" to Callable {
                    resolve111477(title, originalTitle, year, isTv, season, episode)
                })

                // 6. StreamFlix Mirrors
                tasks.add("StreamFlix" to Callable {
                    resolveStreamFlix(tmdbId, imdbId, title, year, isTv)
                })

                // 7. Extra Stremio/Nuvia JSONs if passed internally
                for (manifestOrBase in stremioUrls) {
                    tasks.add("Stremio ($manifestOrBase)" to Callable {
                        resolveStremioAddon(manifestOrBase, isTv, imdbId, tmdbId, season, episode)
                    })
                }
                for (nuviaUrl in nuviaUrls) {
                    tasks.add("Nuvia ($nuviaUrl)" to Callable {
                        resolveNuviaProvider(nuviaUrl, title, year, tmdbId, imdbId, isTv, season, episode)
                    })
                }

                // 8. OpenSubtitles v3
                if (imdbId.isNotEmpty()) {
                    tasks.add("OpenSubtitles" to Callable {
                        fetchOpenSubtitles(imdbId, isTv, season, episode)
                    })
                }

                val futures: List<Pair<String, Future<ProviderBundle>>> = tasks.map { (name, callable) ->
                    name to executor.submit(callable)
                }

                val allStreams = mutableListOf<ResolvedStream>()
                val allSubtitles = mutableListOf<ResolvedSubtitle>()
                val providerErrors = Arguments.createArray()
                val seenStreamUrls = HashSet<String>()
                val seenSubUrls = HashSet<String>()

                // Hard wall-clock deadline (11.5s) across all parallel providers so one slow host never stalls UI
                val deadlineMs = System.currentTimeMillis() + 11_500L
                for ((name, future) in futures) {
                    try {
                        val rem = (deadlineMs - System.currentTimeMillis()).coerceAtLeast(150L)
                        val bundle = future.get(rem, TimeUnit.MILLISECONDS)
                        for (s in bundle.streams) {
                            if (s.url.isNotBlank() && seenStreamUrls.add(s.url)) {
                                allStreams.add(s)
                            }
                        }
                        for (sub in bundle.subtitles) {
                            if (sub.url.isNotBlank() && seenSubUrls.add(sub.url)) {
                                allSubtitles.add(sub)
                            }
                        }
                        if (bundle.error != null && bundle.streams.isEmpty() && name != "OpenSubtitles") {
                            val errMap = Arguments.createMap()
                            errMap.putString("provider", name)
                            errMap.putString("message", bundle.error)
                            providerErrors.pushMap(errMap)
                        }
                    } catch (e: Exception) {
                        if (name != "OpenSubtitles") {
                            val errMap = Arguments.createMap()
                            errMap.putString("provider", name)
                            errMap.putString("message", e.message ?: "Timed out")
                            providerErrors.pushMap(errMap)
                        }
                    }
                }

                val pluginCount = try { pluginCountFuture.get(250, TimeUnit.MILLISECONDS) } catch (_: Exception) { 0 }

                // Sort combined streams highest quality first
                allStreams.sortWith(
                    compareByDescending<ResolvedStream> { qualityRank(it.quality) }
                        .thenBy { if (it.audioKind == "original") 0 else 1 }
                )

                val streamsArr: WritableArray = Arguments.createArray()
                for (s in allStreams) {
                    val m = Arguments.createMap()
                    m.putString("url", s.url)
                    m.putString("quality", s.quality)
                    m.putBoolean("isM3U8", s.isM3U8)
                    m.putString("format", s.format)
                    m.putString("audioKind", s.audioKind)
                    m.putString("audioLang", s.audioLang)
                    m.putString("serverName", s.serverName)
                    m.putString("provider", s.provider)
                    if (s.referer != null) m.putString("referer", s.referer)
                    if (s.headers.isNotEmpty()) {
                        val hMap = Arguments.createMap()
                        for ((k, v) in s.headers) hMap.putString(k, v)
                        m.putMap("headers", hMap)
                    }
                    streamsArr.pushMap(m)
                }

                val subsArr: WritableArray = Arguments.createArray()
                for (sub in allSubtitles) {
                    val m = Arguments.createMap()
                    m.putString("url", sub.url)
                    m.putString("lang", sub.lang)
                    m.putString("label", sub.label)
                    m.putBoolean("isDefault", sub.isDefault)
                    if (sub.referer != null) m.putString("referer", sub.referer)
                    subsArr.pushMap(m)
                }

                val result = Arguments.createMap()
                result.putBoolean("success", allStreams.isNotEmpty())
                result.putString("provider", "StreamX Multi-Provider Engine")
                result.putInt("pluginCount", pluginCount)
                result.putArray("sources", streamsArr)
                result.putArray("subtitles", subsArr)
                result.putArray("providerErrors", providerErrors)
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("RESOLVE_ERR", e.message, e)
            }
        }
    }

    // =========================================================================
    // 1. MOVIEBOX (h5-api.aoneroom.com + apig.inmoviebox.com)
    // =========================================================================
    private fun resolveMovieBox(
        title: String,
        originalTitle: String,
        year: String,
        isTv: Boolean,
        season: Int,
        episode: Int
    ): ProviderBundle {
        val bundle = ProviderBundle()
        if (title.isBlank()) return bundle
        try {
            val apiHost = "https://apig.inmoviebox.com"
            val guestToken = getMovieBoxGuestToken(apiHost) ?: return bundle.copy(error = "MovieBox: auth failed")

            val queryTitle = title.ifBlank { originalTitle }
            val searchUrl = "$apiHost/wefeed-mobile-bff/subject-api/search/v2"
            val reqBody = JSONObject().apply {
                put("keyword", queryTitle)
                put("page", 1)
                put("perPage", 12)
                put("subjectType", 0)
            }.toString()

            val searchHeaders = buildMovieBoxHeaders("POST", searchUrl, reqBody, guestToken)
            val srResp = JSONObject(httpPost(searchUrl, reqBody, searchHeaders, timeoutMs = 6500))
            val groups = srResp.optJSONObject("data")?.optJSONArray("results") ?: return bundle

            val targetType = if (isTv) 2 else 1
            data class MatchCandidate(
                val subjectId: String,
                val detailPath: String,
                val subjTitle: String,
                val corner: String,
                val score: Int
            )

            val matchedSubjects = mutableListOf<MatchCandidate>()
            for (g in 0 until groups.length()) {
                val grp = groups.optJSONObject(g) ?: continue
                val subjects = grp.optJSONArray("subjects") ?: continue
                for (i in 0 until subjects.length()) {
                    val s = subjects.optJSONObject(i) ?: continue
                    if (s.optInt("subjectType", 0) != targetType) continue
                    val sid = s.optString("subjectId", "").trim()
                    val sTitle = s.optString("title", "").trim()
                    val relYear = s.optString("releaseDate", "").take(4)
                    val detailUrl = s.optString("detailUrl", "")
                    val detailPath = detailUrl.substringAfter("/detail/", "")
                    val corner = s.optString("corner", "")
                    if (sid.isEmpty() || detailPath.isEmpty()) continue

                    val baseTitle = sTitle.replace(Regex("\\s*\\[[^\\]]+\\]"), "").replace(Regex("\\s+S\\d+$"), "").trim()
                    val score = scoreTitleMatch(queryTitle, baseTitle, year, relYear)
                    if (score >= 65) {
                        matchedSubjects.add(MatchCandidate(sid, detailPath, sTitle, corner, score))
                    }
                }
            }

            if (matchedSubjects.isEmpty()) {
                return bundle.copy(error = "MovieBox: no match for \"$title\"")
            }

            matchedSubjects.sortWith(compareByDescending<MatchCandidate> { it.score })
            val picked = mutableListOf<MatchCandidate>()
            matchedSubjects.firstOrNull { !it.subjTitle.contains("[") && it.corner.isEmpty() }?.let { picked.add(it) }
            matchedSubjects.firstOrNull { it.subjTitle.contains("Hindi", ignoreCase = true) || it.corner.equals("Hindi", ignoreCase = true) }?.let { cand ->
                if (picked.none { it.subjectId == cand.subjectId }) picked.add(cand)
            }
            if (picked.isEmpty()) picked.add(matchedSubjects.first())

            val seenSubs = HashSet<String>()
            val seParam = if (isTv) season else 0
            val epParam = if (isTv) episode else 0

            val playFutures = picked.map { cand ->
                executor.submit(Callable {
                    val playHost = "https://h5-api.aoneroom.com"
                    val playUrl = "$playHost/wefeed-h5api-bff/subject/play?subjectId=${cand.subjectId}&se=$seParam&ep=$epParam&detailPath=${cand.detailPath}"
                    val playHeaders = mapOf(
                        "Referer" to "$playHost/spa/videoPlayPage/movies/${cand.detailPath}?id=${cand.subjectId}&type=/movie/detail&lang=en",
                        "Origin" to playHost,
                        "x-client-info" to "{\"timezone\":\"Asia/Calcutta\"}",
                        "User-Agent" to DEFAULT_UA,
                        "Accept" to "application/json"
                    )
                    val pJson = JSONObject(httpGet(playUrl, playHeaders, timeoutMs = 6500))
                    cand to pJson
                })
            }

            for (pf in playFutures) {
                try {
                    val (cand, pJson) = pf.get(7, TimeUnit.SECONDS)
                    val dataObj = pJson.optJSONObject("data") ?: continue
                    val streamsArr = dataObj.optJSONArray("streams") ?: continue
                    val isDub = cand.corner.isNotEmpty() || cand.subjTitle.contains("[")
                    val langTag = if (cand.corner.isNotBlank()) cand.corner else "English"
                    val abbr = if (langTag.equals("Hindi", ignoreCase = true)) "hi" else "en"
                    var firstStreamId: String? = null

                    for (i in 0 until streamsArr.length()) {
                        val st = streamsArr.optJSONObject(i) ?: continue
                        val url = st.optString("url", "").trim()
                        if (!url.startsWith("http")) continue
                        if (firstStreamId == null) firstStreamId = st.optString("id", "")
                        val res = st.optString("resolutions", "720")
                        val qLabel = when {
                            res.contains("1080") -> "1080p"
                            res.contains("720") -> "720p"
                            res.contains("480") -> "480p"
                            res.contains("360") -> "360p"
                            else -> extractQuality(res)
                        }
                        val streamHeaders = mapOf(
                            "Referer" to "https://h5-api.aoneroom.com/",
                            "Origin" to "https://h5-api.aoneroom.com",
                            "User-Agent" to DEFAULT_UA
                        )
                        bundle.streams.add(
                            ResolvedStream(
                                url = url,
                                quality = qLabel,
                                isM3U8 = url.contains(".m3u8", ignoreCase = true),
                                format = if (url.contains(".m3u8", ignoreCase = true)) "hls" else "mp4",
                                audioKind = if (isDub) "dub" else "original",
                                audioLang = abbr,
                                serverName = "MovieBox ($langTag)",
                                provider = "MovieBox",
                                referer = "https://h5-api.aoneroom.com/",
                                headers = streamHeaders
                            )
                        )
                    }

                    // Fetch MovieBox SRT captions
                    if (!firstStreamId.isNullOrBlank() && seenSubs.isEmpty()) {
                        try {
                            val capUrl = "https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/caption?format=MP4&id=$firstStreamId&subjectId=${cand.subjectId}"
                            val capJson = JSONObject(
                                httpGet(
                                    capUrl,
                                    mapOf(
                                        "Referer" to "https://h5-api.aoneroom.com/",
                                        "x-client-info" to "{\"timezone\":\"Asia/Calcutta\"}",
                                        "User-Agent" to DEFAULT_UA
                                    ),
                                    timeoutMs = 5000
                                )
                            )
                            val captions = capJson.optJSONObject("data")?.optJSONArray("captions")
                            if (captions != null) {
                                for (k in 0 until captions.length()) {
                                    val cObj = captions.optJSONObject(k) ?: continue
                                    val cUrl = cObj.optString("url", "").trim()
                                    val cLang = cObj.optString("lan", "en")
                                    val cName = cObj.optString("lanName", cLang.uppercase(Locale.ROOT))
                                    if (cUrl.startsWith("http") && seenSubs.add(cUrl)) {
                                        bundle.subtitles.add(
                                            ResolvedSubtitle(
                                                url = cUrl,
                                                lang = cLang,
                                                label = "MovieBox • $cName",
                                                isDefault = cLang.startsWith("en", ignoreCase = true),
                                                referer = "https://h5-api.aoneroom.com/"
                                            )
                                        )
                                    }
                                }
                            }
                        } catch (_: Exception) {
                        }
                    }
                } catch (_: Exception) {
                }
            }
            return bundle
        } catch (e: Exception) {
            return bundle.copy(error = "MovieBox: ${e.message}")
        }
    }

    // =========================================================================
    // 1B. PLAVIOHD MULTI-SOURCE (hd.plavio.site - MultiMovies, NetMirror, Cinejoy, Vidrock, SpaceDom)
    // =========================================================================
    private fun resolvePlavioHd(
        isTv: Boolean,
        imdbId: String,
        tmdbId: String,
        season: Int,
        episode: Int
    ): ProviderBundle {
        val bundle = ProviderBundle()
        val idList = mutableListOf<String>()
        if (imdbId.isNotEmpty()) idList.add(if (isTv) "$imdbId:$season:$episode" else imdbId)
        if (tmdbId.isNotEmpty()) idList.add(if (isTv) "tmdb:$tmdbId:$season:$episode" else "tmdb:$tmdbId")
        if (idList.isEmpty()) return bundle

        val stremioType = if (isTv) "series" else "movie"
        val candidates = mutableListOf<ResolvedStream>()
        val seenUrls = HashSet<String>()

        for (sid in idList) {
            try {
                val endpoint = "https://hd.plavio.site/stream/$stremioType/$sid.json"
                val txt = httpGet(endpoint, timeoutMs = 6500)
                if (!txt.trimStart().startsWith("{")) continue
                val streams = JSONObject(txt).optJSONArray("streams") ?: continue

                for (i in 0 until streams.length()) {
                    val s = streams.optJSONObject(i) ?: continue
                    var rawUrl = s.optString("url", "").trim()
                    if (!rawUrl.startsWith("http")) continue

                    // Unwrap Plavio /extract/?index=0&url=<encoded_direct_link>
                    if (rawUrl.contains("/extract/") && rawUrl.contains("url=")) {
                        val extracted = Regex("[?&]url=([^&]+)").find(rawUrl)?.groupValues?.getOrNull(1)
                        if (!extracted.isNullOrBlank()) {
                            rawUrl = URLDecoder.decode(extracted, "UTF-8").trim()
                        }
                    }

                    if (!rawUrl.startsWith("http") ||
                        rawUrl.contains(".mpd", ignoreCase = true) ||
                        rawUrl.contains("lumenbox.top", ignoreCase = true) ||
                        !seenUrls.add(rawUrl)
                    ) {
                        continue
                    }

                    val name = s.optString("name", "").trim()
                    val titleLabel = s.optString("title", "").trim()
                    val fullLabel = "$name $titleLabel"
                    val quality = extractQuality(fullLabel)

                    // Identify sub-source cleanly (Cinejoy, MultiMovies, NetMirror, Vidrock, SpaceDom, etc.)
                    val sourceTag = when {
                        fullLabel.contains("MultiMovies", true) -> "MultiMovies"
                        fullLabel.contains("NetMirror", true) -> "NetMirror"
                        fullLabel.contains("Cinejoy", true) -> "Cinejoy"
                        fullLabel.contains("Cinezo", true) -> "Cinezo"
                        fullLabel.contains("Vidrock", true) -> "Vidrock"
                        fullLabel.contains("SpaceDom", true) -> "SpaceDom"
                        fullLabel.contains("Mapple", true) -> "Mapple"
                        fullLabel.contains("Dexter", true) -> "Dexter"
                        fullLabel.contains("MoviesHunt", true) -> "MoviesHunt"
                        else -> "PlavioHD"
                    }

                    val headersMap = mutableMapOf<String, String>()
                    val proxyHeaders = s.optJSONObject("behaviorHints")
                        ?.optJSONObject("proxyHeaders")
                        ?.optJSONObject("request")
                    if (proxyHeaders != null) {
                        val keys = proxyHeaders.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            val v = proxyHeaders.optString(k, "")
                            if (v.isNotEmpty()) headersMap[k] = v
                        }
                    }
                    if (!headersMap.containsKey("User-Agent")) {
                        headersMap["User-Agent"] = DEFAULT_UA
                    }

                    val isM3U8 = rawUrl.contains(".m3u8", ignoreCase = true)
                    val format = when {
                        isM3U8 -> "hls"
                        rawUrl.contains(".mkv", ignoreCase = true) -> "mkv"
                        else -> "mp4"
                    }

                    candidates.add(
                        ResolvedStream(
                            url = rawUrl,
                            quality = quality,
                            isM3U8 = isM3U8,
                            format = format,
                            audioKind = if (fullLabel.contains("Hindi", true)) "dub" else "original",
                            audioLang = if (fullLabel.contains("Hindi", true)) "hi" else "en",
                            serverName = "$sourceTag ($quality)",
                            provider = "PlavioHD",
                            referer = headersMap["Referer"] ?: headersMap["referer"],
                            headers = headersMap
                        )
                    )
                }
                if (candidates.isNotEmpty()) break
            } catch (_: Exception) {
            }
        }

        // Probe candidate streams in parallel (up to 14) so broken CDN mirrors are filtered out
        if (candidates.isNotEmpty()) {
            val topCands = candidates.take(14)
            val probeFutures = topCands.map { cand ->
                cand to executor.submit(Callable { probeStreamReachable(cand.url, cand.headers) })
            }
            for ((cand, pf) in probeFutures) {
                try {
                    if (pf.get(3, TimeUnit.SECONDS)) {
                        bundle.streams.add(cand)
                    }
                } catch (_: Exception) {
                }
            }
        }

        // Also check Plavio subtitles if IMDB present
        if (imdbId.isNotEmpty()) {
            try {
                val subId = if (isTv) "$imdbId:$season:$episode" else imdbId
                val subJson = JSONObject(httpGet("https://subs.plavio.site/subtitles/$stremioType/$subId.json", timeoutMs = 4000))
                val sArr = subJson.optJSONArray("subtitles")
                if (sArr != null) {
                    for (k in 0 until minOf(sArr.length(), 10)) {
                        val so = sArr.optJSONObject(k) ?: continue
                        val su = so.optString("url", "").trim()
                        val sl = so.optString("lang", "en")
                        if (su.startsWith("http")) {
                            bundle.subtitles.add(
                                ResolvedSubtitle(
                                    url = su,
                                    lang = sl,
                                    label = "Plavio • ${sl.uppercase(Locale.ROOT)}",
                                    isDefault = sl.startsWith("en", true)
                                )
                            )
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }

        return bundle
    }

    // =========================================================================
    // 1C. 111477 INDEX (a.111477.xyz direct MKV/MP4 HD & 4K from Phisher Repo)
    // =========================================================================
    private fun resolve111477(
        title: String,
        originalTitle: String,
        year: String,
        isTv: Boolean,
        season: Int,
        episode: Int
    ): ProviderBundle {
        val bundle = ProviderBundle()
        val queryTitle = title.ifBlank { originalTitle }
        if (queryTitle.isBlank()) return bundle
        try {
            val baseDir = if (isTv) "https://a.111477.xyz/tvs/" else "https://a.111477.xyz/movies/"
            val now = System.currentTimeMillis()
            val dirHtml = index111477Cache[baseDir]?.takeIf { now - it.first < 900_000L }?.second ?: run {
                val h = httpGet(baseDir, timeoutMs = 6000)
                index111477Cache[baseDir] = Pair(now, h)
                h
            }

            val hrefRegex = Regex("href=\"([^\"]+)\"", RegexOption.IGNORE_CASE)
            var bestFolderHref: String? = null
            var bestScore = -1
            for (m in hrefRegex.findAll(dirHtml)) {
                val href = m.groupValues[1]
                if (!href.contains(if (isTv) "/tvs/" else "/movies/") || href.endsWith("/movies/") || href.endsWith("/tvs/")) continue
                val decoded = try { URLDecoder.decode(href, "UTF-8") } catch (_: Exception) { href }
                val folderName = decoded.trimEnd('/').substringAfterLast('/')
                val folderYear = Regex("\\b(19\\d{2}|20\\d{2})\\b").find(folderName)?.groupValues?.getOrNull(1) ?: ""
                val cleanFolder = folderName.replace(Regex("\\((?:19|20)\\d{2}\\)"), "").trim()
                val score = scoreTitleMatch(queryTitle, cleanFolder, year, folderYear)
                if (score > bestScore) {
                    bestScore = score
                    bestFolderHref = href
                }
            }

            if (bestFolderHref == null || bestScore < 72) return bundle
            val folderUrl = if (bestFolderHref.startsWith("http")) bestFolderHref else "https://a.111477.xyz$bestFolderHref"

            var targetFilesHtml = httpGet(folderUrl, timeoutMs = 5000)
            var targetBaseUrl = folderUrl

            if (isTv) {
                val sPad = String.format(Locale.US, "%02d", season)
                var seasonHref: String? = null
                for (m in hrefRegex.findAll(targetFilesHtml)) {
                    val h = m.groupValues[1]
                    val dec = try { URLDecoder.decode(h, "UTF-8") } catch (_: Exception) { h }
                    if (dec.contains("Season $season", true) || dec.contains("Season $sPad", true) || dec.contains("/S$sPad", true)) {
                        seasonHref = h
                        break
                    }
                }
                if (seasonHref != null) {
                    targetBaseUrl = if (seasonHref.startsWith("http")) seasonHref else "https://a.111477.xyz$seasonHref"
                    targetFilesHtml = httpGet(targetBaseUrl, timeoutMs = 5000)
                }
            }

            val epPad = String.format(Locale.US, "%02d", episode)
            val sPad = String.format(Locale.US, "%02d", season)
            val epPattern = Regex("(?:s0?${season}e0?${episode}|s${sPad}e${epPad}|${season}x0?${episode})(?:[^0-9]|$)", RegexOption.IGNORE_CASE)

            var added = 0
            for (m in hrefRegex.findAll(targetFilesHtml)) {
                val href = m.groupValues[1]
                if (!href.endsWith(".mp4", true) && !href.endsWith(".mkv", true)) continue
                val decName = try { URLDecoder.decode(href.substringAfterLast('/'), "UTF-8") } catch (_: Exception) { href }
                if (isTv && !epPattern.containsMatchIn(decName)) continue

                val fileUrl = if (href.startsWith("http")) href else "https://a.111477.xyz$href"
                val q = extractQuality(decName)
                bundle.streams.add(
                    ResolvedStream(
                        url = fileUrl,
                        quality = q,
                        isM3U8 = false,
                        format = if (href.endsWith(".mkv", true)) "mkv" else "mp4",
                        audioKind = "original",
                        audioLang = "en",
                        serverName = "111477 Direct ($q)",
                        provider = "Phisher 111477",
                        headers = mapOf("User-Agent" to DEFAULT_UA)
                    )
                )
                added++
                if (added >= 4) break
            }
            return bundle
        } catch (_: Exception) {
            return bundle
        }
    }

    private fun getMovieBoxGuestToken(apiHost: String): String? {
        val now = System.currentTimeMillis()
        movieBoxTokenCache?.takeIf { now - it.first < 3_600_000L }?.let { return it.second }
        val tokUrl = "$apiHost/wefeed-mobile-bff/tab/ranking-list?tabId=0&categoryType=4516404531735022304&page=1&perPage=1"
        val headers = buildMovieBoxHeaders("GET", tokUrl, null, null, now)
        val conn = (URL(tokUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 6000
            readTimeout = 6000
            for ((k, v) in headers) setRequestProperty(k, v)
        }
        try {
            val code = conn.responseCode
            val xUser = conn.getHeaderField("x-user")
            if (code in 200..299 && !xUser.isNullOrBlank()) {
                val tok = JSONObject(xUser).optString("token", "")
                if (tok.isNotBlank()) {
                    movieBoxTokenCache = Pair(now, tok)
                    return tok
                }
            }
        } catch (_: Exception) {
        } finally {
            conn.disconnect()
        }
        return null
    }

    private fun buildMovieBoxHeaders(
        method: String,
        urlStr: String,
        body: String?,
        guestToken: String?,
        ts: Long = System.currentTimeMillis()
    ): Map<String, String> {
        val reversedTs = ts.toString().reversed()
        val xClientToken = "$ts,${md5Hex(reversedTs)}"

        val parsed = URI(urlStr)
        val path = parsed.path ?: ""
        val rawQuery = parsed.rawQuery ?: ""
        val canonicalUrl = if (rawQuery.isNotEmpty()) {
            val paramsMap = rawQuery.split("&")
                .filter { it.contains("=") }
                .groupBy({ it.substringBefore("=") }, { it.substringAfter("=") })
            val sortedQ = paramsMap.keys.sorted().joinToString("&") { k ->
                paramsMap[k]!!.joinToString("&") { v -> "$k=$v" }
            }
            "$path?$sortedQ"
        } else {
            path
        }

        val bodyBytes = body?.toByteArray(StandardCharsets.UTF_8)
        val bodyLen = bodyBytes?.size?.toString() ?: ""
        val bodyHash = if (bodyBytes != null) {
            val trimmed = if (bodyBytes.size > 102400) bodyBytes.copyOfRange(0, 102400) else bodyBytes
            md5BytesHex(trimmed)
        } else {
            ""
        }

        val canonical = "${method.uppercase(Locale.ROOT)}\napplication/json\napplication/json\n$bodyLen\n$ts\n$bodyHash\n$canonicalUrl"
        val secretB64 = String(
            Base64.getDecoder().decode("NzZpUmwwN3MweFNOOWpxbUVXQXQ3OUVCSlp1bElRSXNWNjRGWnIyTw=="),
            StandardCharsets.UTF_8
        )
        val secretBytes = Base64.getDecoder().decode(secretB64)
        val mac = Mac.getInstance("HmacMD5")
        mac.init(SecretKeySpec(secretBytes, "HmacMD5"))
        val sig = Base64.getEncoder().encodeToString(mac.doFinal(canonical.toByteArray(StandardCharsets.UTF_8)))
        val xTrSignature = "$ts|2|$sig"

        val headers = HashMap<String, String>()
        headers["user-agent"] =
            "com.community.mbox.in/50020042 (Linux; U; Android 16; en_IN; sdk_gphone64_x86_64; Build/BP22.250325.006; Cronet/133.0.6876.3)"
        headers["accept"] = "application/json"
        headers["content-type"] = "application/json"
        headers["x-client-token"] = xClientToken
        headers["x-tr-signature"] = xTrSignature
        headers["x-client-info"] =
            "{\"package_name\":\"com.community.mbox.in\",\"version_name\":\"3.0.03.0529.03\",\"version_code\":50020042,\"os\":\"android\",\"os_version\":\"16\",\"device_id\":\"1234567890abcdef1234567890abcdef\",\"install_store\":\"ps\",\"gaid\":\"d7578036d13336cc\",\"brand\":\"google\",\"model\":\"SM-S918B\",\"system_language\":\"en\",\"net\":\"NETWORK_WIFI\",\"region\":\"IN\",\"timezone\":\"Asia/Calcutta\",\"sp_code\":\"\"}"
        headers["x-client-status"] = "0"
        if (!guestToken.isNullOrBlank()) {
            headers["authorization"] = "Bearer $guestToken"
        }
        return headers
    }

    // =========================================================================
    // 2. CASTLE TV (CNCVerse CastleTvProvider native Kotlin port)
    // =========================================================================
    private fun resolveCastleTv(
        title: String,
        originalTitle: String,
        year: String,
        isTv: Boolean,
        season: Int,
        episode: Int
    ): ProviderBundle {
        val bundle = ProviderBundle()
        if (title.isBlank()) return bundle
        try {
            val baseUrl = "https://api.hlowb.com"
            val keyRespStr = httpGet(
                "$baseUrl/v0.1/system/getSecurityKey/1?channel=IndiaA&clientType=1&lang=en-US",
                timeoutMs = 6000
            )
            val apiKeyB64 = JSONObject(keyRespStr).optString("data", "")
            if (apiKeyB64.isBlank()) {
                return bundle.copy(error = "CastleTV: empty security key")
            }

            val candidates = listOf(title, originalTitle).filter { it.isNotBlank() }.distinct()
            var selectedMovieId: Long? = null
            var bestScore = -1

            for (queryTitle in candidates) {
                val searchUrl =
                    "$baseUrl/film-api/v1.1.0/movie/searchByKeyword?channel=IndiaA&clientType=1&keyword=${
                        URLEncoder.encode(queryTitle, "UTF-8")
                    }&lang=en-US&mode=1&packageName=com.external.castle&page=1&size=15"
                val srEnc = httpGet(searchUrl, timeoutMs = 6000)
                val srPlain = decryptCastle(srEnc, apiKeyB64) ?: continue
                val rows = JSONObject(srPlain).optJSONObject("data")?.optJSONArray("rows") ?: continue
                for (i in 0 until rows.length()) {
                    val row = rows.optJSONObject(i) ?: continue
                    val id = row.optLong("id", -1L)
                    if (id <= 0) continue
                    val rowTitle = row.optString("title", "")
                    val score = scoreTitleMatch(title, rowTitle, year, row.optString("year", ""))
                    if (score > bestScore) {
                        bestScore = score
                        selectedMovieId = id
                    }
                }
                if (bestScore >= 80) break
            }

            if (selectedMovieId == null || bestScore < 30) {
                return bundle.copy(error = "CastleTV: no match for \"$title\"")
            }

            var detailsData = fetchCastleDetails(baseUrl, selectedMovieId, apiKeyB64) ?: return bundle

            if (isTv) {
                val seasonsArr = detailsData.optJSONArray("seasons")
                if (seasonsArr != null) {
                    for (i in 0 until seasonsArr.length()) {
                        val sObj = seasonsArr.optJSONObject(i) ?: continue
                        if (sObj.optInt("number", -1) == season) {
                            val sMovieId = sObj.optLong("movieId", -1L)
                            if (sMovieId > 0 && sMovieId != selectedMovieId) {
                                selectedMovieId = sMovieId
                                detailsData = fetchCastleDetails(baseUrl, sMovieId, apiKeyB64) ?: detailsData
                            }
                            break
                        }
                    }
                }
            }

            val eps = detailsData.optJSONArray("episodes")
            if (eps == null || eps.length() == 0) {
                return bundle.copy(error = "CastleTV: no episodes found")
            }

            var targetEp = eps.optJSONObject(0)
            if (isTv) {
                for (i in 0 until eps.length()) {
                    val epObj = eps.optJSONObject(i) ?: continue
                    if (epObj.optInt("number", i + 1) == episode) {
                        targetEp = epObj
                        break
                    }
                }
                if (targetEp == eps.optJSONObject(0) && episode in 1..eps.length()) {
                    targetEp = eps.optJSONObject(episode - 1) ?: targetEp
                }
            }

            val epId = targetEp?.optLong("id", -1L) ?: -1L
            if (epId <= 0) return bundle.copy(error = "CastleTV: invalid episode ID")

            val tracksArr = targetEp?.optJSONArray("tracks")
            data class TrackSpec(val langId: Int?, val langName: String, val abbr: String, val isDef: Boolean)
            val tracks = mutableListOf<TrackSpec>()
            if (tracksArr != null && tracksArr.length() > 0) {
                for (i in 0 until tracksArr.length()) {
                    val t = tracksArr.optJSONObject(i) ?: continue
                    val lId = if (t.has("languageId") && !t.isNull("languageId")) t.optInt("languageId") else null
                    val lName = t.optString("languageName", t.optString("abbreviate", "Original"))
                    val abbr = t.optString("abbreviate", "en")
                    tracks.add(TrackSpec(lId, lName, abbr, t.optBoolean("isDefault", i == 0)))
                }
            } else {
                tracks.add(TrackSpec(null, "Original", "en", true))
            }

            val pickedTracks = tracks.take(4)
            val seenSubUrls = HashSet<String>()

            val calls = mutableListOf<Future<Pair<TrackSpec, JSONObject?>>>()
            for (tr in pickedTracks) {
                for (res in listOf(2, 1)) {
                    calls.add(executor.submit(Callable {
                        tr to fetchCastleVideo2(baseUrl, selectedMovieId!!, epId, tr.langId, res, apiKeyB64)
                    }))
                }
            }

            var tested1080 = false
            for (f in calls) {
                try {
                    val (tr, vData) = f.get(6, TimeUnit.SECONDS) ?: continue
                    if (vData == null) continue
                    val videoUrl = vData.optString("videoUrl", "").trim()
                    if (videoUrl.isNotEmpty() && videoUrl.startsWith("http")) {
                        val resTag = if (videoUrl.contains("/480") || videoUrl.contains("_480")) "480p"
                        else if (videoUrl.contains("/1080") || videoUrl.contains("_1080")) "1080p"
                        else "720p"

                        val isM3U8 = videoUrl.contains(".m3u8", ignoreCase = true)
                        val isOrig = tr.isDef || tr.langName.equals("English", ignoreCase = true)
                        bundle.streams.add(
                            ResolvedStream(
                                url = videoUrl,
                                quality = resTag,
                                isM3U8 = isM3U8,
                                format = if (isM3U8) "hls" else "mp4",
                                audioKind = if (isOrig) "original" else "dub",
                                audioLang = tr.abbr.ifBlank { tr.langName },
                                serverName = "CastleTV (${tr.langName})",
                                provider = "CNCVerse CastleTV"
                            )
                        )

                        if (!tested1080 && resTag == "720p") {
                            tested1080 = true
                            try {
                                val authFree = videoUrl.substringBefore("?")
                                    .replaceFirst(Regex("^(https?://)img1\\."), "$1img.")
                                val dir = authFree.substringBeforeLast('/')
                                val m = Regex("^(.*/(?:hls|hls_mps)/[^/]+)/\\d+$").find(dir)
                                val cand1080 = if (m != null) "${m.groupValues[1]}/1080/index.m3u8" else null
                                if (cand1080 != null) {
                                    val probe = httpGet(cand1080, timeoutMs = 2000)
                                    if (probe.contains("#EXTINF") || probe.contains("#EXT-X-STREAM-INF")) {
                                        bundle.streams.add(
                                            ResolvedStream(
                                                url = cand1080,
                                                quality = "1080p",
                                                isM3U8 = true,
                                                format = "hls",
                                                audioKind = if (isOrig) "original" else "dub",
                                                audioLang = tr.abbr.ifBlank { tr.langName },
                                                serverName = "CastleTV Direct FHD (${tr.langName})",
                                                provider = "CNCVerse CastleTV"
                                            )
                                        )
                                    }
                                }
                            } catch (_: Exception) {
                            }
                        }
                    }

                    val subsArr = vData.optJSONArray("subtitles")
                    if (subsArr != null) {
                        for (j in 0 until subsArr.length()) {
                            val subObj = subsArr.optJSONObject(j) ?: continue
                            val sUrl = subObj.optString("url", subObj.optString("file", "")).trim()
                            if (sUrl.startsWith("http") && seenSubUrls.add(sUrl)) {
                                val sLang = subObj.optString("lang", subObj.optString("abbreviate", "en"))
                                val sLabel = subObj.optString("language", subObj.optString("title", sLang))
                                bundle.subtitles.add(
                                    ResolvedSubtitle(
                                        url = sUrl,
                                        lang = sLang,
                                        label = sLabel,
                                        isDefault = sLang.equals("en", ignoreCase = true)
                                    )
                                )
                            }
                        }
                    }
                } catch (_: Exception) {
                }
            }
            return bundle
        } catch (e: Exception) {
            return bundle.copy(error = "CastleTV: ${e.message}")
        }
    }

    private fun fetchCastleDetails(baseUrl: String, movieId: Long, apiKeyB64: String): JSONObject? {
        val url =
            "$baseUrl/film-api/v1.9.9/movie?channel=IndiaA&clientType=1&lang=en-US&movieId=$movieId&packageName=com.external.castle"
        val enc = httpGet(url, timeoutMs = 6000)
        val plain = decryptCastle(enc, apiKeyB64) ?: return null
        return JSONObject(plain).optJSONObject("data")
    }

    private fun fetchCastleVideo2(
        baseUrl: String,
        movieId: Long,
        episodeId: Long,
        langId: Int?,
        resolution: Int,
        apiKeyB64: String
    ): JSONObject? {
        return try {
            val url =
                "$baseUrl/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=com.external.castle&channel=IndiaA&lang=en-US"
            val payload = JSONObject().apply {
                put("mode", "1")
                put("appMarket", "GuanWang")
                put("clientType", "1")
                put("woolUser", "false")
                put("apkSignKey", "ED0955EB04E67A1D9F3305B95454FED485261475")
                put("androidVersion", "13")
                if (langId != null) put("languageId", langId.toString())
                put("movieId", movieId.toString())
                put("episodeId", episodeId.toString())
                put("isNewUser", "true")
                put("resolution", resolution.toString())
                put("packageName", "com.external.castle")
            }
            val enc = httpPost(url, payload.toString(), mapOf("Content-Type" to "application/json; charset=utf-8"), timeoutMs = 6000)
            val plain = decryptCastle(enc, apiKeyB64) ?: return null
            val root = JSONObject(plain)
            if (root.optInt("code", 0) != 200) return null
            root.optJSONObject("data")
        } catch (_: Exception) {
            null
        }
    }

    private fun decryptCastle(encryptedB64: String, apiKeyB64: String): String? {
        return try {
            val apiBytes = Base64.getDecoder().decode(apiKeyB64.trim())
            val suffix = "T!BgJB".toByteArray(StandardCharsets.US_ASCII)
            val combined = ByteArray(apiBytes.size + suffix.size)
            System.arraycopy(apiBytes, 0, combined, 0, apiBytes.size)
            System.arraycopy(suffix, 0, combined, apiBytes.size, suffix.size)
            val aesKey = ByteArray(16)
            System.arraycopy(combined, 0, aesKey, 0, minOf(combined.size, 16))

            val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(aesKey, "AES"), IvParameterSpec(aesKey))
            val encrypted = Base64.getDecoder().decode(encryptedB64.trim())
            String(cipher.doFinal(encrypted), StandardCharsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    // =========================================================================
    // 3. STREAMFLIX (CNCVerse StreamFlixProvider native Kotlin port)
    // =========================================================================
    private fun resolveStreamFlix(
        tmdbId: String,
        imdbId: String,
        title: String,
        year: String,
        isTv: Boolean
    ): ProviderBundle {
        val bundle = ProviderBundle()
        try {
            val now = System.currentTimeMillis()
            val cfg = streamFlixConfigCache?.takeIf { now - it.first < 900_000L }?.second ?: run {
                val json = JSONObject(httpGet("https://api.streamflix.app/config/config-streamflixapp.json", timeoutMs = 5000))
                streamFlixConfigCache = Pair(now, json)
                json
            }

            val dataArr = streamFlixDataCache?.takeIf { now - it.first < 900_000L }?.second ?: run {
                val root = JSONObject(httpGet("https://api.streamflix.app/data.json", timeoutMs = 7000))
                val arr = root.optJSONArray("data") ?: JSONArray()
                streamFlixDataCache = Pair(now, arr)
                arr
            }

            var matched: JSONObject? = null
            var bestScore = -1
            for (i in 0 until dataArr.length()) {
                val item = dataArr.optJSONObject(i) ?: continue
                if (item.optBoolean("isTV", false) != isTv) continue
                val itemTmdb = item.optString("tmdb", "").trim()
                val itemImdb = item.optString("movieimdb", "")
                val itemName = item.optString("moviename", "")
                val itemYear = item.optString("movieyear", "")

                if (tmdbId.isNotEmpty() && itemTmdb == tmdbId) {
                    matched = item
                    bestScore = 100
                    break
                }
                if (imdbId.isNotEmpty() && itemImdb.contains(imdbId, ignoreCase = true)) {
                    matched = item
                    bestScore = 99
                    break
                }
                val s = scoreTitleMatch(title, itemName, year, itemYear)
                if (s > bestScore) {
                    bestScore = s
                    matched = item
                }
            }

            if (matched == null || bestScore < 65) return bundle
            val bases = if (isTv) cfg.optJSONArray("tv") else cfg.optJSONArray("movies")
            if (bases == null || bases.length() == 0) return bundle

            if (!isTv) {
                val movieLink = matched.optString("movielink", "").trim().trimStart('/')
                if (movieLink.isEmpty()) return bundle
                for (i in 0 until minOf(bases.length(), 3)) {
                    val base = bases.optString(i, "").trim().trimEnd('/')
                    if (base.isEmpty() || base.contains("example.com")) continue
                    val fullUrl = "$base/$movieLink"
                    if (probeUrlReachable(fullUrl)) {
                        bundle.streams.add(
                            ResolvedStream(
                                url = fullUrl,
                                quality = "720p",
                                isM3U8 = fullUrl.contains(".m3u8"),
                                format = if (fullUrl.contains(".m3u8")) "hls" else "mp4",
                                audioKind = "original",
                                audioLang = matched.optString("movietype", "en"),
                                serverName = "StreamFlix Mirror ${i + 1}",
                                provider = "CNCVerse StreamFlix",
                                referer = "https://api.streamflix.app"
                            )
                        )
                    }
                }
            }
            return bundle
        } catch (_: Exception) {
            return bundle
        }
    }

    // =========================================================================
    // 4. NETMIRROR (Multi-OTT Netflix/Prime validated HLS from CNCVerse/PlavioHD)
    // =========================================================================
    private fun resolveNetMirror(
        title: String,
        isTv: Boolean,
        season: Int,
        episode: Int
    ): ProviderBundle {
        val bundle = ProviderBundle()
        if (title.isBlank()) return bundle
        try {
            val apiBase = resolveNewTvApiBase() ?: return bundle
            val otpHeaders = mapOf(
                "Accept" to "application/json, text/plain, */*",
                "otp" to "111111",
                "User-Agent" to "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0 /OS.Gatu v1.0"
            )
            val otpJson = JSONObject(httpGet("$apiBase/newtv/otp.php", otpHeaders, timeoutMs = 4500))
            val token = otpJson.optString("usertoken", "")
            if (token.isBlank()) return bundle

            for (ott in listOf("nf", "pv")) {
                try {
                    val hdr = mapOf(
                        "X-Requested-With" to "NetmirrorNewTV v1.0",
                        "Ott" to ott,
                        "Usertoken" to token,
                        "User-Agent" to "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0 /OS.GatuNewTV v1.0",
                        "Accept" to "application/json, text/plain, */*"
                    )

                    val searchJson = JSONObject(
                        httpGet("$apiBase/newtv/search.php?s=${URLEncoder.encode(title, "UTF-8")}", hdr, timeoutMs = 4500)
                    )
                    val results = searchJson.optJSONArray("searchResult") ?: continue
                    var bestId: String? = null
                    var bestScore = -1
                    for (i in 0 until results.length()) {
                        val r = results.optJSONObject(i) ?: continue
                        val id = r.optString("id", "")
                        val t = r.optString("t", "")
                        val s = scoreTitleMatch(title, t, "", "")
                        if (id.isNotEmpty() && s > bestScore) {
                            bestScore = s
                            bestId = id
                        }
                    }
                    if (bestId == null || bestScore < 65) continue

                    var targetId = bestId
                    if (isTv) {
                        val postJson = JSONObject(httpGet("$apiBase/newtv/post.php?id=$bestId", hdr, timeoutMs = 4500))
                        val seasons = postJson.optJSONArray("season")
                        var seasonId: String? = null
                        if (seasons != null) {
                            for (i in 0 until seasons.length()) {
                                val sObj = seasons.optJSONObject(i) ?: continue
                                val label = sObj.optString("s", "")
                                if (label.contains("Season $season", ignoreCase = true) || label == season.toString() || i + 1 == season) {
                                    seasonId = sObj.optString("id", "")
                                    if (label.contains("Season $season", ignoreCase = true) || label == season.toString()) break
                                }
                            }
                        }
                        val epsArr = if (!seasonId.isNullOrBlank()) {
                            JSONObject(httpGet("$apiBase/newtv/episodes.php?s=$seasonId&series=$bestId&page=1", hdr, timeoutMs = 4500))
                                .optJSONArray("episodes")
                        } else {
                            postJson.optJSONArray("episodes")
                        }
                        if (epsArr != null && epsArr.length() > 0) {
                            var foundEpId: String? = null
                            for (i in 0 until epsArr.length()) {
                                val eObj = epsArr.optJSONObject(i) ?: continue
                                val epNum = eObj.optString("ep", "").replace(Regex("[^0-9]"), "")
                                if (epNum == episode.toString()) {
                                    foundEpId = eObj.optString("id", "")
                                    break
                                }
                            }
                            if (!foundEpId.isNullOrBlank()) targetId = foundEpId
                        }
                    }

                    val playerJson = JSONObject(httpGet("$apiBase/newtv/player.php?id=$targetId", hdr, timeoutMs = 4500))
                    val videoLink = playerJson.optString("video_link", "").trim()
                    val ref = playerJson.optString("referer", apiBase).ifBlank { apiBase }
                    if (videoLink.startsWith("http")) {
                        val m3u8Preview = httpGet(videoLink, mapOf("Referer" to ref, "User-Agent" to DEFAULT_UA), timeoutMs = 4500)
                        val hasValidStreams = (m3u8Preview.contains("#EXT-X-STREAM-INF") || m3u8Preview.contains("#EXTINF")) &&
                            !m3u8Preview.contains("https:///")
                        if (hasValidStreams) {
                            val tag = if (ott == "pv") "Prime" else "Netflix"
                            bundle.streams.add(
                                ResolvedStream(
                                    url = videoLink,
                                    quality = "Auto (HLS)",
                                    isM3U8 = true,
                                    format = "hls",
                                    audioKind = "original",
                                    audioLang = "Multi",
                                    serverName = "NetMirror ($tag)",
                                    provider = "NetMirror",
                                    referer = ref,
                                    headers = mapOf("Referer" to ref, "User-Agent" to DEFAULT_UA)
                                )
                            )
                        }
                    }
                } catch (_: Exception) {
                }
            }
            return bundle
        } catch (_: Exception) {
            return bundle
        }
    }

    private fun resolveNewTvApiBase(): String? {
        val now = System.currentTimeMillis()
        newTvBaseCache?.takeIf { now - it.first < 3_600_000L }?.let { return it.second }
        val encodedDomains = listOf(
            "aHR0cHM6Ly9tb2JpbGVkZXRlY3RzLmNvbQ==",
            "aHR0cHM6Ly9tb2JpZGV0ZWN0LmNj",
            "aHR0cHM6Ly9tb2JpbGVkZXRlY3QuYXBw",
            "aHR0cHM6Ly9tb2JpZGV0ZWN0LmFydA=="
        )
        for (enc in encodedDomains) {
            try {
                val base = String(Base64.getDecoder().decode(enc), StandardCharsets.UTF_8).trimEnd('/')
                val txt = httpGet(
                    "$base/checknewtv.php",
                    mapOf(
                        "X-Requested-With" to "NetmirrorNewTV v1.0",
                        "User-Agent" to "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0 /OS.GatuNewTV v1.0"
                    ),
                    timeoutMs = 3500
                )
                val hash = JSONObject(txt).optString("token_hash", "")
                if (hash.isNotBlank()) {
                    val decoded = String(Base64.getDecoder().decode(hash), StandardCharsets.UTF_8).trimEnd('/')
                    if (decoded.startsWith("http")) {
                        newTvBaseCache = Pair(now, decoded)
                        return decoded
                    }
                }
            } catch (_: Exception) {
            }
        }
        return null
    }

    // =========================================================================
    // 5. STREMIO RAW JSON ADDON RESOLVER
    // =========================================================================
    private fun resolveStremioAddon(
        manifestOrBase: String,
        isTv: Boolean,
        imdbId: String,
        tmdbId: String,
        season: Int,
        episode: Int
    ): ProviderBundle {
        val bundle = ProviderBundle()
        val raw = manifestOrBase.trim()
        if (raw.isEmpty() || raw.contains("cinemeta", ignoreCase = true)) return bundle
        try {
            val baseUrl = raw.removeSuffix("/manifest.json").trimEnd('/')
            var addonName = URL(baseUrl).host
            try {
                val manifestTxt = httpGet("$baseUrl/manifest.json", timeoutMs = 4500)
                if (manifestTxt.trimStart().startsWith("{")) {
                    addonName = JSONObject(manifestTxt).optString("name", addonName)
                }
            } catch (_: Exception) {
            }

            val stremioType = if (isTv) "series" else "movie"
            val idCandidates = mutableListOf<String>()
            if (imdbId.isNotEmpty()) idCandidates.add(if (isTv) "$imdbId:$season:$episode" else imdbId)
            if (tmdbId.isNotEmpty()) idCandidates.add(if (isTv) "tmdb:$tmdbId:$season:$episode" else "tmdb:$tmdbId")

            for (streamId in idCandidates) {
                val endpoint = "$baseUrl/stream/$stremioType/$streamId.json"
                val respTxt = try { httpGet(endpoint, timeoutMs = 7000) } catch (_: Exception) { continue }
                if (!respTxt.trimStart().startsWith("{")) continue
                val data = JSONObject(respTxt)
                val streams = data.optJSONArray("streams") ?: continue
                for (i in 0 until streams.length()) {
                    val s = streams.optJSONObject(i) ?: continue
                    val streamUrl = s.optString("url", "").trim()
                    if (!streamUrl.startsWith("http")) continue

                    val label = s.optString("title", s.optString("description", s.optString("name", "")))
                    val quality = extractQuality(label)
                    val isM3U8 = streamUrl.contains(".m3u8", ignoreCase = true) || label.contains("hls", ignoreCase = true)

                    val headersMap = mutableMapOf<String, String>()
                    val proxyHeaders = s.optJSONObject("behaviorHints")?.optJSONObject("proxyHeaders")?.optJSONObject("request")
                    if (proxyHeaders != null) {
                        val keys = proxyHeaders.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            headersMap[k] = proxyHeaders.optString(k, "")
                        }
                    }

                    bundle.streams.add(
                        ResolvedStream(
                            url = streamUrl,
                            quality = quality,
                            isM3U8 = isM3U8,
                            format = if (isM3U8) "hls" else "mp4",
                            audioKind = "original",
                            audioLang = "en",
                            serverName = "$addonName • ${s.optString("name", quality)}",
                            provider = "Stremio",
                            referer = headersMap["Referer"] ?: headersMap["referer"],
                            headers = headersMap
                        )
                    )
                }
                if (bundle.streams.isNotEmpty()) break
            }
            return bundle
        } catch (e: Exception) {
            return bundle.copy(error = "Stremio: ${e.message}")
        }
    }

    // =========================================================================
    // 6. NUVIA RAW JSON PROVIDER RESOLVER
    // =========================================================================
    private fun resolveNuviaProvider(
        providerUrl: String,
        title: String,
        year: String,
        tmdbId: String,
        imdbId: String,
        isTv: Boolean,
        season: Int,
        episode: Int
    ): ProviderBundle {
        val bundle = ProviderBundle()
        val rawUrl = providerUrl.trim()
        if (rawUrl.isEmpty()) return bundle
        try {
            val host = try { URL(rawUrl).host } catch (_: Exception) { "Nuvia" }
            if (rawUrl.endsWith("/manifest.json")) {
                return resolveStremioAddon(rawUrl, isTv, imdbId, tmdbId, season, episode).also { b ->
                    for (idx in b.streams.indices) b.streams[idx] = b.streams[idx].copy(provider = "Nuvia")
                }
            }

            val sep = if (rawUrl.contains("?")) "&" else "?"
            val mediaType = if (isTv) "tv" else "movie"
            val queryUrl = buildString {
                append(rawUrl).append(sep)
                append("title=").append(URLEncoder.encode(title, "UTF-8"))
                append("&year=").append(URLEncoder.encode(year, "UTF-8"))
                append("&tmdbId=").append(URLEncoder.encode(tmdbId, "UTF-8"))
                append("&imdbId=").append(URLEncoder.encode(imdbId, "UTF-8"))
                append("&type=").append(mediaType)
                append("&season=").append(season)
                append("&episode=").append(episode)
            }

            val respTxt = httpGet(queryUrl, timeoutMs = 8000)
            if (!respTxt.trimStart().startsWith("{")) return bundle.copy(error = "Nuvia ($host): non-JSON response")
            val json = JSONObject(respTxt)
            val arr = json.optJSONArray("sources") ?: json.optJSONArray("streams") ?: json.optJSONArray("urls")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val s = arr.optJSONObject(i) ?: continue
                    val streamUrl = s.optString("url", s.optString("file", "")).trim()
                    if (!streamUrl.startsWith("http")) continue
                    val headersMap = mutableMapOf<String, String>()
                    s.optJSONObject("headers")?.let { hObj ->
                        val keys = hObj.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            headersMap[k] = hObj.optString(k, "")
                        }
                    }
                    val quality = s.optString("quality", extractQuality(streamUrl))
                    val isM3U8 = streamUrl.contains(".m3u8", ignoreCase = true)
                    bundle.streams.add(
                        ResolvedStream(
                            url = streamUrl,
                            quality = quality,
                            isM3U8 = isM3U8,
                            format = if (isM3U8) "hls" else "mp4",
                            audioKind = "original",
                            audioLang = s.optString("lang", "en"),
                            serverName = "Nuvia • ${s.optString("server", s.optString("name", host))}",
                            provider = "Nuvia",
                            referer = headersMap["Referer"] ?: headersMap["referer"],
                            headers = headersMap
                        )
                    )
                }
            }
            return bundle
        } catch (e: Exception) {
            return bundle.copy(error = "Nuvia: ${e.message}")
        }
    }

    // =========================================================================
    // 7. OPENSUBTITLES V3
    // =========================================================================
    private fun fetchOpenSubtitles(
        imdbId: String,
        isTv: Boolean,
        season: Int,
        episode: Int
    ): ProviderBundle {
        val bundle = ProviderBundle()
        try {
            val type = if (isTv) "series" else "movie"
            val id = if (isTv) "$imdbId:$season:$episode" else imdbId
            val resp = httpGet("https://opensubtitles-v3.strem.io/subtitles/$type/$id.json", timeoutMs = 5500)
            val arr = JSONObject(resp).optJSONArray("subtitles") ?: return bundle
            val priorityLangs = setOf("eng", "en", "hin", "hi", "spa", "es", "jpn", "ja", "tam", "tel", "kor")
            val langCount = HashMap<String, Int>()
            for (i in 0 until arr.length()) {
                val s = arr.optJSONObject(i) ?: continue
                val url = s.optString("url", "").trim()
                val lang = s.optString("lang", "en").lowercase(Locale.ROOT)
                if (!url.startsWith("http")) continue
                if (!priorityLangs.contains(lang) && bundle.subtitles.size > 12) continue
                val c = langCount.getOrDefault(lang, 0)
                if (c >= 3) continue
                langCount[lang] = c + 1
                val fileName = s.optString("subtitleFileName", "").take(28)
                val label = if (fileName.isNotEmpty()) "${lang.uppercase(Locale.ROOT)} • $fileName" else lang.uppercase(Locale.ROOT)
                bundle.subtitles.add(
                    ResolvedSubtitle(
                        url = url,
                        lang = lang,
                        label = label,
                        isDefault = (lang == "eng" || lang == "en") && c == 0
                    )
                )
                if (bundle.subtitles.size >= 16) break
            }
        } catch (_: Exception) {
        }
        return bundle
    }

    // =========================================================================
    // HELPERS
    // =========================================================================
    private fun ensureAllRepoPlugins(repoUrls: List<String>): Int {
        var count = 0
        val futures = repoUrls.map { url ->
            executor.submit(Callable { ensureRepoPlugins(url).length() })
        }
        for (f in futures) {
            try {
                count += f.get(4500, TimeUnit.MILLISECONDS)
            } catch (_: Exception) {
            }
        }
        return count
    }

    private fun probeStreamReachable(
        urlString: String,
        headers: Map<String, String> = emptyMap()
    ): Boolean {
        return try {
            val isPlaylist = urlString.contains(".m3u8", ignoreCase = true)
            val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 2500
                readTimeout = 2500
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", headers["User-Agent"] ?: headers["user-agent"] ?: DEFAULT_UA)
                for ((k, v) in headers) {
                    if (!k.equals("User-Agent", true)) setRequestProperty(k, v)
                }
                if (!isPlaylist) setRequestProperty("Range", "bytes=0-128")
            }
            val code = conn.responseCode
            val ok = if (isPlaylist && code in 200..299) {
                val snippet = BufferedReader(InputStreamReader(conn.inputStream, StandardCharsets.UTF_8))
                    .use { r ->
                        val buf = CharArray(512)
                        val n = r.read(buf)
                        if (n > 0) String(buf, 0, n) else ""
                    }
                snippet.contains("#EXTM3U")
            } else {
                code in 200..399
            }
            conn.disconnect()
            ok
        } catch (_: Exception) {
            false
        }
    }

    private fun ensureRepoPlugins(repoUrl: String): JSONArray {
        val now = System.currentTimeMillis()
        repoCache[repoUrl]?.takeIf { now - it.first < 900_000L }?.let { return it.second }
        return try {
            val repoJson = JSONObject(httpGet(repoUrl, timeoutMs = 5000))
            val pluginLists = repoJson.optJSONArray("pluginLists") ?: JSONArray()
            val combined = JSONArray()
            for (i in 0 until pluginLists.length()) {
                val u = pluginLists.optString(i, "").trim()
                if (u.isEmpty()) continue
                try {
                    val arr = JSONArray(httpGet(u, timeoutMs = 5000))
                    for (j in 0 until arr.length()) combined.put(arr.get(j))
                } catch (_: Exception) {
                }
            }
            repoCache[repoUrl] = Pair(now, combined)
            combined
        } catch (_: Exception) {
            JSONArray()
        }
    }

    private fun jsonArrayToList(arr: JSONArray?): List<String> {
        if (arr == null) return emptyList()
        val out = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val v = arr.optString(i, "").trim()
            if (v.isNotEmpty()) out.add(v)
        }
        return out
    }

    private fun scoreTitleMatch(target: String, candidate: String, targetYear: String, candYear: String): Int {
        val a = normalizeTitle(target)
        val b = normalizeTitle(candidate)
        if (a.isEmpty() || b.isEmpty()) return 0
        var score = when {
            a == b -> 95
            b.startsWith(a) || a.startsWith(b) -> 75
            b.contains(a) || a.contains(b) -> 60
            else -> {
                val wordsA = a.split(" ").filter { it.length > 2 }.toSet()
                val wordsB = b.split(" ").filter { it.length > 2 }.toSet()
                if (wordsA.isEmpty()) 0
                else (wordsA.intersect(wordsB).size * 50) / wordsA.size
            }
        }
        if (targetYear.isNotEmpty() && candYear.contains(targetYear)) score += 5
        return score
    }

    private fun normalizeTitle(s: String): String =
        s.lowercase(Locale.ROOT).replace(Regex("[^a-z0-9\\s]"), " ").replace(Regex("\\s+"), " ").trim()

    private fun extractQuality(label: String): String {
        val l = label.lowercase(Locale.ROOT)
        return when {
            l.contains("2160") || l.contains("4k") -> "4K"
            l.contains("1080") -> "1080p"
            l.contains("720") -> "720p"
            l.contains("480") -> "480p"
            l.contains("360") -> "360p"
            else -> "Auto"
        }
    }

    private fun qualityRank(q: String): Int = when {
        q.contains("4K", ignoreCase = true) || q.contains("2160") -> 4
        q.contains("1080") -> 3
        q.contains("720") -> 2
        q.contains("480") -> 1
        else -> 0
    }

    private fun md5Hex(s: String): String = md5BytesHex(s.toByteArray(StandardCharsets.UTF_8))

    private fun md5BytesHex(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("MD5").digest(bytes)
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) sb.append(String.format("%02x", b))
        return sb.toString()
    }

    private fun probeUrlReachable(urlString: String): Boolean {
        return try {
            val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
                requestMethod = "HEAD"
                connectTimeout = 2500
                readTimeout = 2500
                setRequestProperty("User-Agent", DEFAULT_UA)
            }
            val code = conn.responseCode
            conn.disconnect()
            code in 200..399
        } catch (_: Exception) {
            false
        }
    }

    private fun httpGet(
        urlString: String,
        headers: Map<String, String> = emptyMap(),
        timeoutMs: Int = 7000
    ): String {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", headers["User-Agent"] ?: headers["user-agent"] ?: DEFAULT_UA)
            setRequestProperty("Accept", headers["Accept"] ?: headers["accept"] ?: "*/*")
            for ((k, v) in headers) {
                if (!k.equals("User-Agent", true) && !k.equals("Accept", true)) {
                    setRequestProperty(k, v)
                }
            }
        }
        try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
            val text = BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).use { it.readText() }
            if (code !in 200..299) throw RuntimeException("HTTP $code")
            return text
        } finally {
            conn.disconnect()
        }
    }

    private fun httpPost(
        urlString: String,
        body: String,
        headers: Map<String, String> = emptyMap(),
        timeoutMs: Int = 7000
    ): String {
        val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
            setRequestProperty("User-Agent", headers["User-Agent"] ?: headers["user-agent"] ?: DEFAULT_UA)
            setRequestProperty("Content-Type", headers["Content-Type"] ?: headers["content-type"] ?: "application/json; charset=utf-8")
            for ((k, v) in headers) setRequestProperty(k, v)
        }
        try {
            OutputStreamWriter(conn.outputStream, StandardCharsets.UTF_8).use {
                it.write(body)
                it.flush()
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
            val text = BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).use { it.readText() }
            if (code !in 200..299) throw RuntimeException("HTTP $code")
            return text
        } finally {
            conn.disconnect()
        }
    }
}
