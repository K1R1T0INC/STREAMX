import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  PanResponder,
  Pressable,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Video, {
  VLCHardwareDecoder,
  VLCPlayerProps,
  VLCPlayerRef,
  VLCPlayerTracks,
  VLCResizeMode,
} from '@lunarr/vlc-player';
import * as Brightness from 'expo-brightness';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EpisodeItem, MediaItem } from '../types/media';
import { SkipInterval, StreamSource, SubtitleTrack } from '../types/stream';
import { OfflineDownloadItem, useAppStore } from '../state/store';
import { StreamEngine } from '../core/streamEngine';
import { NativeStreamResolver } from '../services/nativeResolver';
import { C, R } from '../theme/tokens';
import { Glass, NeuIcon, T } from '../theme/ui';
import { ExoVideo, ExoVideoRef, ExoVideoSource } from '../components/player/ExoVideo';
import { TimeBar } from '../components/player/TimeBar';
import { PlayerHud } from '../components/player/PlayerHud';
import {
  AudioPanel,
  EpisodesPanel,
  PlayerPanelType,
  ScaleMode,
  ScalePanel,
  SpeedPanel,
  SubtitlesPanel,
} from '../components/player/PlayerPanels';

const formatTime = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
};

// Memoized VLC Video fallback surface
const MemoizedVLCVideo = React.memo(
  React.forwardRef<VLCPlayerRef, VLCPlayerProps>((props, ref) => (
    <Video ref={ref} {...props} />
  ))
);

interface PlayerScreenProps {
  item: MediaItem;
  season?: number;
  episode?: number;
  audioPreference?: 'sub' | 'dub';
  initialSource?: StreamSource;
  initialSources?: StreamSource[];
  initialSubtitles?: SubtitleTrack[];
  offlineDownload?: OfflineDownloadItem;
  initialSeekSec?: number;
  onChangeEpisode?: (season: number, episode: number) => void;
  onOpenSourcePicker?: () => void;
  onBack: () => void;
}

export function PlayerScreen({
  item: initialItem,
  season = 1,
  episode = 1,
  audioPreference = 'sub',
  initialSource,
  initialSources,
  initialSubtitles,
  offlineDownload,
  initialSeekSec,
  onChangeEpisode,
  onBack,
}: PlayerScreenProps) {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const screenW = Math.max(winWidth, winHeight);
  const screenH = Math.min(winWidth, winHeight);

  const { saveProgress, getProgress } = useAppStore();
  const exoRef = useRef<ExoVideoRef>(null);
  const vlcRef = useRef<VLCPlayerRef>(null);

  const [item, setItem] = useState<MediaItem>(initialItem);
  useEffect(() => {
    setItem(initialItem);
  }, [initialItem]);

  // Dual Media Engine: Media3 ExoPlayer (primary zero-copy 4K HW) + LibVLC Full-HW fallback
  const [playerEngine, setPlayerEngine] = useState<'exo' | 'vlc'>('exo');
  const playerEngineRef = useRef<'exo' | 'vlc'>('exo');
  playerEngineRef.current = playerEngine;

  const activePlayer = useCallback(
    () => (playerEngineRef.current === 'exo' ? exoRef.current : vlcRef.current),
    []
  );

  // Playback Source State
  const initialOfflinePath =
    offlineDownload?.status === 'completed' ? offlineDownload.localPath : '';
  const initialOfflineUri =
    initialOfflinePath && !initialOfflinePath.startsWith('file://')
      ? `file://${initialOfflinePath}`
      : initialOfflinePath;

  const [streamUrl, setStreamUrl] = useState<string>(
    initialOfflineUri || initialSource?.url || ''
  );
  const [streamHeaders, setStreamHeaders] = useState<Record<string, string>>(
    initialOfflineUri
      ? {}
      : initialSource?.headers || (initialSource?.referer ? { Referer: initialSource.referer } : {})
  );
  const [isLocalFile, setIsLocalFile] = useState<boolean>(!!initialOfflineUri);
  const [allSources, setAllSources] = useState<StreamSource[]>(initialSources || []);
  const [externalSubtitles, setExternalSubtitles] = useState<SubtitleTrack[]>(
    offlineDownload?.localSubtitles?.length
      ? offlineDownload.localSubtitles
      : initialSubtitles || []
  );
  const [activeExternalSubUrl, setActiveExternalSubUrl] = useState<string | null>(null);
  const [skipIntervals, setSkipIntervals] = useState<SkipInterval | undefined>(undefined);
  const [hwDecoderMode, setHwDecoderMode] = useState<VLCHardwareDecoder>(
    VLCHardwareDecoder.Full
  );

  // Playback Controls State
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(!(initialOfflineUri || initialSource?.url));
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(initialSeekSec || 0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  // MX Player Scale, Aspect & Pinch-to-Zoom/Pan
  const [scaleMode, setScaleMode] = useState<ScaleMode>('contain');
  const [aspectRatio, setAspectRatio] = useState<string | null>(null);
  const [pinchZoom, setPinchZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [pinchZoomHud, setPinchZoomHud] = useState<number | null>(null);

  // Overlay Controls & Panels
  const [showControls, setShowControls] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [activePanel, setActivePanel] = useState<PlayerPanelType>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // MX Player Gesture HUDs
  const [volumeBoost, setVolumeBoost] = useState(100); // 0..200
  const [volumeHud, setVolumeHud] = useState<number | null>(null);
  const [brightnessHud, setBrightnessHud] = useState<number | null>(null);
  const [seekHud, setSeekHud] = useState<{ target: number; delta: number } | null>(null);
  const [scrubbingTime, setScrubbingTime] = useState<number | null>(null);
  const [speedPlayActive, setSpeedPlayActive] = useState(false);
  const [doubleTapIndicator, setDoubleTapIndicator] = useState<{
    side: 'left' | 'right';
    seconds: number;
  } | null>(null);

  // Tracks + Delays
  const [tracks, setTracks] = useState<VLCPlayerTracks>({
    audio: [],
    audioIndex: -1,
    subtitle: [],
    subtitleIndex: -1,
  });
  const [subDelayMs, setSubDelayMs] = useState(0);
  const [audioDelayMs, setAudioDelayMs] = useState(0);
  const [subFontSize, setSubFontSize] = useState(16);

  // Persistent Refs
  const currentTimeRef = useRef(initialSeekSec || 0);
  const durationRef = useRef(0);
  const pausedRef = useRef(false);
  const playbackRateRef = useRef(1);
  const pinchZoomRef = useRef(1);
  const panOffsetRef = useRef({ x: 0, y: 0 });
  const isLockedRef = useRef(false);
  const activePanelRef = useRef<PlayerPanelType>(null);
  const screenWRef = useRef(screenW);
  const screenHRef = useRef(screenH);

  const initialWindowBrightness = useRef(-1);
  const brightnessNorm = useRef(0.68);
  const volumeRef = useRef(100);
  const lastVolSyncAt = useRef(0);
  const lastBrightSyncAt = useRef(0);

  const ignoreProgressUntilRef = useRef(0);
  const resumeAppliedRef = useRef(false);
  const engineResumeSecRef = useRef(0);
  const enginePosSecRef = useRef(0);
  const autoSubAppliedRef = useRef(false);
  const engineFallbackAttemptedRef = useRef(false);
  const hwFallbackAttemptedRef = useRef(false);
  const animeProviderRef = useRef<'zoko' | 'onyx'>('zoko');
  const subtitleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tracksTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  currentTimeRef.current = currentTime;
  durationRef.current = duration;
  pausedRef.current = paused;
  playbackRateRef.current = playbackRate;
  pinchZoomRef.current = pinchZoom;
  panOffsetRef.current = panOffset;
  isLockedRef.current = isLocked;
  activePanelRef.current = activePanel;
  screenWRef.current = screenW;
  screenHRef.current = screenH;

  const currentEpisodeTitle = useMemo(() => {
    if (offlineDownload?.episodeTitle) return offlineDownload.episodeTitle;
    const match = item.episodes?.find(
      (ep) => (ep.seasonNumber || 1) === season && ep.episodeNumber === episode
    );
    return match?.title;
  }, [offlineDownload, item.episodes, season, episode]);

  const persistProgressSnapshot = useCallback(
    (posSec: number, durSec: number) => {
      if (durSec > 10 && posSec >= 3) {
        saveProgress({
          itemId: item.id,
          type: item.type,
          season,
          episode,
          episodeTitle: currentEpisodeTitle,
          positionSec: posSec,
          durationSec: durSec,
          updatedAt: Date.now(),
          item,
        });
      }
    },
    [item, season, episode, currentEpisodeTitle, saveProgress]
  );

  // Unified Hardware (0..100%) + Software Boost (101..200%) volume setter
  const applyHybridVolume = useCallback((nextVol: number, force = false) => {
    const clamped = Math.min(200, Math.max(0, nextVol));
    volumeRef.current = clamped;
    setVolumeBoost(clamped);

    const now = Date.now();
    if (!force && now - lastVolSyncAt.current < 28) return;
    lastVolSyncAt.current = now;

    const hwFraction = clamped <= 100 ? clamped / 100 : 1.0;
    NativeStreamResolver.setSystemVolume(hwFraction).catch(() => {});
  }, []);

  // Unified Window Brightness setter
  const applyWindowBrightness = useCallback((norm: number, force = false) => {
    const clampedNorm = Math.min(1, Math.max(0.01, norm));
    brightnessNorm.current = clampedNorm;

    const now = Date.now();
    if (!force && now - lastBrightSyncAt.current < 24) return;
    lastBrightSyncAt.current = now;

    const curved = Math.max(0.015, Math.pow(clampedNorm, 1.8));
    NativeStreamResolver.setWindowBrightness(curved).catch(() => {
      Brightness.setBrightnessAsync(curved).catch(() => {});
    });
  }, []);

  // Unified Optimistic Seek
  const commitSeek = useCallback(
    (rawTarget: number) => {
      const dur = durationRef.current;
      const clamped = Math.min(
        dur > 0 ? Math.max(0, dur - 0.5) : 999999,
        Math.max(0, rawTarget)
      );
      ignoreProgressUntilRef.current = Date.now() + 750;
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      activePlayer()?.seek(clamped);
    },
    [activePlayer]
  );

  // Landscape Orientation + Initial Window Brightness & Hardware System Volume
  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});

    NativeStreamResolver.getWindowBrightness()
      .then((b) => {
        initialWindowBrightness.current = b;
        const effective = b >= 0 ? b : 0.55;
        brightnessNorm.current = Math.min(1, Math.max(0.05, Math.pow(effective, 1 / 1.8)));
      })
      .catch(() => {
        Brightness.getBrightnessAsync()
          .then((b) => {
            initialWindowBrightness.current = b;
            brightnessNorm.current = Math.min(1, Math.max(0.05, Math.pow(b, 1 / 1.8)));
          })
          .catch(() => {});
      });

    NativeStreamResolver.getSystemVolume()
      .then((frac) => {
        const volPct = Math.round(Math.min(1, Math.max(0, frac)) * 100);
        volumeRef.current = volPct;
        setVolumeBoost(volPct);
      })
      .catch(() => {});

    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
      if (initialWindowBrightness.current >= -1) {
        NativeStreamResolver.setWindowBrightness(initialWindowBrightness.current).catch(() => {
          if (initialWindowBrightness.current > 0) {
            Brightness.setBrightnessAsync(initialWindowBrightness.current).catch(() => {});
          }
        });
      }
    };
  }, []);

  // Resolve Stream when offlineDownload/initialSource not supplied, or on episode change
  useEffect(() => {
    resumeAppliedRef.current = false;
    engineResumeSecRef.current = 0;
    enginePosSecRef.current = 0;
    autoSubAppliedRef.current = false;
    engineFallbackAttemptedRef.current = false;
    hwFallbackAttemptedRef.current = false;
    ignoreProgressUntilRef.current = 0;
    setPlayerEngine('exo');
    setHwDecoderMode(VLCHardwareDecoder.Full);
    setActiveExternalSubUrl(null);
    setDuration(0);
    durationRef.current = 0;

    if (subtitleTimerRef.current) clearTimeout(subtitleTimerRef.current);
    tracksTimersRef.current.forEach(clearTimeout);
    tracksTimersRef.current = [];

    if (offlineDownload?.status === 'completed' && offlineDownload.localPath) {
      const localUri = offlineDownload.localPath.startsWith('file://')
        ? offlineDownload.localPath
        : `file://${offlineDownload.localPath}`;
      setIsLocalFile(true);
      setStreamUrl(localUri);
      setStreamHeaders({});
      setExternalSubtitles(offlineDownload.localSubtitles || []);
      setAllSources([]);
      setLoading(false);
      setError(null);
      return;
    }

    setIsLocalFile(false);

    if (initialSource?.url) {
      setStreamUrl(initialSource.url);
      setStreamHeaders(
        initialSource.headers || (initialSource.referer ? { Referer: initialSource.referer } : {})
      );
      setAllSources(initialSources || [initialSource]);
      setExternalSubtitles(initialSubtitles || []);
      setLoading(false);
      setError(null);
      return;
    }

    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      setStreamUrl('');
      try {
        if (item.type === 'anime') {
          const resp = await StreamEngine.getInstance().getAnimeStream(
            Number(item.anilistId || item.id),
            episode,
            audioPreference,
            item.malId
          );
          if (!active) return;
          if (resp.success && resp.sources.length > 0) {
            animeProviderRef.current = resp.provider?.toLowerCase().includes('onyx')
              ? 'onyx'
              : 'zoko';
            setStreamUrl(resp.sources[0].url);
            setStreamHeaders(resp.sources[0].headers || {});
            setAllSources(resp.sources);
            setExternalSubtitles(resp.subtitles || []);
            setSkipIntervals(resp.skip);
          } else {
            throw new Error(resp.error || 'No playable Zoko or Onyx stream found.');
          }
        } else {
          const resp = await StreamEngine.getInstance().getMovieStream(item, season, episode);
          if (!active) return;
          if (resp.success && resp.sources.length > 0) {
            setStreamUrl(resp.sources[0].url);
            setStreamHeaders(
              resp.sources[0].headers ||
                (resp.sources[0].referer ? { Referer: resp.sources[0].referer } : {})
            );
            setAllSources(resp.sources);
            setExternalSubtitles(resp.subtitles || []);
          } else {
            throw new Error(resp.error || 'No playable streams found from active sources.');
          }
        }
      } catch (e: any) {
        if (active) setError(e?.message || 'Error resolving video stream');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      if (subtitleTimerRef.current) clearTimeout(subtitleTimerRef.current);
      tracksTimersRef.current.forEach(clearTimeout);
    };
  }, [item.id, item.type, season, episode, audioPreference, initialSource, offlineDownload]);

  // Automatic silent fallback from Zoko to Onyx when Zoko fails during playback
  const triggerOnyxFallback = useCallback(async () => {
    if (item.type !== 'anime' || isLocalFile || animeProviderRef.current === 'onyx') {
      return false;
    }
    animeProviderRef.current = 'onyx';
    resumeAppliedRef.current = false;
    enginePosSecRef.current = 0;
    engineFallbackAttemptedRef.current = false;
    hwFallbackAttemptedRef.current = false;
    autoSubAppliedRef.current = false;
    setPlayerEngine('exo');
    setHwDecoderMode(VLCHardwareDecoder.Full);
    setLoading(true);
    setError(null);
    setActiveExternalSubUrl(null);
    try {
      const onyxResp = await StreamEngine.getInstance().getOnyxFallbackStream(
        Number(item.anilistId || item.id),
        episode,
        audioPreference
      );
      if (onyxResp.success && onyxResp.sources.length > 0) {
        setStreamUrl(onyxResp.sources[0].url);
        setStreamHeaders(onyxResp.sources[0].headers || {});
        setAllSources(onyxResp.sources);
        setExternalSubtitles(onyxResp.subtitles || []);
        setSkipIntervals(onyxResp.skip);
        return true;
      }
      setLoading(false);
      setError(onyxResp.error || 'Both Zoko and Onyx failed for this episode.');
      return false;
    } catch {
      setLoading(false);
      setError('Both Zoko and Onyx failed for this episode.');
      return false;
    }
  }, [item.type, item.anilistId, item.id, isLocalFile, episode, audioPreference]);

  // Periodically save Continue Watching progress
  useEffect(() => {
    const interval = setInterval(() => {
      persistProgressSnapshot(currentTimeRef.current, durationRef.current);
    }, 5000);
    return () => {
      clearInterval(interval);
      persistProgressSnapshot(currentTimeRef.current, durationRef.current);
    };
  }, [persistProgressSnapshot]);

  // Auto-hide HUD controls
  const resetHideTimer = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (!paused && !isLocked && activePanel === null) {
      hideTimer.current = setTimeout(() => {
        setShowControls(false);
      }, 3600);
    }
  }, [paused, isLocked, activePanel]);

  useEffect(() => {
    resetHideTimer();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [showControls, paused, activePanel, resetHideTimer]);

  const refreshTracks = useCallback(() => {
    activePlayer()?.getTracks();
  }, [activePlayer]);

  const applyExternalSubtitleSafe = useCallback(
    async (sub: SubtitleTrack) => {
      if (!sub?.url) return;
      try {
        setActiveExternalSubUrl(sub.url);
        if (sub.url.startsWith('file://')) {
          activePlayer()?.setSubtitleFile(sub.url);
        } else {
          const cachedFileUri = await NativeStreamResolver.downloadSubtitleToCache(
            sub.url,
            sub.referer || streamHeaders.Referer || streamHeaders.referer
          );
          if (cachedFileUri) {
            activePlayer()?.setSubtitleFile(cachedFileUri);
          }
        }
      } catch {}
    },
    [streamHeaders, activePlayer]
  );

  const tryApplyInitialResume = useCallback(
    (knownDuration: number) => {
      if (resumeAppliedRef.current || knownDuration <= 5) return;
      const saved = getProgress(item.id, season, episode);
      const target =
        engineResumeSecRef.current > 3
          ? engineResumeSecRef.current
          : initialSeekSec && initialSeekSec > 5
          ? initialSeekSec
          : saved && saved.positionSec > 10
          ? saved.positionSec
          : 0;

      resumeAppliedRef.current = true;
      if (target > 3 && target < knownDuration * 0.95 && Math.abs(enginePosSecRef.current - target) > 3) {
        commitSeek(target);
      }
    },
    [getProgress, item.id, season, episode, initialSeekSec, commitSeek]
  );

  const bufferWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearLoadingSafe = useCallback(() => {
    if (bufferWatchdogRef.current) {
      clearTimeout(bufferWatchdogRef.current);
      bufferWatchdogRef.current = null;
    }
    setLoading(false);
  }, []);

  const handleOnPlaying = useCallback(() => {
    clearLoadingSafe();
    refreshTracks();
    tracksTimersRef.current.forEach(clearTimeout);
    tracksTimersRef.current = [
      setTimeout(refreshTracks, 1000),
      setTimeout(refreshTracks, 2800),
    ];

    if (durationRef.current > 5) {
      tryApplyInitialResume(durationRef.current);
    }

    if (!autoSubAppliedRef.current && externalSubtitles.length > 0) {
      autoSubAppliedRef.current = true;
      const preferred =
        externalSubtitles.find((s) => s.isDefault) ||
        externalSubtitles.find((s) => s.lang.toLowerCase().startsWith('en')) ||
        externalSubtitles[0];
      if (preferred?.url) {
        subtitleTimerRef.current = setTimeout(() => {
          applyExternalSubtitleSafe(preferred);
        }, 850);
      }
    }
  }, [refreshTracks, tryApplyInitialResume, externalSubtitles, applyExternalSubtitleSafe]);

  // Next Episode target (Anime & TV Shows)
  const nextEpisodeTarget = useMemo(() => {
    if (item.type === 'movie') return null;
    const eps = item.episodes || [];
    if (eps.length > 0) {
      const idx = eps.findIndex(
        (ep) => (ep.seasonNumber || 1) === season && ep.episodeNumber === episode
      );
      if (idx >= 0 && idx + 1 < eps.length) {
        return {
          season: eps[idx + 1].seasonNumber || season,
          episode: eps[idx + 1].episodeNumber,
        };
      }
    }
    const maxEp = item.totalEpisodes || 0;
    if (item.type === 'anime' && (maxEp === 0 || episode < maxEp)) {
      return { season: 1, episode: episode + 1 };
    }
    if (item.type === 'tv') {
      return { season, episode: episode + 1 };
    }
    return null;
  }, [item, season, episode]);

  const handleNextEpisode = useCallback(() => {
    if (!nextEpisodeTarget || !onChangeEpisode) return;
    persistProgressSnapshot(currentTimeRef.current, durationRef.current);
    setActivePanel(null);
    onChangeEpisode(nextEpisodeTarget.season, nextEpisodeTarget.episode);
  }, [nextEpisodeTarget, onChangeEpisode, persistProgressSnapshot]);

  // Device-exact Scale cycling: Fit -> Stretch -> Zoom (Crop) -> 100% -> Fit
  const cycleScaleMode = () => {
    setPinchZoom(1);
    setPanOffset({ x: 0, y: 0 });
    setScaleMode((prev) =>
      prev === 'contain'
        ? 'stretch'
        : prev === 'stretch'
        ? 'cover'
        : prev === 'cover'
        ? 'center'
        : 'contain'
    );
    resetHideTimer();
  };

  const getScaleLabel = () => {
    if (scaleMode === 'contain') return 'Fit';
    if (scaleMode === 'stretch') return 'Stretch';
    if (scaleMode === 'cover') return 'Zoom';
    return '100%';
  };

  // Skip Intro / Outro for Anime
  const activeSkipAction = useMemo(() => {
    if (!skipIntervals) return null;
    if (
      skipIntervals.introStart != null &&
      skipIntervals.introEnd != null &&
      currentTime >= skipIntervals.introStart &&
      currentTime < skipIntervals.introEnd - 1
    ) {
      return { label: 'Skip Intro', target: skipIntervals.introEnd };
    }
    if (
      skipIntervals.outroStart != null &&
      skipIntervals.outroEnd != null &&
      currentTime >= skipIntervals.outroStart &&
      currentTime < skipIntervals.outroEnd - 1
    ) {
      return { label: 'Skip Outro', target: skipIntervals.outroEnd };
    }
    return null;
  }, [skipIntervals, currentTime]);

  // Stable Sources for ExoPlayer & LibVLC fallback
  const refHeader = streamHeaders.Referer || streamHeaders.referer || '';
  const uaHeader =
    streamHeaders['User-Agent'] ||
    streamHeaders['user-agent'] ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

  const exoSource: ExoVideoSource | undefined = useMemo(() => {
    if (!streamUrl) return undefined;
    return {
      uri: streamUrl,
      headers: streamHeaders,
    };
  }, [streamUrl, streamHeaders]);

  const vlcInitOptions = useMemo(() => [`--http-user-agent=${uaHeader}`], [uaHeader]);

  const vlcMediaOptions = useMemo(() => {
    const opts = [
      ':network-caching=3500',
      ':http-reconnect=true',
      `:freetype-rel-fontsize=${subFontSize}`,
    ];
    if (refHeader) opts.push(`:http-referrer=${refHeader}`);
    return opts;
  }, [refHeader, subFontSize]);

  const vlcSource = useMemo(() => {
    if (!streamUrl) return undefined;
    return {
      uri: streamUrl,
      isNetwork: !isLocalFile,
      autoplay: true,
      hwDecoderEnabled: hwDecoderMode,
      initOptions: vlcInitOptions,
      mediaOptions: vlcMediaOptions,
    };
  }, [streamUrl, isLocalFile, hwDecoderMode, vlcInitOptions, vlcMediaOptions]);

  // MX Player Multi-Touch + Gesture PanResponder Engine
  const gestureRef = useRef({
    mode: 'none' as 'none' | 'brightness' | 'volume' | 'seek' | 'pinch' | 'speedplay',
    startX: 0,
    startY: 0,
    startTime: 0,
    startBrightNorm: 0.68,
    startVol: 100,
    pinchStartDist: 0,
    pinchStartZoom: 1,
    pinchStartMidX: 0,
    pinchStartMidY: 0,
    panStartX: 0,
    panStartY: 0,
    lastTapAt: 0,
    lastTapSide: 'center' as 'left' | 'right' | 'center',
    doubleTapAccumSec: 0,
    singleTapTimer: null as ReturnType<typeof setTimeout> | null,
    doubleTapResetTimer: null as ReturnType<typeof setTimeout> | null,
    longPressTimer: null as ReturnType<typeof setTimeout> | null,
    hudClearTimer: null as ReturnType<typeof setTimeout> | null,
    savedRateBeforeHold: 1,
    seekTarget: 0,
    hasMoved: false,
  });

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => activePanelRef.current === null,
      onMoveShouldSetPanResponder: () => activePanelRef.current === null,
      onPanResponderGrant: (e) => {
        const g = gestureRef.current;
        const touches = e.nativeEvent.touches || [];
        g.hasMoved = false;

        if (g.longPressTimer) {
          clearTimeout(g.longPressTimer);
          g.longPressTimer = null;
        }

        if (!isLockedRef.current && touches.length >= 2) {
          g.mode = 'pinch';
          const dx = touches[0].pageX - touches[1].pageX;
          const dy = touches[0].pageY - touches[1].pageY;
          g.pinchStartDist = Math.hypot(dx, dy) || 1;
          g.pinchStartZoom = pinchZoomRef.current;
          g.pinchStartMidX = (touches[0].pageX + touches[1].pageX) / 2;
          g.pinchStartMidY = (touches[0].pageY + touches[1].pageY) / 2;
          g.panStartX = panOffsetRef.current.x;
          g.panStartY = panOffsetRef.current.y;
          return;
        }

        g.mode = 'none';
        g.startX = e.nativeEvent.pageX;
        g.startY = e.nativeEvent.pageY;
        g.startTime = currentTimeRef.current;
        g.startBrightNorm = brightnessNorm.current;
        g.startVol = volumeRef.current;
        g.seekTarget = currentTimeRef.current;

        if (!isLockedRef.current && !pausedRef.current) {
          g.longPressTimer = setTimeout(() => {
            if (!g.hasMoved && g.mode === 'none') {
              g.mode = 'speedplay';
              g.savedRateBeforeHold = playbackRateRef.current;
              setPlaybackRate(2.0);
              setSpeedPlayActive(true);
            }
          }, 420);
        }
      },
      onPanResponderMove: (e, gs) => {
        if (isLockedRef.current) return;
        const g = gestureRef.current;
        const touches = e.nativeEvent.touches || [];
        const sW = screenWRef.current;
        const sH = screenHRef.current;

        if (Math.abs(gs.dx) > 8 || Math.abs(gs.dy) > 8) {
          g.hasMoved = true;
          if (g.longPressTimer) {
            clearTimeout(g.longPressTimer);
            g.longPressTimer = null;
          }
        }

        if (touches.length >= 2) {
          if (g.mode !== 'pinch') {
            g.mode = 'pinch';
            const dx = touches[0].pageX - touches[1].pageX;
            const dy = touches[0].pageY - touches[1].pageY;
            g.pinchStartDist = Math.hypot(dx, dy) || 1;
            g.pinchStartZoom = pinchZoomRef.current;
            g.pinchStartMidX = (touches[0].pageX + touches[1].pageX) / 2;
            g.pinchStartMidY = (touches[0].pageY + touches[1].pageY) / 2;
            g.panStartX = panOffsetRef.current.x;
            g.panStartY = panOffsetRef.current.y;
          } else {
            const dx = touches[0].pageX - touches[1].pageX;
            const dy = touches[0].pageY - touches[1].pageY;
            const dist = Math.hypot(dx, dy) || 1;
            const nextZoom = Math.min(3.0, Math.max(1.0, g.pinchStartZoom * (dist / g.pinchStartDist)));
            const midX = (touches[0].pageX + touches[1].pageX) / 2;
            const midY = (touches[0].pageY + touches[1].pageY) / 2;
            const maxPanX = ((nextZoom - 1) * sW) / 2;
            const maxPanY = ((nextZoom - 1) * sH) / 2;
            setPinchZoom(nextZoom);
            setPinchZoomHud(nextZoom);
            if (nextZoom <= 1.02) {
              setPanOffset({ x: 0, y: 0 });
            } else {
              setPanOffset({
                x: Math.max(-maxPanX, Math.min(maxPanX, g.panStartX + (midX - g.pinchStartMidX))),
                y: Math.max(-maxPanY, Math.min(maxPanY, g.panStartY + (midY - g.pinchStartMidY))),
              });
            }
          }
          return;
        }

        if (g.mode === 'speedplay' || g.mode === 'pinch') return;

        const { dx, dy } = gs;
        if (g.mode === 'none') {
          if (g.startY < 24 || g.startY > sH - 24) return;
          if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.15) {
            g.mode = 'seek';
          } else if (Math.abs(dy) > 14) {
            g.mode = g.startX < sW * 0.5 ? 'brightness' : 'volume';
          }
        }

        if (g.mode === 'brightness') {
          const norm = Math.min(1, Math.max(0.01, g.startBrightNorm - dy / (sH * 0.65)));
          applyWindowBrightness(norm, false);
          setBrightnessHud(norm * 100);
        } else if (g.mode === 'volume') {
          const nextVol = Math.min(200, Math.max(0, g.startVol - (dy / (sH * 0.65)) * 200));
          applyHybridVolume(nextVol, false);
          setVolumeHud(nextVol);
        } else if (g.mode === 'seek') {
          const dur = durationRef.current || 3600;
          const delta = (dx / sW) * Math.min(150, Math.max(60, dur * 0.15));
          const target = Math.min(
            dur > 0 ? Math.max(0, dur - 0.5) : 99999,
            Math.max(0, g.startTime + delta)
          );
          g.seekTarget = target;
          setSeekHud({ target, delta: target - g.startTime });
          setScrubbingTime(target);
        }
      },
      onPanResponderRelease: (e, gs) => {
        const g = gestureRef.current;
        if (g.longPressTimer) {
          clearTimeout(g.longPressTimer);
          g.longPressTimer = null;
        }

        if (g.mode === 'speedplay') {
          setPlaybackRate(g.savedRateBeforeHold);
          setSpeedPlayActive(false);
          g.mode = 'none';
          return;
        }

        if (g.mode === 'pinch') {
          setTimeout(() => setPinchZoomHud(null), 700);
          g.mode = 'none';
          return;
        }

        if (!isLockedRef.current && g.mode === 'seek') {
          commitSeek(g.seekTarget);
          setSeekHud(null);
          setScrubbingTime(null);
          g.mode = 'none';
          return;
        }

        if (g.mode === 'brightness' || g.mode === 'volume') {
          if (g.mode === 'brightness') {
            applyWindowBrightness(brightnessNorm.current, true);
          } else {
            applyHybridVolume(volumeRef.current, true);
          }
          if (g.hudClearTimer) clearTimeout(g.hudClearTimer);
          g.hudClearTimer = setTimeout(() => {
            setVolumeHud(null);
            setBrightnessHud(null);
          }, 650);
          g.mode = 'none';
          return;
        }

        if (g.mode === 'none' && Math.abs(gs.dx) < 8 && Math.abs(gs.dy) < 8) {
          if (isLockedRef.current) {
            setShowControls((s) => !s);
            return;
          }

          const now = Date.now();
          const tapX = e.nativeEvent.pageX;
          const sW = screenWRef.current;
          const side: 'left' | 'right' | 'center' =
            tapX < sW * 0.34 ? 'left' : tapX > sW * 0.66 ? 'right' : 'center';

          if (now - g.lastTapAt < 340 && g.lastTapSide === side) {
            if (g.singleTapTimer) {
              clearTimeout(g.singleTapTimer);
              g.singleTapTimer = null;
            }
            g.lastTapAt = now;

            if (side === 'center') {
              setPaused((p) => !p);
              g.doubleTapAccumSec = 0;
            } else {
              const step = side === 'left' ? -10 : 10;
              g.doubleTapAccumSec += 10;
              commitSeek(currentTimeRef.current + step);
              setDoubleTapIndicator({ side, seconds: g.doubleTapAccumSec });

              if (g.doubleTapResetTimer) clearTimeout(g.doubleTapResetTimer);
              g.doubleTapResetTimer = setTimeout(() => {
                g.doubleTapAccumSec = 0;
                setDoubleTapIndicator(null);
              }, 1000);
            }
          } else {
            g.lastTapAt = now;
            g.lastTapSide = side;
            if (g.singleTapTimer) clearTimeout(g.singleTapTimer);
            g.singleTapTimer = setTimeout(() => {
              setShowControls((s) => !s);
              g.singleTapTimer = null;
            }, 260);
          }
        }
        g.mode = 'none';
      },
    })
  ).current;

  const handleSeek = useCallback(
    (time: number) => {
      commitSeek(time);
      setScrubbingTime(null);
      resetHideTimer();
    },
    [commitSeek, resetHideTimer]
  );

  const handleSkip = useCallback(
    (seconds: number) => {
      commitSeek(currentTimeRef.current + seconds);
      resetHideTimer();
    },
    [commitSeek, resetHideTimer]
  );

  const handleBack = useCallback(() => {
    persistProgressSnapshot(currentTimeRef.current, durationRef.current);
    onBack();
  }, [persistProgressSnapshot, onBack]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activePanelRef.current !== null) {
        setActivePanel(null);
        return true;
      }
      if (isLockedRef.current) {
        setShowControls(true);
        return true;
      }
      handleBack();
      return true;
    });
    return () => sub.remove();
  }, [handleBack]);

  // Unified Callbacks across ExoPlayer & LibVLC
  const handleEngineProgress = useCallback(
    (e: { currentTime: number; duration: number }) => {
      if (e.duration > 0 && durationRef.current !== e.duration) {
        durationRef.current = e.duration;
        setDuration(e.duration);
        tryApplyInitialResume(e.duration);
      }
      clearLoadingSafe();

      if (Date.now() < ignoreProgressUntilRef.current) return;

      enginePosSecRef.current = e.currentTime;
      currentTimeRef.current = e.currentTime;
      setCurrentTime(e.currentTime);
    },
    [tryApplyInitialResume, clearLoadingSafe]
  );

  const handleEngineLoad = useCallback(
    (e: { duration: number }) => {
      if (e.duration > 0) {
        durationRef.current = e.duration;
        setDuration(e.duration);
        tryApplyInitialResume(e.duration);
      }
      clearLoadingSafe();
    },
    [tryApplyInitialResume, clearLoadingSafe]
  );

  const handleEngineBuffer = useCallback(
    (e?: { isBuffering?: boolean }) => {
      const buffering = e && typeof e.isBuffering === 'boolean' ? e.isBuffering : true;
      if (!buffering) {
        clearLoadingSafe();
        return;
      }
      setLoading(true);
      if (bufferWatchdogRef.current) clearTimeout(bufferWatchdogRef.current);
      // Never get stuck showing a loading spinner once playback duration is established
      bufferWatchdogRef.current = setTimeout(() => {
        if (durationRef.current > 0) {
          setLoading(false);
        }
      }, 3200);
    },
    [clearLoadingSafe]
  );

  const switchToVlcFallback = useCallback(() => {
    engineResumeSecRef.current = currentTimeRef.current;
    enginePosSecRef.current = 0;
    resumeAppliedRef.current = false;
    autoSubAppliedRef.current = false;
    engineFallbackAttemptedRef.current = true;
    setPlayerEngine('vlc');
    setHwDecoderMode(VLCHardwareDecoder.Full);
    setLoading(true);
    setError(null);
  }, []);

  const handleEngineEnd = useCallback(() => {
    const dur = durationRef.current;
    const pos = currentTimeRef.current;
    const genuinelyEnded = dur > 20 && pos >= Math.max(20, dur * 0.82);

    if (!genuinelyEnded) {
      if (playerEngineRef.current === 'exo' && !engineFallbackAttemptedRef.current) {
        switchToVlcFallback();
        return;
      }
      if (item.type === 'anime' && !isLocalFile && animeProviderRef.current === 'zoko') {
        triggerOnyxFallback();
        return;
      }
      setLoading(false);
      setError('Stream stopped before finishing. Please try again.');
      return;
    }

    persistProgressSnapshot(dur, dur);
    if (nextEpisodeTarget && onChangeEpisode) {
      handleNextEpisode();
    } else {
      onBack();
    }
  }, [
    switchToVlcFallback,
    item.type,
    isLocalFile,
    triggerOnyxFallback,
    persistProgressSnapshot,
    nextEpisodeTarget,
    onChangeEpisode,
    handleNextEpisode,
    onBack,
  ]);

  const handleEngineError = useCallback(() => {
    if (playerEngineRef.current === 'exo' && !engineFallbackAttemptedRef.current) {
      switchToVlcFallback();
      return;
    }
    if (
      playerEngineRef.current === 'vlc' &&
      !hwFallbackAttemptedRef.current &&
      hwDecoderMode !== VLCHardwareDecoder.Disabled
    ) {
      hwFallbackAttemptedRef.current = true;
      setHwDecoderMode(VLCHardwareDecoder.Disabled);
      setLoading(true);
      setError(null);
      return;
    }
    if (item.type === 'anime' && !isLocalFile && animeProviderRef.current === 'zoko') {
      triggerOnyxFallback();
      return;
    }
    setLoading(false);
    setError('Stream failed to play. Please go back and pick another file.');
  }, [switchToVlcFallback, hwDecoderMode, item.type, isLocalFile, triggerOnyxFallback]);

  const handleEngineTracks = useCallback((t: VLCPlayerTracks) => {
    setTracks(t);
  }, []);

  const resizeModeValue: VLCResizeMode = scaleMode as VLCResizeMode;
  const vlcAspectOverride =
    scaleMode === 'stretch'
      ? `${Math.round(Math.max(screenW, screenH))}:${Math.round(Math.min(screenW, screenH))}`
      : aspectRatio || undefined;
  const effectiveVolume = Math.round(volumeBoost);
  const vlcSoftwareVolume = Math.round(volumeBoost > 100 ? volumeBoost : 100);
  const hasPinchTransform = pinchZoom !== 1 || panOffset.x !== 0 || panOffset.y !== 0;
  const horizPad = Math.max(24, insets.left + 10, insets.right + 10);

  return (
    <View style={styles.container}>
      <StatusBar hidden />

      {/* Video Surface: Media3 ExoPlayer (primary zero-lag 4K & device-exact scaling) OR LibVLC fallback */}
      {streamUrl ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            hasPinchTransform
              ? {
                  transform: [
                    { translateX: panOffset.x },
                    { translateY: panOffset.y },
                    { scale: pinchZoom },
                  ],
                }
              : undefined,
          ]}
        >
          {playerEngine === 'exo' && exoSource ? (
            <ExoVideo
              ref={exoRef}
              key={`exo-${streamUrl}`}
              style={StyleSheet.absoluteFill}
              source={exoSource}
              paused={paused}
              rate={playbackRate}
              volume={effectiveVolume}
              resizeMode={resizeModeValue}
              subFontSize={subFontSize}
              subDelayMs={subDelayMs}
              onLoad={handleEngineLoad}
              onPlaying={handleOnPlaying}
              onProgress={handleEngineProgress}
              onBuffer={handleEngineBuffer}
              onEnd={handleEngineEnd}
              onError={handleEngineError}
              onTracks={handleEngineTracks}
            />
          ) : vlcSource ? (
            <MemoizedVLCVideo
              ref={vlcRef}
              key={`vlc-${streamUrl}-${hwDecoderMode}`}
              style={StyleSheet.absoluteFill}
              source={vlcSource}
              paused={paused}
              rate={playbackRate}
              volume={vlcSoftwareVolume}
              resizeMode={resizeModeValue}
              autoAspectRatio={false}
              videoAspectRatio={vlcAspectOverride}
              showNowPlaying={false}
              continueAudioInBackground={false}
              progressUpdateInterval={250}
              onPlaying={handleOnPlaying}
              onProgress={handleEngineProgress}
              onLoad={handleEngineLoad}
              onBuffer={(e: any) =>
                handleEngineBuffer({
                  isBuffering: typeof e?.isBuffering === 'boolean' ? e.isBuffering : false,
                })
              }
              onEnd={handleEngineEnd}
              onError={handleEngineError}
              onTracks={handleEngineTracks}
            />
          ) : null}
        </View>
      ) : null}

      {/* Multi-Touch & MX Gesture Capture Layer */}
      <View style={StyleSheet.absoluteFill} {...panResponder.panHandlers} />

      {/* Borderless MX Player Visual Gesture Overlays */}
      <PlayerHud
        volume={volumeHud}
        brightness={brightnessHud}
        seekTime={seekHud}
        pinchZoom={pinchZoomHud}
        speedPlay={speedPlayActive}
        doubleTapIndicator={doubleTapIndicator}
      />

      {/* Buffering Indicator */}
      {loading && (
        <View pointerEvents="none" style={styles.centerOverlay}>
          <ActivityIndicator size="large" color={C.accent} />
        </View>
      )}

      {/* Error Overlay */}
      {error && (
        <View style={styles.centerOverlay}>
          <Glass radius={R.m} elevated style={styles.errorGlass}>
            <NeuIcon name="warning-outline" size={28} color={C.accent} accentGlow style={{ marginBottom: 6 }} />
            <T size={14} w="bold" align="center">
              Playback Error
            </T>
            <T size={12} color={C.textMuted} align="center" style={{ marginTop: 4 }}>
              {error}
            </T>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Pressable onPress={handleBack} style={styles.errBtn}>
                <T size={12} w="bold">Go Back</T>
              </Pressable>
            </View>
          </Glass>
        </View>
      )}

      {/* Skip Intro / Outro Floating Action */}
      {activeSkipAction && !isLocked && (
        <Pressable
          onPress={() => handleSeek(activeSkipAction.target!)}
          style={styles.skipPillWrap}
        >
          <View style={styles.skipInlineRow}>
            <T size={13} w="bold" color={C.text} style={styles.textShadow}>
              {activeSkipAction.label}
            </T>
            <NeuIcon name="play-skip-forward" size={16} color={C.accent} accentGlow />
          </View>
        </Pressable>
      )}

      {/* Independent Bare Controls (ZERO Background Docks / Boxes / Circles) */}
      {showControls && (
        <View
          pointerEvents="box-none"
          style={[styles.controlsOverlay, { paddingHorizontal: horizPad }]}
        >
          {/* Top Bar */}
          <View pointerEvents="box-none" style={styles.topBar}>
            {!isLocked ? (
              <Pressable onPress={handleBack} style={styles.bareHitBox} hitSlop={10}>
                <NeuIcon name="chevron-back" size={24} color={C.accentGreen} />
              </Pressable>
            ) : (
              <Pressable onPress={() => setIsLocked(false)} style={styles.bareHitBox} hitSlop={10}>
                <NeuIcon name="lock-closed" size={22} color={C.accent} accentGlow />
              </Pressable>
            )}

            {!isLocked && (
              <View style={styles.titleWrap}>
                {isLocalFile && (
                  <NeuIcon
                    name="cloud-done-outline"
                    size={15}
                    color={C.accentGreen}
                    style={{ marginRight: 6 }}
                  />
                )}
                <T size={14} w="bold" numberOfLines={1} style={styles.textShadow}>
                  {item.title}
                  {item.type === 'tv'
                    ? ` • S${season} E${episode}`
                    : item.type === 'anime'
                    ? ` • Ep ${episode} (${audioPreference.toUpperCase()})`
                    : ''}
                </T>
              </View>
            )}

            {!isLocked && (
              <View style={styles.topRightControls}>
                {/* Episodes Button (Anime & TV Shows) */}
                {(item.type === 'anime' || item.type === 'tv') && (
                  <Pressable
                    onPress={() => setActivePanel('episodes')}
                    style={styles.bareHitBox}
                    hitSlop={8}
                  >
                    <NeuIcon name="list-outline" size={21} color={C.accentGreen} />
                  </Pressable>
                )}

                {/* Next Episode Button (Anime & TV Shows) */}
                {nextEpisodeTarget && (
                  <Pressable
                    onPress={handleNextEpisode}
                    style={styles.bareHitBox}
                    hitSlop={8}
                  >
                    <NeuIcon name="play-skip-forward-outline" size={21} color={C.accentGreen} />
                  </Pressable>
                )}

                {/* Multi-Audio Button (STRICTLY Movies/Shows ONLY, NEVER Anime!) */}
                {item.type !== 'anime' && (
                  <Pressable
                    onPress={() => setActivePanel('audio')}
                    style={styles.bareHitBox}
                    hitSlop={8}
                  >
                    <NeuIcon name="musical-notes-outline" size={20} color={C.accentGreen} />
                  </Pressable>
                )}

                {/* Subtitles Button */}
                <Pressable
                  onPress={() => setActivePanel('subtitles')}
                  style={styles.bareHitBox}
                  hitSlop={8}
                >
                  <NeuIcon
                    name="chatbox-ellipses-outline"
                    size={20}
                    color={
                      activeExternalSubUrl || tracks.subtitleIndex >= 0 ? C.accent : C.accentGreen
                    }
                    active={!!activeExternalSubUrl || tracks.subtitleIndex >= 0}
                  />
                </Pressable>

                {/* Playback Speed */}
                <Pressable
                  onPress={() => setActivePanel('speed')}
                  style={styles.bareHitBox}
                  hitSlop={8}
                >
                  <T size={13} w="bold" style={styles.textShadow}>
                    {playbackRate}x
                  </T>
                </Pressable>

                {/* Scale Mode (Fit / Stretch / Zoom / 100%) */}
                <Pressable
                  onPress={cycleScaleMode}
                  onLongPress={() => setActivePanel('scale')}
                  style={styles.bareInlineBtn}
                  hitSlop={8}
                >
                  <NeuIcon name="scan-outline" size={18} color={C.accentGreen} />
                  <T size={12} w="bold" style={styles.textShadow}>
                    {getScaleLabel()}
                  </T>
                </Pressable>

                {/* Screen Lock */}
                <Pressable
                  onPress={() => setIsLocked(true)}
                  style={styles.bareHitBox}
                  hitSlop={8}
                >
                  <NeuIcon name="lock-open-outline" size={19} color={C.accentGreen} />
                </Pressable>
              </View>
            )}
          </View>

          {/* Center Controls — Pure Independent Floating Icons */}
          {!isLocked && (
            <View pointerEvents="box-none" style={styles.centerControlsRow}>
              <Pressable onPress={() => handleSkip(-10)} style={styles.centerIconHit} hitSlop={14}>
                <NeuIcon name="play-back" size={28} color={C.accentGreen} />
              </Pressable>

              <Pressable
                onPress={() => setPaused((p) => !p)}
                style={styles.centerIconHit}
                hitSlop={16}
              >
                <NeuIcon
                  name={paused ? 'play' : 'pause'}
                  size={44}
                  color={C.accent}
                  accentGlow
                />
              </Pressable>

              <Pressable onPress={() => handleSkip(10)} style={styles.centerIconHit} hitSlop={14}>
                <NeuIcon name="play-forward" size={28} color={C.accentGreen} />
              </Pressable>
            </View>
          )}

          {/* Single-Line TimeBar */}
          {!isLocked && (
            <View pointerEvents="box-none" style={styles.bottomBar}>
              <View style={styles.timeRow}>
                <T size={12} color={C.text} w="bold" style={styles.textShadow}>
                  {formatTime(scrubbingTime !== null ? scrubbingTime : currentTime)}
                </T>
                <T size={12} color={C.textSecondary} w="bold" style={styles.textShadow}>
                  {formatTime(duration)}
                </T>
              </View>

              <TimeBar
                currentTime={currentTime}
                duration={duration}
                scrubTime={scrubbingTime}
                onSeek={handleSeek}
                onScrubStart={() => resetHideTimer()}
                onScrubMove={(t) => {
                  setScrubbingTime(t);
                  resetHideTimer();
                }}
              />
            </View>
          )}
        </View>
      )}

      {/* Side Modal Glass Panels */}
      {activePanel === 'episodes' && (
        <EpisodesPanel
          mediaType={item.type}
          tmdbId={item.tmdbId ? Number(item.tmdbId) : undefined}
          fallbackBackdrop={item.backdropUrl}
          episodes={item.episodes || []}
          seasons={item.seasons}
          currentSeason={season}
          currentEpisode={episode}
          onSelectEpisode={(s, ep) => {
            if (onChangeEpisode) onChangeEpisode(s, ep);
          }}
          onUpdateEpisodes={(eps: EpisodeItem[]) =>
            setItem((prev) => ({ ...prev, episodes: eps }))
          }
          onClose={() => setActivePanel(null)}
        />
      )}

      {activePanel === 'subtitles' && (
        <SubtitlesPanel
          tracks={tracks}
          externalSubtitles={externalSubtitles}
          activeExternalUrl={activeExternalSubUrl}
          subDelayMs={subDelayMs}
          subFontSize={subFontSize}
          onSelectEmbeddedSub={(id) => {
            setActiveExternalSubUrl(null);
            setTracks((prev) => ({ ...prev, subtitleIndex: id }));
            activePlayer()?.selectSubtitleTrack(id);
          }}
          onSelectExternalSub={(sub) => {
            applyExternalSubtitleSafe(sub);
          }}
          onDisableSub={() => {
            setActiveExternalSubUrl(null);
            setTracks((prev) => ({ ...prev, subtitleIndex: -1 }));
            activePlayer()?.selectSubtitleTrack(-1);
          }}
          onChangeDelay={(ms) => {
            setSubDelayMs(ms);
            if (playerEngineRef.current === 'vlc') {
              vlcRef.current?.setSubtitleDelay(ms * 1000);
            }
          }}
          onChangeFontSize={(sz) => {
            setSubFontSize(sz);
          }}
          onClose={() => setActivePanel(null)}
        />
      )}

      {/* Multi-Audio Panel: strictly NEVER mounted for anime */}
      {activePanel === 'audio' && item.type !== 'anime' && (
        <AudioPanel
          tracks={tracks}
          allSources={allSources}
          activeSourceUrl={streamUrl}
          audioDelayMs={audioDelayMs}
          volumeBoost={volumeBoost}
          onSelectAudioTrack={(id) => {
            resumeAppliedRef.current = true;
            setTracks((prev) => ({ ...prev, audioIndex: id }));
            activePlayer()?.selectAudioTrack(id);
            setTimeout(() => {
              refreshTracks();
              setLoading(false);
            }, 900);
          }}
          onSelectAlternateSource={() => {}}
          onChangeAudioDelay={(ms) => {
            setAudioDelayMs(ms);
            if (playerEngineRef.current === 'vlc') {
              vlcRef.current?.setAudioDelay(ms * 1000);
            }
          }}
          onChangeVolumeBoost={(vol) => {
            applyHybridVolume(vol, true);
          }}
          onClose={() => setActivePanel(null)}
        />
      )}

      {activePanel === 'scale' && (
        <ScalePanel
          scaleMode={scaleMode}
          aspectRatio={aspectRatio}
          pinchZoom={pinchZoom}
          onChangeScale={(m) => {
            setPinchZoom(1);
            setPanOffset({ x: 0, y: 0 });
            setAspectRatio(null);
            setScaleMode(m);
          }}
          onChangeAspect={(ar) => {
            setAspectRatio(ar);
            if (ar) {
              if (playerEngineRef.current === 'vlc') {
                vlcRef.current?.changeVideoAspectRatio(ar);
              }
            } else {
              setScaleMode('contain');
            }
          }}
          onResetZoom={() => {
            setPinchZoom(1);
            setPanOffset({ x: 0, y: 0 });
          }}
          onClose={() => setActivePanel(null)}
        />
      )}

      {activePanel === 'speed' && (
        <SpeedPanel
          rate={playbackRate}
          onChangeRate={(r) => setPlaybackRate(r)}
          onClose={() => setActivePanel(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  controlsOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'space-between',
    paddingVertical: 18,
    zIndex: 20,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  bareHitBox: {
    paddingHorizontal: 6,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bareInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  titleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },
  topRightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  centerControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 54,
  },
  centerIconHit: {
    padding: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomBar: {
    width: '100%',
    paddingBottom: 6,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  centerOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
  },
  errorGlass: {
    padding: 20,
    borderRadius: R.m,
    alignItems: 'center',
    maxWidth: 320,
  },
  errBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  skipPillWrap: {
    position: 'absolute',
    right: 28,
    bottom: 70,
    zIndex: 40,
  },
  skipInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    padding: 6,
  },
  iconShadow: {
    textShadowColor: 'rgba(0, 0, 0, 0.92)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  textShadow: {
    textShadowColor: 'rgba(0, 0, 0, 0.92)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
});
