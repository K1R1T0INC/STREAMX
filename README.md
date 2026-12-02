# StreamX

High-performance Android streaming & offline playback client with frosted obsidian neumorphic glass UI, native ExoPlayer engine with realtime GPU OpenGL video & colour upscaler, multi-language audio selection, real-time Isekai Firebase anime library sync (plus separate Movie & TV Show library), offline downloads, and built-in GitHub Releases APK auto-updater.

## Download APK

Grab the latest Android installation `.apk` files directly from [Releases](https://github.com/K1R1T0INC/STREAMX/releases/latest):

- **`StreamX-v1.0.4-arm64-v8a.apk`** — Recommended for modern 64-bit Android phones (`~83 MB`)
- **`StreamX-v1.0.4-armeabi-v7a.apk`** — Legacy 32-bit ARM Android devices
- **`StreamX-v1.0.4-universal.apk`** — Universal APK supporting all CPU architectures

## In-App Auto Update

StreamX checks `https://github.com/K1R1T0INC/STREAMX/releases` automatically at launch and in **Settings -> App Updates**, downloads the architecture-matched `.apk` in-app with live progress, and launches the Android Package Installer directly via `FileProvider`.

## Building from Source

```bash
npm install
npx tsc --noEmit --skipLibCheck
cd android && ./gradlew :app:assembleRelease
```
