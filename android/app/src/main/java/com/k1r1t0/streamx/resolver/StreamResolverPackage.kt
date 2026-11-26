package com.k1r1t0.streamx.resolver

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager
import com.k1r1t0.streamx.player.StreamXExoPlayerViewManager

class StreamResolverPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(
            StreamResolverModule(reactContext),
            OfflineDownloadModule(reactContext),
            AppUpdateModule(reactContext)
        )
    }

    @Suppress("UNCHECKED_CAST")
    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<View, ReactShadowNode<*>>> {
        return listOf(
            StreamXExoPlayerViewManager() as ViewManager<View, ReactShadowNode<*>>
        )
    }
}
