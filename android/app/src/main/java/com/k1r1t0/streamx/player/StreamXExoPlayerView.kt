package com.k1r1t0.streamx.player

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.media.audiofx.LoudnessEnhancer
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Gravity
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.SeekParameters
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import okhttp3.ConnectionPool
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.BufferedReader
import java.io.File
import java.io.FileInputStream
import java.io.InputStreamReader
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.math.abs

@OptIn(UnstableApi::class)
class StreamXExoPlayerView(private val reactContext: ThemedReactContext) : FrameLayout(reactContext) {
    private var pendingSeekMs: Long = -1L

    companion object {
        private const val TAG = "StreamXExoPlayer"
        private const val DEFAULT_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"

        private val sharedPool = ConnectionPool(16, 60, TimeUnit.SECONDS)
        private val sharedBaseClient: OkHttpClient = OkHttpClient.Builder()
            .connectionPool(sharedPool)
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(12, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .build()
    }

    private val textureView: TextureView = TextureView(context).apply {
        isOpaque = true
    }
    private val subtitleView: SubtitleView = SubtitleView(context).apply {
        setApplyEmbeddedStyles(false)
        setApplyEmbeddedFontSizes(false)
        setStyle(
            CaptionStyleCompat(
                Color.WHITE,
                Color.TRANSPARENT,
                Color.TRANSPARENT,
                CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW,
                Color.BLACK,
                null
            )
        )
        setBottomPaddingFraction(0.08f)
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var player: ExoPlayer? = null
    private var trackSelector: DefaultTrackSelector? = null
    private var loudnessEnhancer: LoudnessEnhancer? = null

    private var currentSourceMap: ReadableMap? = null
    private var currentUri: String = ""
    private var currentHeaders: MutableMap<String, String> = HashMap()
    private var externalSubUri: String? = null

    private var videoWidth: Int = 0
    private var videoHeight: Int = 0
    private var pixelAspectRatio: Float = 1f
    private var resizeMode: String = "contain"
    private var pausedProp: Boolean = false
    private var mutedProp: Boolean = false
    private var volumeProp: Int = 100
    private var rateProp: Float = 1f
    private var subFontSizeProp: Float = 16f
    private var subDelayMsProp: Long = 0L
    private var progressIntervalMs: Long = 250L

    private var audioTrackGroups: List<Pair<Tracks.Group, Int>> = emptyList()
    private var textTrackGroups: List<Pair<Tracks.Group, Int>> = emptyList()

    private data class SubCue(val startMs: Long, val endMs: Long, val text: String)
    private val externalCues = mutableListOf<SubCue>()
    private var useExternalSubs: Boolean = false
    private var lastRenderedCueKey: String = ""

    private var barTopFrac: Float = 0f
    private var barBottomFrac: Float = 0f
    private var barLeftFrac: Float = 0f
    private var barRightFrac: Float = 0f
    private var barsLocked: Boolean = false
    private var barProbeAttempts: Int = 0

    private var preferSoftwareVideo: Boolean = false
    private var autoAudioPicked: Boolean = false
    private var emittedUnsupportedAudioError: Boolean = false

    private var reactViewId: Int = -1

    private val subTickRunnable = object : Runnable {
        override fun run() {
            val p = player ?: return
            if (useExternalSubs) {
                renderExternalSubtitleAt(p.currentPosition)
                mainHandler.postDelayed(this, 140L)
            }
        }
    }

    private val barProbeRunnable = object : Runnable {
        override fun run() {
            probeBakedBlackBars()
        }
    }

    private val progressRunnable = object : Runnable {
        override fun run() {
            val p = player ?: return
            if (p.isPlaying || p.playbackState == Player.STATE_READY) {
                val dur = if (p.duration != C.TIME_UNSET && p.duration > 0) p.duration / 1000.0 else 0.0
                val pos = p.currentPosition.coerceAtLeast(0L) / 1000.0
                emitEvent(
                    "topExoProgress",
                    Arguments.createMap().apply {
                        putDouble("currentTime", pos)
                        putDouble("duration", dur)
                    }
                )
            }
            if (progressIntervalMs > 0 && player != null) {
                mainHandler.postDelayed(this, progressIntervalMs)
            }
        }
    }

    init {
        setBackgroundColor(Color.BLACK)
        addView(
            textureView,
            LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.CENTER)
        )
        addView(
            subtitleView,
            LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )

        textureView.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            applyVideoTransform()
        }
    }

    override fun setId(id: Int) {
        super.setId(id)
        reactViewId = id
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        mainHandler.post { applyVideoTransform() }
    }

    private fun emitEvent(eventName: String, params: WritableMap) {
        val viewId = if (reactViewId > 0) reactViewId else id
        if (viewId <= 0) return
        try {
            val dispatcher = UIManagerHelper.getEventDispatcherForReactTag(reactContext, viewId) ?: return
            val viewSurfaceId = UIManagerHelper.getSurfaceId(this)
            val surfaceId = if (viewSurfaceId != View.NO_ID) viewSurfaceId else UIManagerHelper.getSurfaceId(reactContext)
            dispatcher.dispatchEvent(StreamXExoEvent(surfaceId, viewId, eventName, params))
        } catch (e: Exception) {
            Log.w(TAG, "emitEvent($eventName) failed: ${e.message}")
        }
    }

    fun setSource(src: ReadableMap?) {
        if (src == null) return
        val uri = src.getString("uri")?.trim() ?: ""
        if (uri.isEmpty()) return

        currentSourceMap = src
        val newHeaders = HashMap<String, String>()
        src.getMap("headers")?.let { hm ->
            val iter = hm.keySetIterator()
            while (iter.hasNextKey()) {
                val k = iter.nextKey()
                val v = hm.getString(k) ?: ""
                if (v.isNotEmpty()) newHeaders[k] = v
            }
        }
        if (!newHeaders.containsKey("User-Agent") && !newHeaders.containsKey("user-agent")) {
            newHeaders["User-Agent"] = DEFAULT_UA
        }

        val sameUriAndHeaders = uri == currentUri && newHeaders == currentHeaders && player != null
        if (sameUriAndHeaders) return

        currentUri = uri
        currentHeaders = newHeaders
        externalSubUri = null
        externalCues.clear()
        useExternalSubs = false
        lastRenderedCueKey = ""
        subtitleView.setCues(emptyList())
        barTopFrac = 0f
        barBottomFrac = 0f
        barLeftFrac = 0f
        barRightFrac = 0f
        barsLocked = false
        barProbeAttempts = 0
        preferSoftwareVideo = false
        autoAudioPicked = false
        emittedUnsupportedAudioError = false
        preparePlayer(uri, newHeaders, resumePosMs = 0L, keepPaused = pausedProp)
    }

    private fun preparePlayer(
        uriString: String,
        headers: Map<String, String>,
        resumePosMs: Long,
        keepPaused: Boolean
    ) {
        releasePlayer()
        try {
            val streamInterceptor = Interceptor { chain ->
                val orig = chain.request()
                val reqUrl = orig.url.toString().lowercase(Locale.ROOT)
                val reqBuilder = orig.newBuilder()
                for ((k, v) in headers) {
                    reqBuilder.header(k, v)
                }
                val resp = chain.proceed(reqBuilder.build())
                // Unmask spoofed image segments (.ts.jpg) used by anime CDNs so ExoPlayer sniffs MPEG-TS cleanly
                val ctype = resp.header("Content-Type") ?: ""
                if (ctype.startsWith("image/", ignoreCase = true) &&
                    (reqUrl.contains(".ts") || reqUrl.contains("seg_"))
                ) {
                    resp.newBuilder()
                        .header("Content-Type", "video/mp2t")
                        .build()
                } else {
                    resp
                }
            }

            val client = sharedBaseClient.newBuilder()
                .addInterceptor(streamInterceptor)
                .build()

            val ua = headers["User-Agent"] ?: headers["user-agent"] ?: DEFAULT_UA
            val httpFactory = OkHttpDataSource.Factory(client)
                .setUserAgent(ua)
                .setDefaultRequestProperties(headers)
            val dataSourceFactory = DefaultDataSource.Factory(context, httpFactory)

            // Large 4K-capable ring buffer so high-bitrate 2160p MKV/HLS streams play seamlessly
            val loadControl = DefaultLoadControl.Builder()
                .setBufferDurationsMs(15_000, 50_000, 1_200, 2_500)
                .setTargetBufferBytes(96 * 1024 * 1024)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build()

            val selector = DefaultTrackSelector(context).apply {
                parameters = buildUponParameters()
                    .setAllowVideoMixedMimeTypeAdaptiveness(true)
                    .setAllowAudioMixedMimeTypeAdaptiveness(true)
                    .setAllowAudioMixedSampleRateAdaptiveness(true)
                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, useExternalSubs)
                    .build()
            }
            trackSelector = selector

            val codecSelector = if (preferSoftwareVideo) {
                MediaCodecSelector { mimeType, requiresSecureDecoder, requiresTunnelingDecoder ->
                    val list = MediaCodecUtil.getDecoderInfos(mimeType, requiresSecureDecoder, requiresTunnelingDecoder)
                    if (mimeType.startsWith("video/")) {
                        list.sortedBy { if (it.hardwareAccelerated) 1 else 0 }
                    } else {
                        list
                    }
                }
            } else {
                MediaCodecSelector.DEFAULT
            }

            val renderersFactory = DefaultRenderersFactory(context)
                .setMediaCodecSelector(codecSelector)
                .setEnableDecoderFallback(true)

            val loadErrorPolicy = object : DefaultLoadErrorHandlingPolicy() {
                override fun getFallbackSelectionFor(
                    fallbackOptions: LoadErrorHandlingPolicy.FallbackOptions,
                    loadErrorInfo: LoadErrorHandlingPolicy.LoadErrorInfo
                ): LoadErrorHandlingPolicy.FallbackSelection? {
                    val err = loadErrorInfo.exception
                    if (err is HttpDataSource.InvalidResponseCodeException &&
                        (err.responseCode == 404 || err.responseCode == 410 || err.responseCode == 403)
                    ) {
                        if (fallbackOptions.isFallbackAvailable(LoadErrorHandlingPolicy.FALLBACK_TYPE_TRACK)) {
                            return LoadErrorHandlingPolicy.FallbackSelection(
                                LoadErrorHandlingPolicy.FALLBACK_TYPE_TRACK,
                                60_000L
                            )
                        }
                    }
                    return super.getFallbackSelectionFor(fallbackOptions, loadErrorInfo)
                }
            }

            val hlsExtractorFactory = DefaultHlsExtractorFactory(
                DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES,
                true
            )

            val mediaSourceFactory = DefaultMediaSourceFactory(dataSourceFactory)
                .setLoadErrorHandlingPolicy(loadErrorPolicy)

            val exo = ExoPlayer.Builder(context, renderersFactory)
                .setLoadControl(loadControl)
                .setTrackSelector(selector)
                .setMediaSourceFactory(mediaSourceFactory)
                .build()

            exo.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                    .build(),
                true
            )
            exo.setSeekParameters(SeekParameters.CLOSEST_SYNC)
            exo.setVideoTextureView(textureView)
            exo.playbackParameters = PlaybackParameters(rateProp)

            applyVolumeToPlayer(exo)

            val mediaItem = buildMediaItem(uriString, null)
            if (uriString.lowercase(Locale.ROOT).contains(".m3u8")) {
                val hlsSource = androidx.media3.exoplayer.hls.HlsMediaSource.Factory(dataSourceFactory)
                    .setExtractorFactory(hlsExtractorFactory)
                    .setLoadErrorHandlingPolicy(loadErrorPolicy)
                    .setAllowChunklessPreparation(true)
                    .createMediaSource(mediaItem)
                exo.setMediaSource(hlsSource)
            } else {
                exo.setMediaItem(mediaItem)
            }

            val initialSeekMs = if (resumePosMs > 0L) resumePosMs else pendingSeekMs.coerceAtLeast(0L)
            pendingSeekMs = -1L
            if (initialSeekMs > 0L) {
                exo.seekTo(initialSeekMs)
            }
            exo.playWhenReady = !keepPaused

            exo.addListener(object : Player.Listener {
                override fun onVideoSizeChanged(videoSize: VideoSize) {
                    if (videoSize.width > 0 && videoSize.height > 0) {
                        videoWidth = videoSize.width
                        videoHeight = videoSize.height
                        pixelAspectRatio = if (videoSize.pixelWidthHeightRatio > 0f) {
                            videoSize.pixelWidthHeightRatio
                        } else {
                            1f
                        }
                        Log.i(TAG, "VideoSizeChanged ${videoWidth}x${videoHeight} sar=$pixelAspectRatio")
                        mainHandler.post { applyVideoTransform() }
                    }
                }

                override fun onSurfaceSizeChanged(width: Int, height: Int) {
                    mainHandler.post { applyVideoTransform() }
                }

                override fun onRenderedFirstFrame() {
                    Log.i(TAG, "RenderedFirstFrame ${videoWidth}x${videoHeight} view=${textureView.width}x${textureView.height}")
                    mainHandler.post { applyVideoTransform() }
                    if (resizeMode == "stretch") scheduleBarProbe(450L)
                }

                override fun onAudioSessionIdChanged(audioSessionId: Int) {
                    attachLoudnessEnhancer(audioSessionId)
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    val dur = if (exo.duration != C.TIME_UNSET && exo.duration > 0) exo.duration / 1000.0 else 0.0
                    val pos = exo.currentPosition.coerceAtLeast(0L) / 1000.0
                    Log.i(TAG, "PlaybackState=$playbackState dur=$dur pos=$pos")
                    when (playbackState) {
                        Player.STATE_BUFFERING -> {
                            emitEvent(
                                "topExoBuffer",
                                Arguments.createMap().apply { putBoolean("isBuffering", true) }
                            )
                        }
                        Player.STATE_READY -> {
                            emitEvent(
                                "topExoBuffer",
                                Arguments.createMap().apply { putBoolean("isBuffering", false) }
                            )
                            emitEvent(
                                "topExoLoad",
                                Arguments.createMap().apply {
                                    putDouble("duration", dur)
                                    putDouble("currentTime", pos)
                                }
                            )
                            if (exo.isPlaying) {
                                emitPlaying(pos, dur)
                            }
                            emitTracksSnapshot(exo.currentTracks)
                        }
                        Player.STATE_ENDED -> {
                            emitEvent(
                                "topExoEnd",
                                Arguments.createMap().apply {
                                    putDouble("currentTime", pos)
                                    putDouble("duration", dur)
                                }
                            )
                        }
                    }
                }

                override fun onIsPlayingChanged(isPlaying: Boolean) {
                    if (isPlaying) {
                        val dur = if (exo.duration != C.TIME_UNSET && exo.duration > 0) exo.duration / 1000.0 else 0.0
                        val pos = exo.currentPosition.coerceAtLeast(0L) / 1000.0
                        emitPlaying(pos, dur)
                    }
                }

                override fun onTracksChanged(tracks: Tracks) {
                    emitTracksSnapshot(tracks)
                }

                override fun onCues(cueGroup: CueGroup) {
                    if (!useExternalSubs) {
                        subtitleView.setCues(cueGroup.cues)
                    }
                }

                override fun onPlayerError(error: PlaybackException) {
                    Log.w(TAG, "ExoPlayer error (${error.errorCodeName}): ${error.message}")
                    val isVideoCodecFailure =
                        error.errorCode == PlaybackException.ERROR_CODE_DECODING_FAILED ||
                        (error.message?.contains("Decoder failed", ignoreCase = true) == true)
                    if (isVideoCodecFailure && !preferSoftwareVideo && currentUri.isNotEmpty()) {
                        preferSoftwareVideo = true
                        val resumeMs = exo.currentPosition.coerceAtLeast(0L)
                        Log.i(TAG, "Switching ExoPlayer to software-preferred video decoder at ${resumeMs}ms")
                        mainHandler.post {
                            preparePlayer(currentUri, currentHeaders, resumePosMs = resumeMs, keepPaused = pausedProp)
                        }
                        return
                    }
                    emitEvent(
                        "topExoError",
                        Arguments.createMap().apply {
                            putString("message", error.message ?: "Playback failed")
                            putString("code", error.errorCodeName)
                        }
                    )
                }
            })

            player = exo
            exo.prepare()
            mainHandler.removeCallbacks(progressRunnable)
            mainHandler.postDelayed(progressRunnable, progressIntervalMs)
        } catch (e: Exception) {
            emitEvent(
                "topExoError",
                Arguments.createMap().apply {
                    putString("message", e.message ?: "Failed to initialize ExoPlayer")
                    putString("code", "INIT_ERROR")
                }
            )
        }
    }

    private fun buildMediaItem(uriString: String, subUri: String?): MediaItem {
        val builder = MediaItem.Builder().setUri(Uri.parse(uriString))
        if (uriString.lowercase(Locale.ROOT).contains(".m3u8")) {
            builder.setMimeType(MimeTypes.APPLICATION_M3U8)
        }
        if (!subUri.isNullOrBlank()) {
            val mime = when {
                subUri.contains(".vtt", true) -> MimeTypes.TEXT_VTT
                subUri.contains(".ass", true) || subUri.contains(".ssa", true) -> MimeTypes.TEXT_SSA
                else -> MimeTypes.APPLICATION_SUBRIP
            }
            val subConfig = MediaItem.SubtitleConfiguration.Builder(Uri.parse(subUri))
                .setMimeType(mime)
                .setLanguage("en")
                .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                .build()
            builder.setSubtitleConfigurations(listOf(subConfig))
        }
        return builder.build()
    }

    private fun emitPlaying(pos: Double, dur: Double) {
        emitEvent(
            "topExoPlaying",
            Arguments.createMap().apply {
                putDouble("currentTime", pos)
                putDouble("duration", dur)
            }
        )
    }

    private fun attachLoudnessEnhancer(sessionId: Int) {
        try {
            loudnessEnhancer?.release()
            loudnessEnhancer = null
            if (sessionId > 0) {
                val enhancer = LoudnessEnhancer(sessionId)
                if (volumeProp > 100) {
                    enhancer.setTargetGain(((volumeProp - 100) * 18).coerceIn(0, 1800))
                    enhancer.enabled = true
                } else {
                    enhancer.enabled = false
                }
                loudnessEnhancer = enhancer
            }
        } catch (_: Exception) {
        }
    }

    private fun applyVolumeToPlayer(exo: ExoPlayer?) {
        val p = exo ?: return
        if (mutedProp) {
            p.volume = 0f
            loudnessEnhancer?.enabled = false
            return
        }
        if (volumeProp <= 100) {
            p.volume = (volumeProp / 100f).coerceIn(0f, 1f)
            loudnessEnhancer?.enabled = false
        } else {
            p.volume = 1f
            try {
                if (loudnessEnhancer == null && p.audioSessionId > 0) {
                    loudnessEnhancer = LoudnessEnhancer(p.audioSessionId)
                }
                loudnessEnhancer?.setTargetGain(((volumeProp - 100) * 18).coerceIn(0, 1800))
                loudnessEnhancer?.enabled = true
            } catch (_: Exception) {
            }
        }
    }

    private fun emitTracksSnapshot(tracks: Tracks) {
        val audioList = mutableListOf<Pair<Tracks.Group, Int>>()
        val subList = mutableListOf<Pair<Tracks.Group, Int>>()
        val audioArr = Arguments.createArray()
        val subArr = Arguments.createArray()
        var selectedAudio = -1
        var selectedSub = -1
        var firstSupportedAudio = -1
        var anySupportedAudio = false
        var selectedAudioUnsupported = false

        for (group in tracks.groups) {
            for (i in 0 until group.length) {
                val format = group.getTrackFormat(i)
                when (group.type) {
                    C.TRACK_TYPE_AUDIO -> {
                        val id = audioList.size
                        val supported = group.isTrackSupported(i)
                        audioList.add(group to i)
                        if (supported) {
                            anySupportedAudio = true
                            if (firstSupportedAudio == -1) firstSupportedAudio = id
                        }
                        if (group.isTrackSelected(i)) {
                            selectedAudio = id
                            if (!supported) selectedAudioUnsupported = true
                        }
                        val lang = format.language?.uppercase(Locale.ROOT) ?: "AUD"
                        val label = format.label ?: "$lang Track ${id + 1}"
                        audioArr.pushMap(
                            Arguments.createMap().apply {
                                putInt("id", id)
                                putString("name", label)
                            }
                        )
                    }
                    C.TRACK_TYPE_TEXT -> {
                        val id = subList.size
                        subList.add(group to i)
                        if (group.isTrackSelected(i)) selectedSub = id
                        val lang = format.language?.uppercase(Locale.ROOT) ?: "SUB"
                        val label = format.label ?: "$lang Subtitle ${id + 1}"
                        subArr.pushMap(
                            Arguments.createMap().apply {
                                putInt("id", id)
                                putString("name", label)
                            }
                        )
                    }
                }
            }
        }

        audioTrackGroups = audioList
        textTrackGroups = subList

        // If stream audio exists but ZERO tracks are supported by MediaCodec, fall back cleanly to VLC audio decoder
        if (audioList.isNotEmpty() && !anySupportedAudio && !emittedUnsupportedAudioError) {
            emittedUnsupportedAudioError = true
            emitEvent(
                "topExoError",
                Arguments.createMap().apply {
                    putString("message", "Audio codec requires software fallback")
                    putString("code", "UNSUPPORTED_AUDIO")
                }
            )
            return
        }

        // If default audio track is silent/unsupported while another supported audio track exists, auto-switch once
        if (!autoAudioPicked && firstSupportedAudio >= 0 && (selectedAudio == -1 || selectedAudioUnsupported)) {
            autoAudioPicked = true
            mainHandler.post { selectAudioTrack(firstSupportedAudio) }
        }

        emitEvent(
            "topExoTracks",
            Arguments.createMap().apply {
                putArray("audio", audioArr)
                putInt("audioIndex", selectedAudio)
                putArray("subtitle", subArr)
                putInt("subtitleIndex", selectedSub)
            }
        )
    }

    private fun scheduleBarProbe(delayMs: Long) {
        mainHandler.removeCallbacks(barProbeRunnable)
        if (resizeMode == "stretch" && !barsLocked && barProbeAttempts < 45) {
            mainHandler.postDelayed(barProbeRunnable, delayMs)
        }
    }

    private fun probeBakedBlackBars() {
        val p = player ?: return
        if (resizeMode != "stretch" || barsLocked || videoWidth <= 0 || videoHeight <= 0 || textureView.width <= 0) return
        if (p.playbackState != Player.STATE_READY && !p.isPlaying) {
            scheduleBarProbe(700L)
            return
        }
        var bmp: Bitmap? = null
        try {
            val w = 96
            val h = 54
            bmp = textureView.getBitmap(w, h)
            if (bmp == null) {
                barProbeAttempts++
                scheduleBarProbe(700L)
                return
            }

            fun luma(px: Int): Int {
                val r = Color.red(px)
                val g = Color.green(px)
                val b = Color.blue(px)
                return maxOf(r, g, b)
            }

            fun regionMean(x0: Int, x1: Int, y0: Int, y1: Int): Int {
                var sum = 0
                var cnt = 0
                for (y in y0..y1 step 3) {
                    for (x in x0..x1 step 4) {
                        sum += luma(bmp.getPixel(x, y))
                        cnt++
                    }
                }
                return if (cnt > 0) sum / cnt else 0
            }

            // Require a genuinely active full-width movie frame (rejects centered text disclaimers & dark intros)
            val leftMean = regionMean(8, 24, 18, 36)
            val midMean = regionMean(36, 60, 18, 36)
            val rightMean = regionMean(72, 88, 18, 36)
            if (leftMean < 22 || midMean < 22 || rightMean < 22 || maxOf(leftMean, midMean, rightMean) < 34) {
                barProbeAttempts++
                scheduleBarProbe(950L)
                return
            }

            val sampleCols = intArrayOf(14, 30, 48, 66, 82)
            var topRows = 0
            for (y in 0 until 15) {
                var allBlack = true
                for (x in sampleCols) {
                    if (luma(bmp.getPixel(x, y)) > 22) {
                        allBlack = false
                        break
                    }
                }
                if (allBlack) topRows++ else break
            }

            var bottomRows = 0
            for (y in (h - 1) downTo (h - 15)) {
                var allBlack = true
                for (x in sampleCols) {
                    if (luma(bmp.getPixel(x, y)) > 22) {
                        allBlack = false
                        break
                    }
                }
                if (allBlack) bottomRows++ else break
            }

            val sampleRows = intArrayOf(15, 22, 27, 32, 39)
            var leftCols = 0
            for (x in 0 until 16) {
                var allBlack = true
                for (y in sampleRows) {
                    if (luma(bmp.getPixel(x, y)) > 22) {
                        allBlack = false
                        break
                    }
                }
                if (allBlack) leftCols++ else break
            }

            var rightCols = 0
            for (x in (w - 1) downTo (w - 16)) {
                var allBlack = true
                for (y in sampleRows) {
                    if (luma(bmp.getPixel(x, y)) > 22) {
                        allBlack = false
                        break
                    }
                }
                if (allBlack) rightCols++ else break
            }

            val hasHorizBars = topRows in 2..13 && bottomRows in 2..13 && abs(topRows - bottomRows) <= 2
            val hasSharpHorizEdge = if (hasHorizBars) {
                val topInnerY = (topRows + 1).coerceAtMost(h - 1)
                val botInnerY = (h - bottomRows - 2).coerceAtLeast(0)
                val topInner = (luma(bmp.getPixel(20, topInnerY)) + luma(bmp.getPixel(48, topInnerY)) + luma(bmp.getPixel(76, topInnerY))) / 3
                val botInner = (luma(bmp.getPixel(20, botInnerY)) + luma(bmp.getPixel(48, botInnerY)) + luma(bmp.getPixel(76, botInnerY))) / 3
                topInner >= 26 && botInner >= 26
            } else false

            val hasVertBars = leftCols in 2..14 && rightCols in 2..14 && abs(leftCols - rightCols) <= 2
            val hasSharpVertEdge = if (hasVertBars) {
                val leftInnerX = (leftCols + 1).coerceAtMost(w - 1)
                val rightInnerX = (w - rightCols - 2).coerceAtLeast(0)
                val leftInner = (luma(bmp.getPixel(leftInnerX, 18)) + luma(bmp.getPixel(leftInnerX, 27)) + luma(bmp.getPixel(leftInnerX, 36))) / 3
                val rightInner = (luma(bmp.getPixel(rightInnerX, 18)) + luma(bmp.getPixel(rightInnerX, 27)) + luma(bmp.getPixel(rightInnerX, 36))) / 3
                leftInner >= 26 && rightInner >= 26
            } else false

            if (hasSharpHorizEdge || hasSharpVertEdge) {
                if (hasSharpHorizEdge) {
                    val dispTop = topRows.toFloat() / h
                    val dispBottom = bottomRows.toFloat() / h
                    val curActiveH = (1f - barTopFrac - barBottomFrac).coerceIn(0.64f, 1f)
                    val nextActiveH = (curActiveH * (1f - dispTop - dispBottom)).coerceIn(0.64f, 1f)
                    val totalNewBars = (1f - nextActiveH).coerceAtLeast(0f)
                    val topShare = dispTop / (dispTop + dispBottom)
                    barTopFrac = totalNewBars * topShare
                    barBottomFrac = totalNewBars * (1f - topShare)
                }
                if (hasSharpVertEdge) {
                    val dispLeft = leftCols.toFloat() / w
                    val dispRight = rightCols.toFloat() / w
                    val curActiveW = (1f - barLeftFrac - barRightFrac).coerceIn(0.64f, 1f)
                    val nextActiveW = (curActiveW * (1f - dispLeft - dispRight)).coerceIn(0.64f, 1f)
                    val totalNewBars = (1f - nextActiveW).coerceAtLeast(0f)
                    val leftShare = dispLeft / (dispLeft + dispRight)
                    barLeftFrac = totalNewBars * leftShare
                    barRightFrac = totalNewBars * (1f - leftShare)
                }
                barsLocked = true
                Log.i(TAG, "Detected baked bars top=$barTopFrac bottom=$barBottomFrac left=$barLeftFrac right=$barRightFrac")
                applyVideoTransform()
                return
            }

            // Confirm edge-to-edge full frame only when bright content hits outer top & bottom borders directly
            val topEdgeLuma = (luma(bmp.getPixel(20, 1)) + luma(bmp.getPixel(48, 1)) + luma(bmp.getPixel(76, 1))) / 3
            val botEdgeLuma = (luma(bmp.getPixel(20, h - 2)) + luma(bmp.getPixel(48, h - 2)) + luma(bmp.getPixel(76, h - 2))) / 3
            if (topRows == 0 && bottomRows == 0 && leftCols == 0 && rightCols == 0 && topEdgeLuma >= 28 && botEdgeLuma >= 28) {
                barsLocked = true
                return
            }

            barProbeAttempts++
            scheduleBarProbe(950L)
        } catch (_: Exception) {
        } finally {
            bmp?.recycle()
        }
    }

    private fun applyVideoTransform() {
        val vw = textureView.width.toFloat()
        val vh = textureView.height.toFloat()
        if (vw <= 0f || vh <= 0f) return

        val matrix = Matrix()
        if (resizeMode == "stretch") {
            val activeWFrac = (1f - barLeftFrac - barRightFrac).coerceIn(0.62f, 1f)
            val activeHFrac = (1f - barTopFrac - barBottomFrac).coerceIn(0.62f, 1f)
            val sx = 1f / activeWFrac
            val sy = 1f / activeHFrac
            matrix.setScale(sx, sy, vw / 2f, vh / 2f)
            if (barTopFrac != barBottomFrac || barLeftFrac != barRightFrac) {
                val shiftX = ((barLeftFrac - barRightFrac) * vw * sx) / 2f
                val shiftY = ((barTopFrac - barBottomFrac) * vh * sy) / 2f
                matrix.postTranslate(-shiftX, -shiftY)
            }
            textureView.setTransform(matrix)
            textureView.invalidate()
            Log.i(TAG, "applyVideoTransform mode=stretch view=${vw.toInt()}x${vh.toInt()} video=${videoWidth}x${videoHeight} sx=$sx sy=$sy")
            return
        }

        val dw = if (videoWidth > 0) videoWidth * pixelAspectRatio else vw
        val dh = if (videoHeight > 0) videoHeight.toFloat() else vh
        if (dw <= 0f || dh <= 0f) {
            textureView.setTransform(matrix)
            return
        }

        val videoRatio = dw / dh
        val viewRatio = vw / vh

        when (resizeMode) {
            "cover", "fill" -> {
                val sx: Float
                val sy: Float
                if (videoRatio > viewRatio) {
                    sx = videoRatio / viewRatio
                    sy = 1f
                } else {
                    sx = 1f
                    sy = viewRatio / videoRatio
                }
                matrix.setScale(sx, sy, vw / 2f, vh / 2f)
                Log.i(TAG, "applyVideoTransform mode=$resizeMode view=${vw.toInt()}x${vh.toInt()} video=${videoWidth}x${videoHeight} sx=$sx sy=$sy")
            }
            "center", "none", "original" -> {
                val sx = dw / vw
                val sy = dh / vh
                matrix.setScale(sx, sy, vw / 2f, vh / 2f)
                Log.i(TAG, "applyVideoTransform mode=$resizeMode view=${vw.toInt()}x${vh.toInt()} video=${videoWidth}x${videoHeight} sx=$sx sy=$sy")
            }
            else -> { // "contain" / "fit"
                val sx: Float
                val sy: Float
                if (videoRatio > viewRatio) {
                    sx = 1f
                    sy = viewRatio / videoRatio
                } else {
                    sx = videoRatio / viewRatio
                    sy = 1f
                }
                matrix.setScale(sx, sy, vw / 2f, vh / 2f)
                Log.i(TAG, "applyVideoTransform mode=$resizeMode view=${vw.toInt()}x${vh.toInt()} video=${videoWidth}x${videoHeight} sx=$sx sy=$sy")
            }
        }
        textureView.setTransform(matrix)
        textureView.invalidate()
    }

    // ---- Props ----

    fun setPaused(paused: Boolean) {
        pausedProp = paused
        player?.playWhenReady = !paused
    }

    fun setMuted(muted: Boolean) {
        mutedProp = muted
        applyVolumeToPlayer(player)
    }

    fun setRate(rate: Float) {
        rateProp = rate.coerceIn(0.25f, 4.0f)
        player?.playbackParameters = PlaybackParameters(rateProp)
    }

    fun setVolume(vol: Int) {
        volumeProp = vol.coerceIn(0, 200)
        applyVolumeToPlayer(player)
    }

    fun setResizeMode(mode: String?) {
        resizeMode = mode ?: "contain"
        if (resizeMode == "stretch" && !barsLocked) {
            scheduleBarProbe(60L)
        }
        mainHandler.post { applyVideoTransform() }
    }

    fun setSubFontSize(spSize: Float) {
        subFontSizeProp = spSize.coerceIn(10f, 42f)
        subtitleView.setFractionalTextSize(0.0533f * (subFontSizeProp / 16f))
    }

    fun setSubDelayMs(delayMs: Long) {
        subDelayMsProp = delayMs
        if (useExternalSubs) {
            player?.let { renderExternalSubtitleAt(it.currentPosition) }
        }
    }

    // ---- Commands ----

    fun seekToSeconds(timeSec: Double) {
        val targetMs = (timeSec * 1000.0).toLong().coerceAtLeast(0L)
        val p = player
        if (p == null) {
            pendingSeekMs = targetMs
            return
        }
        pendingSeekMs = -1L
        p.seekTo(targetMs)
        if (resizeMode == "stretch" && !barsLocked) {
            barProbeAttempts = 0
            scheduleBarProbe(350L)
        }
    }

    fun emitCurrentTracks() {
        player?.let { emitTracksSnapshot(it.currentTracks) }
    }

    fun selectAudioTrack(index: Int) {
        val selector = trackSelector ?: return
        val p = player ?: return
        if (index < 0 || index >= audioTrackGroups.size) return
        val (group, trackIdx) = audioTrackGroups[index]
        selector.parameters = selector.buildUponParameters()
            .clearOverridesOfType(C.TRACK_TYPE_AUDIO)
            .addOverride(TrackSelectionOverride(group.mediaTrackGroup, listOf(trackIdx)))
            .build()
        mainHandler.postDelayed({ emitTracksSnapshot(p.currentTracks) }, 120)
    }

    fun selectSubtitleTrack(index: Int) {
        val selector = trackSelector ?: return
        val p = player ?: return
        useExternalSubs = false
        externalSubUri = null
        lastRenderedCueKey = ""
        mainHandler.removeCallbacks(subTickRunnable)
        val builder = selector.buildUponParameters()
            .clearOverridesOfType(C.TRACK_TYPE_TEXT)
        if (index < 0) {
            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            subtitleView.setCues(emptyList())
        } else if (index < textTrackGroups.size) {
            val (group, trackIdx) = textTrackGroups[index]
            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            builder.addOverride(TrackSelectionOverride(group.mediaTrackGroup, listOf(trackIdx)))
        }
        selector.parameters = builder.build()
        mainHandler.postDelayed({ emitTracksSnapshot(p.currentTracks) }, 120)
    }

    // Instant, zero-reload external SRT/VTT cue overlay so playback never stalls or jumps to 0:00
    fun setSubtitleFile(path: String) {
        if (path.isBlank()) return
        val uriStr = if (path.startsWith("http") || path.startsWith("file://")) path else "file://$path"
        if (externalSubUri == uriStr && useExternalSubs) return
        externalSubUri = uriStr
        Log.i(TAG, "setSubtitleFile loading non-disruptive cues: $uriStr")

        trackSelector?.let { selector ->
            selector.parameters = selector.buildUponParameters()
                .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .build()
        }

        Thread {
            val cues = loadAndParseSubtitles(uriStr)
            mainHandler.post {
                if (externalSubUri != uriStr) return@post
                externalCues.clear()
                externalCues.addAll(cues)
                useExternalSubs = cues.isNotEmpty()
                lastRenderedCueKey = ""
                mainHandler.removeCallbacks(subTickRunnable)
                if (useExternalSubs) {
                    player?.let { renderExternalSubtitleAt(it.currentPosition) }
                    mainHandler.postDelayed(subTickRunnable, 140L)
                } else {
                    subtitleView.setCues(emptyList())
                }
            }
        }.start()
    }

    private fun renderExternalSubtitleAt(posMs: Long) {
        if (!useExternalSubs || externalCues.isEmpty()) return
        val adjusted = posMs - subDelayMsProp
        val activeLines = ArrayList<String>(2)
        for (cue in externalCues) {
            if (adjusted in cue.startMs..cue.endMs) {
                activeLines.add(cue.text)
            }
        }
        val key = activeLines.joinToString("\n")
        if (key == lastRenderedCueKey) return
        lastRenderedCueKey = key
        if (key.isEmpty()) {
            subtitleView.setCues(emptyList())
        } else {
            subtitleView.setCues(listOf(Cue.Builder().setText(key).build()))
        }
    }

    private fun loadAndParseSubtitles(uriStr: String): List<SubCue> {
        val raw = try {
            if (uriStr.startsWith("http", ignoreCase = true)) {
                val reqBuilder = Request.Builder().url(uriStr)
                for ((k, v) in currentHeaders) reqBuilder.header(k, v)
                sharedBaseClient.newCall(reqBuilder.build()).execute().use { resp ->
                    if (resp.isSuccessful) resp.body?.string() ?: "" else ""
                }
            } else {
                val filePath = Uri.parse(uriStr).path ?: uriStr.removePrefix("file://")
                val f = File(filePath)
                if (f.exists()) {
                    BufferedReader(InputStreamReader(FileInputStream(f), StandardCharsets.UTF_8)).use { it.readText() }
                } else {
                    ""
                }
            }
        } catch (_: Exception) {
            ""
        }
        if (raw.isBlank()) return emptyList()
        return parseSrtOrVtt(raw)
    }

    private fun parseSrtOrVtt(raw: String): List<SubCue> {
        val out = ArrayList<SubCue>()
        val blocks = raw.replace("\r\n", "\n").replace('\r', '\n').trim().split(Regex("\\n{2,}"))
        val tsPattern = Regex("(\\d{1,2}:)?\\d{2}:\\d{2}[,.]\\d{3}\\s*-->\\s*(\\d{1,2}:)?\\d{2}:\\d{2}[,.]\\d{3}")
        val htmlTagRegex = Regex("<[^>]+>|\\{\\\\[^}]+\\}")

        fun toMs(ts: String): Long {
            val clean = ts.trim().replace(',', '.')
            val parts = clean.split(':')
            return try {
                val (h, m, sMs) = when (parts.size) {
                    3 -> Triple(parts[0].toLong(), parts[1].toLong(), parts[2])
                    2 -> Triple(0L, parts[0].toLong(), parts[1])
                    else -> return 0L
                }
                val secParts = sMs.split('.')
                val s = secParts[0].toLong()
                val ms = if (secParts.size > 1) secParts[1].take(3).padEnd(3, '0').toLong() else 0L
                ((h * 3600L + m * 60L + s) * 1000L) + ms
            } catch (_: Exception) {
                0L
            }
        }

        for (block in blocks) {
            val lines = block.lines().map { it.trim() }.filter { it.isNotEmpty() }
            if (lines.isEmpty()) continue
            val tsIdx = lines.indexOfFirst { tsPattern.containsMatchIn(it) }
            if (tsIdx < 0 || tsIdx + 1 >= lines.size) continue
            val arrowParts = lines[tsIdx].split("-->")
            if (arrowParts.size < 2) continue
            val startMs = toMs(arrowParts[0])
            val endStr = arrowParts[1].trim().split(Regex("\\s+"))[0]
            val endMs = toMs(endStr)
            if (endMs <= startMs) continue
            val body = lines.drop(tsIdx + 1)
                .joinToString("\n")
                .replace(htmlTagRegex, "")
                .trim()
            if (body.isNotEmpty()) {
                out.add(SubCue(startMs, endMs, body))
            }
        }
        return out
    }

    fun releasePlayer() {
        mainHandler.removeCallbacks(progressRunnable)
        mainHandler.removeCallbacks(subTickRunnable)
        mainHandler.removeCallbacks(barProbeRunnable)
        try {
            loudnessEnhancer?.release()
        } catch (_: Exception) {
        }
        loudnessEnhancer = null
        player?.let { p ->
            try {
                p.setVideoTextureView(null)
                p.stop()
                p.release()
            } catch (_: Exception) {
            }
        }
        player = null
    }
}

private class StreamXExoEvent(
    surfaceId: Int,
    viewTag: Int,
    private val eventType: String,
    private val data: WritableMap,
) : Event<StreamXExoEvent>(surfaceId, viewTag) {

    override fun getEventName(): String = eventType

    override fun getEventData(): WritableMap = data
}
