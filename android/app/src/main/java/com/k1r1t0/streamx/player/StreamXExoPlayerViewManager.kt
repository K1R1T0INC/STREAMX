package com.k1r1t0.streamx.player

import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.common.MapBuilder
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

class StreamXExoPlayerViewManager : SimpleViewManager<StreamXExoPlayerView>() {

    override fun getName(): String = "StreamXExoPlayerView"

    override fun createViewInstance(reactContext: ThemedReactContext): StreamXExoPlayerView {
        return StreamXExoPlayerView(reactContext)
    }

    override fun onDropViewInstance(view: StreamXExoPlayerView) {
        view.releasePlayer()
        super.onDropViewInstance(view)
    }

    override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> {
        val events = super.getExportedCustomDirectEventTypeConstants() ?: mutableMapOf()
        events.putAll(
            mapOf(
                "topExoLoad" to MapBuilder.of("registrationName", "onExoLoad"),
                "topExoPlaying" to MapBuilder.of("registrationName", "onExoPlaying"),
                "topExoProgress" to MapBuilder.of("registrationName", "onExoProgress"),
                "topExoBuffer" to MapBuilder.of("registrationName", "onExoBuffer"),
                "topExoEnd" to MapBuilder.of("registrationName", "onExoEnd"),
                "topExoError" to MapBuilder.of("registrationName", "onExoError"),
                "topExoTracks" to MapBuilder.of("registrationName", "onExoTracks")
            )
        )
        return events
    }

    override fun getCommandsMap(): MutableMap<String, Int> {
        return MapBuilder.of(
            "seekTo", 1,
            "getTracks", 2,
            "selectAudioTrack", 3,
            "selectSubtitleTrack", 4,
            "setSubtitleFile", 5,
            "clear", 6
        )
    }

    @Deprecated("Deprecated in Java")
    override fun receiveCommand(root: StreamXExoPlayerView, commandId: Int, args: ReadableArray?) {
        when (commandId) {
            1 -> root.seekToSeconds(args?.getDouble(0) ?: 0.0)
            2 -> root.emitCurrentTracks()
            3 -> root.selectAudioTrack(args?.getInt(0) ?: -1)
            4 -> root.selectSubtitleTrack(args?.getInt(0) ?: -1)
            5 -> root.setSubtitleFile(args?.getString(0) ?: "")
            6 -> root.releasePlayer()
        }
    }

    override fun receiveCommand(root: StreamXExoPlayerView, commandId: String, args: ReadableArray?) {
        when (commandId) {
            "seekTo", "1" -> root.seekToSeconds(args?.getDouble(0) ?: 0.0)
            "getTracks", "2" -> root.emitCurrentTracks()
            "selectAudioTrack", "3" -> root.selectAudioTrack(args?.getInt(0) ?: -1)
            "selectSubtitleTrack", "4" -> root.selectSubtitleTrack(args?.getInt(0) ?: -1)
            "setSubtitleFile", "5" -> root.setSubtitleFile(args?.getString(0) ?: "")
            "clear", "6" -> root.releasePlayer()
        }
    }

    @ReactProp(name = "source")
    fun setSource(view: StreamXExoPlayerView, src: ReadableMap?) {
        view.setSource(src)
    }

    @ReactProp(name = "paused", defaultBoolean = false)
    fun setPaused(view: StreamXExoPlayerView, paused: Boolean) {
        view.setPaused(paused)
    }

    @ReactProp(name = "muted", defaultBoolean = false)
    fun setMuted(view: StreamXExoPlayerView, muted: Boolean) {
        view.setMuted(muted)
    }

    @ReactProp(name = "rate", defaultFloat = 1f)
    fun setRate(view: StreamXExoPlayerView, rate: Float) {
        view.setRate(rate)
    }

    @ReactProp(name = "volume", defaultInt = 100)
    fun setVolume(view: StreamXExoPlayerView, volume: Int) {
        view.setVolume(volume)
    }

    @ReactProp(name = "resizeMode")
    fun setResizeMode(view: StreamXExoPlayerView, resizeMode: String?) {
        view.setResizeMode(resizeMode)
    }

    @ReactProp(name = "subFontSize", defaultFloat = 16f)
    fun setSubFontSize(view: StreamXExoPlayerView, subFontSize: Float) {
        view.setSubFontSize(subFontSize)
    }

    @ReactProp(name = "subDelayMs", defaultInt = 0)
    fun setSubDelayMs(view: StreamXExoPlayerView, subDelayMs: Int) {
        view.setSubDelayMs(subDelayMs.toLong())
    }
}
