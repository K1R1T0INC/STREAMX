import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MediaItem } from '../types/media';
import { StreamSource, SubtitleTrack } from '../types/stream';
import { OfflineDownloaderService } from '../services/offlineDownloader';

export type SectionMode = 'anime' | 'movie';
export type TabKey = 'home' | 'search' | 'downloads' | 'library';

export interface WatchProgress {
  itemId: string | number;
  type: 'anime' | 'movie' | 'tv';
  season?: number;
  episode?: number;
  episodeTitle?: string;
  positionSec: number;
  durationSec: number;
  updatedAt: number;
  item?: MediaItem;
}

export interface OfflineDownloadItem {
  id: string;
  item: MediaItem;
  season: number;
  episode: number;
  episodeTitle?: string;
  audioPreference?: 'sub' | 'dub';
  quality: string;
  serverName: string;
  remoteUrl: string;
  localPath: string;
  localSubtitles: SubtitleTrack[];
  isM3U8: boolean;
  status: 'downloading' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  bytesDownloaded: number;
  totalBytes: number;
  createdAt: number;
  error?: string;
}

interface AppStoreContextType {
  storeReady: boolean;
  activeSection: SectionMode;
  setActiveSection: (mode: SectionMode) => void;
  activeTab: TabKey;
  setActiveTab: (tab: TabKey) => void;
  watchlist: MediaItem[];
  addToWatchlist: (item: MediaItem) => void;
  removeFromWatchlist: (id: string | number) => void;
  isWatchlisted: (id: string | number) => boolean;
  history: WatchProgress[];
  saveProgress: (progress: WatchProgress) => void;
  removeProgress: (itemId: string | number, season?: number, episode?: number) => void;
  getProgress: (itemId: string | number, season?: number, episode?: number) => WatchProgress | undefined;
  downloads: OfflineDownloadItem[];
  enqueueDownload: (params: {
    item: MediaItem;
    season?: number;
    episode?: number;
    episodeTitle?: string;
    audioPreference?: 'sub' | 'dub';
    source: StreamSource;
    subtitles?: SubtitleTrack[];
  }) => Promise<OfflineDownloadItem | null>;
  cancelOrDeleteDownload: (id: string) => Promise<void>;
  getDownloadFor: (itemId: string | number, season?: number, episode?: number) => OfflineDownloadItem | undefined;
  preferredAnimeAudio: 'sub' | 'dub';
  setPreferredAnimeAudio: (pref: 'sub' | 'dub') => void;
}

const AppStoreContext = createContext<AppStoreContextType | null>(null);

export function buildDownloadId(itemId: string | number, type: string, season = 1, episode = 1) {
  return `${type}_${itemId}_s${season}_e${episode}`;
}

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const [storeReady, setStoreReady] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionMode>('movie');
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [watchlist, setWatchlist] = useState<MediaItem[]>([]);
  const [history, setHistory] = useState<WatchProgress[]>([]);
  const [downloads, setDownloads] = useState<OfflineDownloadItem[]>([]);
  const [preferredAnimeAudio, setPreferredAnimeAudio] = useState<'sub' | 'dub'>('sub');

  useEffect(() => {
    (async () => {
      try {
        const [
          storedSection,
          storedWatchlist,
          storedHistory,
          storedDownloads,
          storedPref,
        ] = await Promise.all([
          AsyncStorage.getItem('streamx_active_section'),
          AsyncStorage.getItem('streamx_watchlist'),
          AsyncStorage.getItem('streamx_history'),
          AsyncStorage.getItem('streamx_downloads'),
          AsyncStorage.getItem('streamx_anime_audio_pref'),
        ]);

        if (storedSection === 'anime' || storedSection === 'movie') {
          setActiveSection(storedSection);
        }
        if (storedWatchlist) setWatchlist(JSON.parse(storedWatchlist));
        if (storedHistory) setHistory(JSON.parse(storedHistory));
        if (storedDownloads) {
          const parsedDl: OfflineDownloadItem[] = JSON.parse(storedDownloads);
          const normalized = parsedDl.map((d) =>
            d.status === 'downloading'
              ? { ...d, status: 'failed' as const, error: 'Interrupted when app closed' }
              : d
          );
          setDownloads(normalized);
        }
        if (storedPref === 'sub' || storedPref === 'dub') {
          setPreferredAnimeAudio(storedPref);
        }
      } catch {
      } finally {
        setStoreReady(true);
      }
    })();
  }, []);

  // Subscribe to native Kotlin download progress events
  useEffect(() => {
    const unsub = OfflineDownloaderService.subscribe((ev) => {
      setDownloads((prev) => {
        const idx = prev.findIndex((d) => d.id === ev.id);
        if (idx < 0) return prev;
        if (ev.status === 'cancelled') {
          const filtered = prev.filter((d) => d.id !== ev.id);
          AsyncStorage.setItem('streamx_downloads', JSON.stringify(filtered)).catch(() => {});
          return filtered;
        }
        let nextSubs = prev[idx].localSubtitles;
        if (ev.localSubtitlesJson) {
          try {
            const parsed = JSON.parse(ev.localSubtitlesJson);
            if (Array.isArray(parsed) && parsed.length > 0) nextSubs = parsed;
          } catch {}
        }
        const updated: OfflineDownloadItem = {
          ...prev[idx],
          status: ev.status,
          progress: ev.progress,
          bytesDownloaded: ev.bytesDownloaded || prev[idx].bytesDownloaded,
          totalBytes: ev.totalBytes || prev[idx].totalBytes,
          localPath: ev.localPath || prev[idx].localPath,
          localSubtitles: nextSubs,
          error: ev.error,
        };
        const next = [...prev];
        next[idx] = updated;
        if (ev.status !== 'downloading' || Math.round(ev.progress * 100) % 10 === 0) {
          AsyncStorage.setItem('streamx_downloads', JSON.stringify(next)).catch(() => {});
        }
        return next;
      });
    });
    return unsub;
  }, []);

  const handleSetSection = useCallback((mode: SectionMode) => {
    setActiveSection(mode);
    AsyncStorage.setItem('streamx_active_section', mode).catch(() => {});
  }, []);

  const addToWatchlist = useCallback((item: MediaItem) => {
    setWatchlist((prev) => {
      if (prev.some((i) => i.id === item.id)) return prev;
      const next = [item, ...prev];
      AsyncStorage.setItem('streamx_watchlist', JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const removeFromWatchlist = useCallback((id: string | number) => {
    setWatchlist((prev) => {
      const next = prev.filter((i) => i.id !== id);
      AsyncStorage.setItem('streamx_watchlist', JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const isWatchlisted = useCallback(
    (id: string | number) => watchlist.some((i) => i.id === id),
    [watchlist]
  );

  const saveProgress = useCallback((progress: WatchProgress) => {
    setHistory((prev) => {
      const existing = prev.find(
        (p) =>
          String(p.itemId) === String(progress.itemId) &&
          (p.season || 1) === (progress.season || 1) &&
          (p.episode || 1) === (progress.episode || 1)
      );
      const merged: WatchProgress = {
        ...progress,
        item: progress.item || existing?.item,
        episodeTitle: progress.episodeTitle || existing?.episodeTitle,
      };
      const filtered = prev.filter(
        (p) =>
          !(
            String(p.itemId) === String(progress.itemId) &&
            (p.season || 1) === (progress.season || 1) &&
            (p.episode || 1) === (progress.episode || 1)
          )
      );
      const next = [merged, ...filtered].slice(0, 60);
      AsyncStorage.setItem('streamx_history', JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const removeProgress = useCallback(
    (itemId: string | number, season?: number, episode?: number) => {
      setHistory((prev) => {
        const next = prev.filter(
          (p) =>
            !(
              String(p.itemId) === String(itemId) &&
              (season === undefined || (p.season || 1) === season) &&
              (episode === undefined || (p.episode || 1) === episode)
            )
        );
        AsyncStorage.setItem('streamx_history', JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    []
  );

  const getProgress = useCallback(
    (itemId: string | number, season?: number, episode?: number) => {
      return history.find(
        (p) =>
          String(p.itemId) === String(itemId) &&
          (season === undefined || (p.season || 1) === season) &&
          (episode === undefined || (p.episode || 1) === episode)
      );
    },
    [history]
  );

  const enqueueDownload = useCallback(
    async ({
      item,
      season = 1,
      episode = 1,
      episodeTitle,
      audioPreference = 'sub',
      source,
      subtitles = [],
    }: {
      item: MediaItem;
      season?: number;
      episode?: number;
      episodeTitle?: string;
      audioPreference?: 'sub' | 'dub';
      source: StreamSource;
      subtitles?: SubtitleTrack[];
    }): Promise<OfflineDownloadItem | null> => {
      const id = buildDownloadId(item.id, item.type, season, episode);
      const res = await OfflineDownloaderService.startDownload({
        id,
        url: source.url,
        isM3U8: Boolean(source.isM3U8 || source.url.toLowerCase().includes('.m3u8')),
        headers:
          source.headers || (source.referer ? { Referer: source.referer } : undefined),
        subtitles,
      });
      if (!res) return null;

      const entry: OfflineDownloadItem = {
        id,
        item,
        season,
        episode,
        episodeTitle,
        audioPreference,
        quality: source.quality || 'Auto',
        serverName: source.serverName || 'Stream',
        remoteUrl: source.url,
        localPath: res.localPath,
        localSubtitles: [],
        isM3U8: Boolean(source.isM3U8 || source.url.toLowerCase().includes('.m3u8')),
        status: 'downloading',
        progress: 0.01,
        bytesDownloaded: 0,
        totalBytes: 0,
        createdAt: Date.now(),
      };

      setDownloads((prev) => {
        const next = [entry, ...prev.filter((d) => d.id !== id)];
        AsyncStorage.setItem('streamx_downloads', JSON.stringify(next)).catch(() => {});
        return next;
      });
      return entry;
    },
    []
  );

  const cancelOrDeleteDownload = useCallback(async (id: string) => {
    await OfflineDownloaderService.deleteDownload(id);
    setDownloads((prev) => {
      const next = prev.filter((d) => d.id !== id);
      AsyncStorage.setItem('streamx_downloads', JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const getDownloadFor = useCallback(
    (itemId: string | number, season = 1, episode = 1) => {
      return downloads.find(
        (d) =>
          String(d.item.id) === String(itemId) &&
          d.season === season &&
          d.episode === episode
      );
    },
    [downloads]
  );

  const handleSetAnimeAudio = useCallback((pref: 'sub' | 'dub') => {
    setPreferredAnimeAudio(pref);
    AsyncStorage.setItem('streamx_anime_audio_pref', pref).catch(() => {});
  }, []);

  return (
    <AppStoreContext.Provider
      value={{
        storeReady,
        activeSection,
        setActiveSection: handleSetSection,
        activeTab,
        setActiveTab,
        watchlist,
        addToWatchlist,
        removeFromWatchlist,
        isWatchlisted,
        history,
        saveProgress,
        removeProgress,
        getProgress,
        downloads,
        enqueueDownload,
        cancelOrDeleteDownload,
        getDownloadFor,
        preferredAnimeAudio,
        setPreferredAnimeAudio: handleSetAnimeAudio,
      }}
    >
      {children}
    </AppStoreContext.Provider>
  );
}

export function useAppStore() {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppStoreProvider');
  return ctx;
}
