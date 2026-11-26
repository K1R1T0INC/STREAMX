# StreamX Unified Self-Contained App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Application Name**: `streamx`  
**Package / Bundle ID**: `com.k1r1t0.streamx`  
**Architecture**: Fully standalone single React Native + TypeScript app with embedded metadata engines, direct streaming scrapers, and native Android Kotlin stream resolver. No external backend server needed.

---

## 1. Single App Architecture

```mermaid
flowchart TD
    App["StreamX Standalone React Native App<br/>(com.k1r1t0.streamx)"]
    
    subgraph UI_Layer["Glass Neumorphism UI"]
        ModeToggle["Top Switcher: [ Anime | Movies & Shows ]"]
        HomeScreen["Home: Avatar + Search • Hero Banner • Shelves • Glass Dock"]
        DetailsScreen["Details: Preview • Match% • Prolog • Circular Cast • Episode Picker"]
        PlayerScreen["Player: @lunarr/vlc-player • MX Player Gestures • Minimal Icons"]
        SearchScreen["Search: Real-time search across Anime / Movies & Shows"]
        SettingsScreen["Settings: CloudStream / Stremio / Nuvia JSON Provider URLs"]
    end

    subgraph Internal_Engines["Embedded TypeScript Client Engines"]
        AnimeMeta["Anime Metadata (AniList GraphQL + Jikan v4)"]
        MovieMeta["Movie & Show Metadata (TMDB + Cinemeta, Strict Anime Filter)"]
        MegaScraper["Anime MegaPlay Scraper (Sub & Dub HLS from core.justanime.to)"]
        UniversalMovie["Movie/Show Resolvers (CloudStream CNC.json, Stremio, Nuvia)"]
        AppStore["Zustand/Context App State (Watch History, Favorites, Preferences)"]
    end

    subgraph Native_Layer["Android Native Layer"]
        KotlinModule["StreamResolverModule.kt (Native Bridge for Stream Resolving)"]
    end

    App --> UI_Layer
    UI_Layer --> Internal_Engines
    Internal_Engines --> Native_Layer
```

---

## 2. Directory Structure

```
streamx/
├── package.json                     # Dependencies (@lunarr/vlc-player, expo-blur, etc.)
├── app.json                         # streamx / com.k1r1t0.streamx
├── tsconfig.json
├── index.ts
├── App.tsx                          # App root with status bar & navigation
├── android/
│   └── app/src/main/java/com/k1r1t0/streamx/
│       ├── MainActivity.kt
│       ├── MainApplication.kt
│       └── resolver/
│           ├── StreamResolverModule.kt
│           └── StreamResolverPackage.kt
└── src/
    ├── types/
    │   ├── media.ts                 # MediaItem, Episode, Cast interfaces
    │   └── stream.ts                # StreamSource, SubtitleTrack, AudioKind
    ├── core/
    │   ├── animeMetadata.ts         # AniList GraphQL + Jikan fallback
    │   ├── movieMetadata.ts         # TMDB + Cinemeta (strict anime exclusion)
    │   ├── megaPlayScraper.ts       # Tatakai MegaPlay (Sub + Dub)
    │   ├── cloudstreamProvider.ts   # CloudStream CNC.json parser
    │   ├── stremioProvider.ts       # Stremio raw JSON manifest & stream resolver
    │   ├── nuviaProvider.ts         # Nuvia raw JSON stream parser
    │   └── streamEngine.ts          # Unified resolver coordinating providers
    ├── theme/
    │   ├── tokens.ts                # Glass neumorphic palettes, shadows, blur
    │   └── ui.tsx                   # GlassCard, GlassPill, NeuButton, Icon, Text
    ├── state/
    │   └── store.ts                 # Mode toggle, bookmarks, watch progress
    ├── navigation/
    │   └── Nav.tsx                  # Lightweight fast screen transitions & glass bottom dock
    ├── screens/
    │   ├── HomeScreen.tsx           # Concept UI Hero + Shelves + Mode Switcher
    │   ├── DetailsScreen.tsx        # Concept UI Preview + Badges + Cast + Episodes
    │   ├── SearchScreen.tsx         # Instant search + filter chips
    │   ├── LibraryScreen.tsx        # History + Watchlist + Downloads
    │   ├── SettingsScreen.tsx       # Provider JSON URL manager + player options
    │   └── PlayerScreen.tsx         # Minimal UI + MX Player Swipe Gestures + VLC Player
    └── components/
        └── player/
            ├── GestureOverlay.tsx   # Left (bright) / Right (vol) / Horiz (seek)
            ├── PlayerHud.tsx        # Minimal HUD feedback
            ├── TimeBar.tsx          # Single-line seekbar
            └── PlayerControls.tsx   # Separated minimal floating control icons
```

---

## 3. Implementation Tasks

- [ ] Setup root `package.json`, `app.json`, `tsconfig.json` for single `streamx` app.
- [ ] Implement embedded metadata engines (`animeMetadata.ts` & `movieMetadata.ts` with strict anime exclusion).
- [ ] Implement embedded stream resolvers (`megaPlayScraper.ts`, `cloudstreamProvider.ts` with CNC.json support, `stremioProvider.ts`, `nuviaProvider.ts`).
- [ ] Implement Glass Neumorphic UI theme tokens and design system (`tokens.ts`, `ui.tsx`).
- [ ] Build `HomeScreen` matching concept UI (top avatar + search, mode toggle, hero carousel, category shelves, floating dock).
- [ ] Build `DetailsScreen` matching concept UI (preview video, match score, prolog, circular cast portraits, season/episode list).
- [ ] Implement `PlayerScreen` with `@lunarr/vlc-player`, MX Player swipe gestures, single-line seekbar, and scale modes (Fit, Stretch, Zoom).
- [ ] Implement Android Kotlin Native Module `StreamResolverModule.kt`.
- [ ] Verify complete end-to-end functionality with tests.
