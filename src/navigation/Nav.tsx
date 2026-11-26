import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { MediaItem } from '../types/media';
import { StreamSource, SubtitleTrack } from '../types/stream';
import { OfflineDownloadItem, useAppStore, WatchProgress } from '../state/store';
import { HomeScreen } from '../screens/HomeScreen';
import { DetailsScreen } from '../screens/DetailsScreen';
import { StreamSelectScreen } from '../screens/StreamSelectScreen';
import { PlayerScreen } from '../screens/PlayerScreen';
import { SearchScreen } from '../screens/SearchScreen';
import { DownloadsScreen } from '../screens/DownloadsScreen';
import { LibraryScreen } from '../screens/LibraryScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { BottomDock } from '../components/BottomDock';
import { C, R, S } from '../theme/tokens';
import { Glass, NeuIcon, T } from '../theme/ui';
import { downloadAndInstallUpdate, useAppUpdater } from '../services/appUpdater';

type ScreenView = 'main' | 'details' | 'sources' | 'player' | 'settings';

export function RootNavigator() {
  const { activeTab, setActiveTab, preferredAnimeAudio, getDownloadFor } = useAppStore();
  const updater = useAppUpdater(true);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [currentView, setCurrentView] = useState<ScreenView>('main');
  const [returnTarget, setReturnTarget] = useState<ScreenView>('main');
  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);
  const [sourceParams, setSourceParams] = useState<{
    item: MediaItem;
    season: number;
    episode: number;
    initialSeekSec?: number;
  } | null>(null);
  const [playerParams, setPlayerParams] = useState<{
    item: MediaItem;
    season: number;
    episode: number;
    audioPreference: 'sub' | 'dub';
    selectedSource?: StreamSource;
    allSources?: StreamSource[];
    subtitles?: SubtitleTrack[];
    offlineDownload?: OfflineDownloadItem;
    initialSeekSec?: number;
  } | null>(null);

  const handleSelectMedia = useCallback((item: MediaItem) => {
    setSelectedMedia(item);
    setCurrentView('details');
  }, []);

  const handlePlayOffline = useCallback(
    (dl: OfflineDownloadItem, initialSeekSec?: number) => {
      setPlayerParams({
        item: dl.item,
        season: dl.season || 1,
        episode: dl.episode || 1,
        audioPreference: dl.audioPreference || preferredAnimeAudio,
        offlineDownload: dl,
        initialSeekSec,
      });
      setCurrentView('player');
    },
    [preferredAnimeAudio]
  );

  const handlePlayMedia = useCallback(
    (
      item: MediaItem,
      season: number = 1,
      episode: number = 1,
      audioPreference: 'sub' | 'dub' = preferredAnimeAudio,
      initialSeekSec?: number
    ) => {
      const completedDl = getDownloadFor(item.id, season, episode);
      if (completedDl?.status === 'completed') {
        handlePlayOffline(completedDl, initialSeekSec);
        return;
      }

      if (item.type === 'anime') {
        setPlayerParams({
          item,
          season,
          episode,
          audioPreference,
          initialSeekSec,
        });
        setCurrentView('player');
      } else {
        setSelectedMedia(item);
        setSourceParams({ item, season, episode, initialSeekSec });
        setCurrentView('sources');
      }
    },
    [preferredAnimeAudio, getDownloadFor, handlePlayOffline]
  );

  const handleResumeMedia = useCallback(
    (prog: WatchProgress) => {
      const season = prog.season || 1;
      const episode = prog.episode || 1;
      const resumeSec =
        prog.positionSec > 5 && (prog.durationSec <= 0 || prog.positionSec < prog.durationSec * 0.95)
          ? prog.positionSec
          : undefined;

      const dl = getDownloadFor(prog.itemId, season, episode);
      if (dl?.status === 'completed') {
        handlePlayOffline(dl, resumeSec);
        return;
      }

      const media: MediaItem = prog.item || {
        id: prog.itemId,
        title: prog.episodeTitle || 'Resume Playback',
        type: prog.type,
        posterUrl: '',
        backdropUrl: '',
        releaseDate: '',
        releaseYear: '',
        voteAverage: 0,
        matchScore: 90,
        durationText: '',
        ageRating: '',
        qualityBadge: 'HD',
        overview: '',
        genres: [],
      };

      handlePlayMedia(media, season, episode, preferredAnimeAudio, resumeSec);
    },
    [getDownloadFor, handlePlayOffline, handlePlayMedia, preferredAnimeAudio]
  );

  // Android Hardware Back Navigation
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (currentView === 'player') {
        // PlayerScreen handles its own hardware BackHandler to flush progress
        return false;
      }
      if (currentView === 'settings') {
        setCurrentView(returnTarget);
        return true;
      }
      if (currentView === 'sources') {
        setCurrentView(selectedMedia ? 'details' : 'main');
        return true;
      }
      if (currentView === 'details') {
        setCurrentView('main');
        return true;
      }
      if (activeTab !== 'home') {
        setActiveTab('home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [currentView, returnTarget, selectedMedia, activeTab, setActiveTab]);

  const handlePickedMovieStream = (
    source: StreamSource,
    allSources: StreamSource[],
    subtitles: SubtitleTrack[],
    season: number,
    episode: number
  ) => {
    if (!sourceParams) return;
    setPlayerParams({
      item: sourceParams.item,
      season,
      episode,
      audioPreference: 'sub',
      selectedSource: source,
      allSources,
      subtitles,
      initialSeekSec: sourceParams.initialSeekSec,
    });
    setCurrentView('player');
  };

  if (currentView === 'player' && playerParams) {
    return (
      <PlayerScreen
        item={playerParams.item}
        season={playerParams.season}
        episode={playerParams.episode}
        audioPreference={playerParams.audioPreference}
        initialSource={playerParams.selectedSource}
        initialSources={playerParams.allSources}
        initialSubtitles={playerParams.subtitles}
        offlineDownload={playerParams.offlineDownload}
        initialSeekSec={playerParams.initialSeekSec}
        onChangeEpisode={(nextSeason, nextEpisode) => {
          setPlayerParams((prev) => {
            if (!prev) return prev;
            const nextOffline = getDownloadFor(prev.item.id, nextSeason, nextEpisode);
            return {
              ...prev,
              season: nextSeason,
              episode: nextEpisode,
              selectedSource: undefined,
              allSources: undefined,
              subtitles: undefined,
              initialSeekSec: undefined,
              offlineDownload:
                nextOffline?.status === 'completed' ? nextOffline : undefined,
            };
          });
        }}
        onOpenSourcePicker={
          playerParams.item.type !== 'anime' && !playerParams.offlineDownload
            ? () => {
                setSourceParams({
                  item: playerParams.item,
                  season: playerParams.season,
                  episode: playerParams.episode,
                });
                setCurrentView('sources');
              }
            : undefined
        }
        onBack={() =>
          setCurrentView(
            !playerParams.offlineDownload &&
              playerParams.item.type !== 'anime' &&
              sourceParams
              ? 'sources'
              : selectedMedia
              ? 'details'
              : 'main'
          )
        }
      />
    );
  }

  if (currentView === 'sources' && sourceParams) {
    return (
      <StreamSelectScreen
        item={sourceParams.item}
        season={sourceParams.season}
        episode={sourceParams.episode}
        initialSeekSec={sourceParams.initialSeekSec}
        onBack={() => setCurrentView(selectedMedia ? 'details' : 'main')}
        onSelectStream={handlePickedMovieStream}
        onPlayOffline={(dl) => handlePlayOffline(dl, sourceParams.initialSeekSec)}
      />
    );
  }

  if (currentView === 'details' && selectedMedia) {
    return (
      <DetailsScreen
        item={selectedMedia}
        onBack={() => setCurrentView('main')}
        onPlay={handlePlayMedia}
        onPlayOffline={handlePlayOffline}
      />
    );
  }

  if (currentView === 'settings') {
    return <SettingsScreen onBack={() => setCurrentView(returnTarget)} />;
  }

  return (
    <View style={styles.container}>
      {activeTab === 'home' ? (
        <HomeScreen
          onSelectMedia={handleSelectMedia}
          onPlayMedia={(item) => handlePlayMedia(item, 1, 1, preferredAnimeAudio)}
          onResumeMedia={handleResumeMedia}
          onOpenSearch={() => setActiveTab('search')}
          onOpenSettings={() => {
            setReturnTarget('main');
            setCurrentView('settings');
          }}
        />
      ) : activeTab === 'search' ? (
        <SearchScreen onSelectMedia={handleSelectMedia} />
      ) : activeTab === 'downloads' ? (
        <DownloadsScreen
          onPlayOffline={(dl) => handlePlayOffline(dl)}
          onSelectMedia={handleSelectMedia}
        />
      ) : (
        <LibraryScreen
          onSelectMedia={handleSelectMedia}
          onResumeMedia={handleResumeMedia}
          onOpenDownloadsTab={() => setActiveTab('downloads')}
        />
      )}

      {/* Floating In-App Update Notification Pill */}
      {!updateBannerDismissed && (updater.updateInfo?.hasUpdate || updater.downloading) && (
        <View style={styles.updatePillWrap}>
          <Glass radius={R.pill} style={styles.updatePill}>
            <Pressable
              onPress={() => {
                setReturnTarget('main');
                setCurrentView('settings');
              }}
              style={styles.updatePillMain}
            >
              <NeuIcon name="cloud-download-outline" size={17} color={C.accent} accentGlow />
              <T size={12} w="bold" numberOfLines={1} style={{ flex: 1 }}>
                {updater.downloading
                  ? `Downloading StreamX ${updater.updateInfo?.tagName || ''} (${Math.round(updater.progress * 100)}%)`
                  : `Update ${updater.updateInfo?.tagName} ready`}
              </T>
            </Pressable>
            {!updater.downloading && (
              <Pressable
                onPress={() => {
                  downloadAndInstallUpdate().catch(() => {});
                }}
                style={styles.updateActionBtn}
              >
                <T size={11} w="bold" color={C.accent}>
                  Update
                </T>
              </Pressable>
            )}
            <Pressable onPress={() => setUpdateBannerDismissed(true)} style={styles.updateCloseBtn}>
              <NeuIcon name="close" size={15} color={C.textMuted} />
            </Pressable>
          </Glass>
        </View>
      )}

      {/* Floating Glass Bottom Navigation Dock */}
      <BottomDock />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  updatePillWrap: {
    position: 'absolute',
    left: S.l,
    right: S.l,
    bottom: 84,
    zIndex: 180,
    alignItems: 'center',
  },
  updatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    gap: 8,
    width: '100%',
  },
  updatePillMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  updateActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.42)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.8)',
  },
  updateCloseBtn: {
    padding: 4,
  },
});
