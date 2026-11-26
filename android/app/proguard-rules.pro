# Add project specific ProGuard rules here.
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# VLC Player keep rules
-keep class org.videolan.** { *; }
-keep class com.lunarr.vlcplayer.** { *; }
-dontwarn org.videolan.**
-keep class com.k1r1t0.streamx.** { *; }
