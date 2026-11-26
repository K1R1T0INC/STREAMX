import React, { useState, useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { EpisodeItem, MediaItem } from '../types/media';
import { C, R, S } from '../theme/tokens';
import { Badge, Glass, NeuIcon, T } from '../theme/ui';
import { OfflineDownloadItem, useAppStore } from '../state/store';
import { AnimeMetadataService } from '../core/animeMetadata';
import { MovieMetadataService } from '../core/movieMetadata';
import { StreamEngine } from '../core/streamEngine';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const PREVIEW_HEIGHT = 280;

const formatShortTime = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
};

interface DetailsScreenProps {
  item: MediaItem;
  onBack: () => void;
  onPlay: (
    item: MediaItem,
    season?: number,
    episode?: number,
    audio?: 'sub' | 'dub',
    initialSeekSec?: number
  ) => void;
  onPlayOffline?: (download: OfflineDownloadItem) => void;
}

export function DetailsScreen({
  item: initialItem,
  onBack,
  onPlay,
  onPlayOffline,
}: DetailsScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    watchlist,
    addToWatchlist,
    removeFromWatchlist,
    preferredAnimeAudio,
    setPreferredAnimeAudio,
    history,
    getProgress,
    getDownloadFor,
    enqueueDownload,
    cancelOrDeleteDownload,
  } = useAppStore();

  const [item, setItem] = useState<MediaItem>(initialItem);
  const [selectedAudio, setSelectedAudio] = useState<'sub' | 'dub'>(preferredAnimeAudio);
  const [resolvingDlKey, setResolvingDlKey] = useState<string | null>(null);

  const isSaved = watchlist.some((i) => i.id === item.id);

  // Fetch full details if needed
  useEffect(() => {
    let active = true;
    (async () => {
      if (item.type === 'anime') {
        const details = await AnimeMetadataService.getInstance().getDetails(Number(item.id));
        if (active && details) setItem(details);
      } else {
        const details = await MovieMetadataService.getInstance().getDetails(
          Number(item.id),
          item.type
        );
        if (active && details) setItem(details);
      }
    })();
    return () => {
      active = false;
    };
  }, [item.id, item.type]);

  const toggleWatchlist = () => {
    if (isSaved) {
      removeFromWatchlist(item.id);
    } else {
      addToWatchlist(item);
    }
  };

  // Determine Continue Watching / Resume target for primary Play button
  const primaryTarget = useMemo(() => {
    const latest = history.find((h) => String(h.itemId) === String(item.id));
    if (latest) {
      const canResume =
        latest.positionSec > 10 &&
        (latest.durationSec <= 0 || latest.positionSec < latest.durationSec * 0.94);
      if (canResume) {
        return {
          season: latest.season || 1,
          episode: latest.episode || 1,
          seekSec: latest.positionSec,
          isResume: true,
        };
      }
    }
    return { season: 1, episode: 1, seekSec: 0, isResume: false };
  }, [history, item.id]);

  const primaryOfflineDl = getDownloadFor(
    item.id,
    primaryTarget.season,
    primaryTarget.episode
  );

  const playButtonLabel = useMemo(() => {
    const prefix = primaryOfflineDl?.status === 'completed' ? 'Play Offline' : 'Play';
    if (primaryTarget.isResume) {
      if (item.type === 'tv') {
        return `Resume S${primaryTarget.season} E${primaryTarget.episode} • ${formatShortTime(
          primaryTarget.seekSec
        )}`;
      }
      if (item.type === 'anime') {
        return `Resume Ep ${primaryTarget.episode} • ${formatShortTime(primaryTarget.seekSec)}`;
      }
      return `Resume • ${formatShortTime(primaryTarget.seekSec)}`;
    }
    if (primaryOfflineDl?.status === 'completed') {
      return item.type === 'tv'
        ? `Play Offline (S${primaryTarget.season} E${primaryTarget.episode})`
        : item.type === 'anime'
        ? `Play Offline (Ep ${primaryTarget.episode})`
        : 'Play Offline';
    }
    return prefix;
  }, [primaryOfflineDl, primaryTarget, item.type]);

  const handlePrimaryPlay = () => {
    if (primaryOfflineDl?.status === 'completed' && onPlayOffline) {
      onPlayOffline(primaryOfflineDl);
      return;
    }
    onPlay(
      item,
      primaryTarget.season,
      primaryTarget.episode,
      selectedAudio,
      primaryTarget.isResume ? primaryTarget.seekSec : undefined
    );
  };

  const handleDownloadTrigger = async (
    targetSeason: number,
    targetEpisode: number,
    episodeTitle?: string
  ) => {
    const dlKey = `${targetSeason}-${targetEpisode}`;
    const existing = getDownloadFor(item.id, targetSeason, targetEpisode);

    if (existing?.status === 'completed') {
      if (onPlayOffline) {
        onPlayOffline(existing);
      }
      return;
    }

    if (existing?.status === 'downloading') {
      await cancelOrDeleteDownload(existing.id);
      return;
    }

    if (item.type !== 'anime') {
      // Movie / Show goes to StreamSelectScreen so user picks quality/server to stream or download
      onPlay(item, targetSeason, targetEpisode, selectedAudio);
      return;
    }

    // Anime: resolve Zoko stream & enqueue native offline download
    setResolvingDlKey(dlKey);
    try {
      const resp = await StreamEngine.getInstance().getAnimeStream(
        Number(item.anilistId || item.id),
        targetEpisode,
        selectedAudio,
        item.malId
      );
      if (!resp.success || !resp.sources || resp.sources.length === 0) {
        Alert.alert('Download Unavailable', resp.error || 'No playable Zoko stream found.');
        return;
      }
      const best = resp.sources[0];
      const epMeta =
        episodeTitle ||
        item.episodes?.find((e) => e.episodeNumber === targetEpisode)?.title ||
        `Episode ${targetEpisode}`;

      const started = await enqueueDownload({
        item,
        season: targetSeason,
        episode: targetEpisode,
        episodeTitle: epMeta,
        audioPreference: selectedAudio,
        source: best,
        subtitles: resp.subtitles || [],
      });

      if (!started) {
        Alert.alert('Download Error', 'Could not start native offline download.');
      }
    } catch (e: any) {
      Alert.alert('Download Error', e?.message || 'Failed to resolve stream for download.');
    } finally {
      setResolvingDlKey(null);
    }
  };

  const renderDownloadButton = (
    targetSeason: number,
    targetEpisode: number,
    episodeTitle?: string,
    compact?: boolean
  ) => {
    const dlKey = `${targetSeason}-${targetEpisode}`;
    const isResolving = resolvingDlKey === dlKey;
    const dl = getDownloadFor(item.id, targetSeason, targetEpisode);

    if (isResolving) {
      return (
        <View style={styles.dlActionWrap}>
          <ActivityIndicator size="small" color={C.accent} />
        </View>
      );
    }

    if (dl?.status === 'downloading') {
      const pct = Math.max(1, Math.round((dl.progress || 0) * 100));
      return (
        <Pressable
          onPress={() => handleDownloadTrigger(targetSeason, targetEpisode, episodeTitle)}
          style={styles.dlProgressPill}
        >
          <ActivityIndicator size={12} color={C.accent} />
          <T size={11} w="bold" color={C.accent}>
            {pct}%
          </T>
        </Pressable>
      );
    }

    if (dl?.status === 'completed') {
      return (
        <Pressable
          onPress={() => handleDownloadTrigger(targetSeason, targetEpisode, episodeTitle)}
          style={compact ? styles.actionIcon : styles.dlDonePill}
        >
          <NeuIcon name="checkmark-circle" size={compact ? 22 : 18} color={C.accentGreen} />
          {!compact && (
            <T size={11} w="bold" color={C.text}>
              Offline
            </T>
          )}
        </Pressable>
      );
    }

    return (
      <Pressable
        onPress={() => handleDownloadTrigger(targetSeason, targetEpisode, episodeTitle)}
        style={styles.actionIcon}
      >
        <NeuIcon
          name="cloud-download-outline"
          size={compact ? 22 : 20}
          color={C.accentGreen}
        />
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* Floating Top Bar (Boxless Sculpted Dock-Style Icons) */}
      <View style={[styles.floatingHeader, { top: insets.top + 8 }]}>
        <Pressable onPress={onBack} style={styles.headerIconButton}>
          <NeuIcon name="chevron-back" size={23} color={C.accentGreen} />
        </Pressable>

        <Pressable onPress={toggleWatchlist} style={styles.headerIconButton}>
          <NeuIcon
            name={isSaved ? 'bookmark' : 'bookmark-outline'}
            size={21}
            color={isSaved ? C.accent : C.accentGreen}
            active={isSaved}
          />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        {/* Preview Media Container */}
        <View style={styles.previewContainer}>
          <Image
            source={{ uri: item.backdropUrl || item.posterUrl }}
            style={styles.previewImage}
            resizeMode="cover"
          />

          <LinearGradient
            colors={['transparent', 'rgba(2, 2, 4, 0.58)', C.bg]}
            locations={[0.5, 0.8, 1]}
            style={StyleSheet.absoluteFill}
          />

          <View style={styles.previewTag}>
            <T size={12} w="bold" color={C.textSecondary}>
              Preview
            </T>
          </View>
        </View>

        {/* Title & Quick Actions Row */}
        <View style={styles.titleSection}>
          <View style={styles.titleRow}>
            <T size={26} w="heavy" style={styles.titleText}>
              {item.title.toUpperCase()}
            </T>
            <View style={styles.actionIconsRow}>
              <Pressable onPress={toggleWatchlist} style={styles.actionIcon}>
                <NeuIcon
                  name={isSaved ? 'checkmark' : 'add'}
                  size={24}
                  color={isSaved ? C.accent : C.accentGreen}
                  active={isSaved}
                />
              </Pressable>

              {renderDownloadButton(primaryTarget.season, primaryTarget.episode, undefined, true)}
            </View>
          </View>

          {/* Metadata Row */}
          <View style={styles.metaRow}>
            <T size={14} w="bold" color={C.text}>
              {item.matchScore}% match
            </T>
            <T size={13} color={C.textSecondary}>
              {item.releaseYear}
            </T>
            <T size={13} color={C.textSecondary}>
              {item.durationText}
            </T>
            <Badge text={item.ageRating} variant="quality" />
            <Badge text={item.qualityBadge} variant="quality" />
          </View>

          {/* "Most Liked" Flame Badge */}
          {item.isMostLiked && (
            <View style={styles.mostLikedRow}>
              <NeuIcon name="flame" size={16} color={C.accent} accentGlow />
              <T size={12} w="bold" color={C.text}>
                Most Liked
              </T>
            </View>
          )}

          {/* Big Full-Width Play / Resume Button */}
          <Pressable onPress={handlePrimaryPlay} style={styles.playButtonWrapper}>
            <Glass radius={R.pill} style={styles.bigPlayButton}>
              <NeuIcon
                name={primaryOfflineDl?.status === 'completed' ? 'cloud-done' : 'play'}
                size={19}
                color={C.accent}
                accentGlow
                style={{ marginRight: 8 }}
              />
              <T size={15} w="bold" color={C.text}>
                {playButtonLabel}
              </T>
            </Glass>
          </Pressable>

          {/* Anime Sub / Dub Segment Toggle (Exclusive for Anime) */}
          {item.type === 'anime' && (
            <View style={styles.audioToggleRow}>
              <Pressable
                onPress={() => {
                  setSelectedAudio('sub');
                  setPreferredAnimeAudio('sub');
                }}
                style={[
                  styles.audioChip,
                  selectedAudio === 'sub' && styles.activeAudioChip,
                ]}
              >
                <T size={12} w="bold" color={selectedAudio === 'sub' ? C.text : C.textSecondary}>
                  Sub (Japanese)
                </T>
              </Pressable>
              <Pressable
                onPress={() => {
                  setSelectedAudio('dub');
                  setPreferredAnimeAudio('dub');
                }}
                style={[
                  styles.audioChip,
                  selectedAudio === 'dub' && styles.activeAudioChip,
                ]}
              >
                <T size={12} w="bold" color={selectedAudio === 'dub' ? C.text : C.textSecondary}>
                  Dub (English)
                </T>
              </Pressable>
            </View>
          )}

          {/* "Prolog" Section */}
          <View style={styles.sectionBlock}>
            <T size={18} w="bold" style={{ marginBottom: 6 }}>
              Prolog
            </T>
            <T size={14} color={C.textSecondary} style={styles.synopsisText}>
              {item.overview}
            </T>
          </View>

          {/* "Top Cast" Section */}
          {item.cast && item.cast.length > 0 && (
            <View style={styles.sectionBlock}>
              <T size={18} w="bold" style={{ marginBottom: 12 }}>
                Top Cast
              </T>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.castRow}>
                  {item.cast.map((actor) => (
                    <View key={actor.id} style={styles.castItem}>
                      <View style={styles.castAvatarWrapper}>
                        <Image
                          source={{
                            uri:
                              actor.profileUrl ||
                              'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=120&q=80',
                          }}
                          style={styles.castAvatar}
                        />
                      </View>
                      <T size={12} w="bold" numberOfLines={1} align="center">
                        {actor.name}
                      </T>
                      <T size={11} color={C.textMuted} numberOfLines={1} align="center">
                        {actor.character}
                      </T>
                    </View>
                  ))}
                </View>
              </ScrollView>
            </View>
          )}

          {/* Episodes List (For Anime & TV Series) */}
          {item.episodes && item.episodes.length > 0 && (
            <View style={styles.sectionBlock}>
              <T size={18} w="bold" style={{ marginBottom: 10 }}>
                Episodes
              </T>

              {/* Season Tabs for Multi-Season TV Shows */}
              {item.type === 'tv' && item.seasons && item.seasons.length > 1 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, marginBottom: 12 }}
                >
                  {item.seasons.map((sn) => {
                    const currentSeasonNum = item.episodes?.[0]?.seasonNumber || 1;
                    const active = sn.seasonNumber === currentSeasonNum;
                    return (
                      <Pressable
                        key={sn.seasonNumber}
                        onPress={async () => {
                          if (sn.seasonNumber === currentSeasonNum) return;
                          const eps = await MovieMetadataService.getInstance().getTvSeasonEpisodes(
                            Number(item.tmdbId || item.id),
                            sn.seasonNumber,
                            item.backdropUrl
                          );
                          if (eps.length > 0) {
                            setItem((prev) => ({ ...prev, episodes: eps }));
                          }
                        }}
                        style={[styles.audioChip, active && styles.activeAudioChip]}
                      >
                        <T size={12} w="bold" color={active ? C.text : C.textSecondary}>
                          {sn.name || `Season ${sn.seasonNumber}`}
                        </T>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}

              <View style={styles.episodesList}>
                {item.episodes.map((ep: EpisodeItem) => {
                  const epSeason = ep.seasonNumber || 1;
                  const epProg = getProgress(item.id, epSeason, ep.episodeNumber);
                  const epRatio =
                    epProg && epProg.durationSec > 0
                      ? Math.min(1, Math.max(0.03, epProg.positionSec / epProg.durationSec))
                      : 0;
                  const epDl = getDownloadFor(item.id, epSeason, ep.episodeNumber);

                  return (
                    <Pressable
                      key={ep.id}
                      onPress={() => {
                        if (epDl?.status === 'completed' && onPlayOffline) {
                          onPlayOffline(epDl);
                          return;
                        }
                        const seek =
                          epProg &&
                          epProg.positionSec > 10 &&
                          (epProg.durationSec <= 0 || epProg.positionSec < epProg.durationSec * 0.94)
                            ? epProg.positionSec
                            : undefined;
                        onPlay(item, epSeason, ep.episodeNumber, selectedAudio, seek);
                      }}
                      style={styles.episodeCard}
                    >
                      <Glass radius={R.m} style={styles.episodeGlass}>
                        <View style={styles.episodeThumbnailContainer}>
                          <Image
                            source={{ uri: ep.stillUrl || item.backdropUrl || item.posterUrl }}
                            style={styles.episodeThumbnail}
                          />
                          <View style={styles.episodePlayOverlay}>
                            <NeuIcon name="play-circle" size={30} color={C.accent} accentGlow />
                          </View>
                          {epRatio > 0 && (
                            <View style={styles.epProgressTrack}>
                              <View style={[styles.epProgressFill, { width: `${epRatio * 100}%` }]} />
                            </View>
                          )}
                        </View>
                        <View style={styles.episodeInfo}>
                          <T size={14} w="bold" numberOfLines={1}>
                            {ep.episodeNumber}. {ep.title}
                          </T>
                          <T size={12} color={C.textMuted} numberOfLines={1}>
                            {item.type === 'tv'
                              ? `S${epSeason} E${ep.episodeNumber}${ep.duration ? ` • ${ep.duration}m` : ''}`
                              : `${ep.duration ? `${ep.duration}m` : 'Episode'} • ${
                                  selectedAudio === 'dub' ? 'Dub' : 'Sub'
                                }`}
                            {epProg && epProg.positionSec > 10
                              ? ` • ${formatShortTime(epProg.positionSec)}`
                              : ''}
                          </T>
                        </View>
                        {renderDownloadButton(epSeason, ep.episodeNumber, ep.title, false)}
                      </Glass>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  floatingHeader: {
    position: 'absolute',
    left: S.l,
    right: S.l,
    zIndex: 100,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerIconButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewContainer: {
    width: SCREEN_WIDTH,
    height: PREVIEW_HEIGHT,
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewTag: {
    position: 'absolute',
    bottom: 14,
    left: S.l,
  },
  titleSection: {
    paddingHorizontal: S.l,
    marginTop: -8,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: S.s,
  },
  titleText: {
    flex: 1,
    letterSpacing: 1.5,
    marginRight: 10,
  },
  actionIconsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  actionIcon: {
    padding: 4,
  },
  dlActionWrap: {
    padding: 4,
    width: 30,
    alignItems: 'center',
  },
  dlProgressPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.34)',
  },
  dlDonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.30)',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: S.s,
  },
  mostLikedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: S.m,
  },
  flameCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButtonWrapper: {
    width: '100%',
    marginVertical: S.s,
  },
  bigPlayButton: {
    flexDirection: 'row',
    width: '100%',
    height: 48,
    borderRadius: R.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(16, 18, 26, 0.92)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.34)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.85)',
    borderLeftWidth: 0.6,
    borderRightWidth: 0.6,
    borderLeftColor: 'rgba(255, 255, 255, 0.14)',
    borderRightColor: 'rgba(0, 0, 0, 0.55)',
  },
  audioToggleRow: {
    flexDirection: 'row',
    gap: 8,
    marginVertical: S.s,
  },
  audioChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: R.pill,
    backgroundColor: 'rgba(12, 14, 20, 0.86)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.22)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.78)',
  },
  activeAudioChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderTopColor: 'rgba(255, 255, 255, 0.48)',
  },
  sectionBlock: {
    marginTop: S.l,
  },
  synopsisText: {
    lineHeight: 20,
  },
  castRow: {
    flexDirection: 'row',
    gap: 16,
  },
  castItem: {
    width: 76,
    alignItems: 'center',
  },
  castAvatarWrapper: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    overflow: 'hidden',
    marginBottom: 6,
  },
  castAvatar: {
    width: '100%',
    height: '100%',
  },
  episodesList: {
    gap: 10,
  },
  episodeCard: {
    width: '100%',
  },
  episodeGlass: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: R.m,
  },
  episodeThumbnailContainer: {
    width: 100,
    height: 60,
    borderRadius: R.s,
    overflow: 'hidden',
    position: 'relative',
    marginRight: 12,
  },
  episodeThumbnail: {
    width: '100%',
    height: '100%',
  },
  episodePlayOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
  },
  epProgressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  epProgressFill: {
    height: '100%',
    backgroundColor: C.accent,
  },
  episodeInfo: {
    flex: 1,
    marginRight: 8,
  },
});
