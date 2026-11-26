import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { MediaItem } from '../types/media';
import { StreamSource, SubtitleTrack } from '../types/stream';
import { MovieStreamBundle, StreamEngine } from '../core/streamEngine';
import { NativeProviderError } from '../services/nativeResolver';
import { OfflineDownloadItem, useAppStore } from '../state/store';
import { C, R, S } from '../theme/tokens';
import { Glass, NeuIcon, T } from '../theme/ui';

const STREAM_CACHE_TTL_MS = 15 * 60 * 1000;
const streamBundleCache = new Map<string, { at: number; data: MovieStreamBundle }>();

const formatTime = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
};

interface StreamSelectScreenProps {
  item: MediaItem;
  season: number;
  episode: number;
  initialSeekSec?: number;
  onBack: () => void;
  onSelectStream: (
    source: StreamSource,
    allSources: StreamSource[],
    subtitles: SubtitleTrack[],
    season: number,
    episode: number
  ) => void;
  onPlayOffline?: (download: OfflineDownloadItem) => void;
}

export function StreamSelectScreen({
  item,
  season,
  episode,
  initialSeekSec,
  onBack,
  onSelectStream,
  onPlayOffline,
}: StreamSelectScreenProps) {
  const insets = useSafeAreaInsets();
  const { width: winWidth } = useWindowDimensions();
  const { enqueueDownload, cancelOrDeleteDownload, getDownloadFor } = useAppStore();

  const [loading, setLoading] = useState(true);
  const [sources, setSources] = useState<StreamSource[]>([]);
  const [subtitles, setSubtitles] = useState<SubtitleTrack[]>([]);
  const [providerErrors, setProviderErrors] = useState<NativeProviderError[]>([]);
  const [selectedFilter, setSelectedFilter] = useState<string>('ALL');

  const existingDownload = getDownloadFor(item.id, season, episode);

  // Strict 4-boxes-per-row responsive cell calculation
  const HORIZONTAL_PAD = S.m;
  const GRID_GAP = 7;
  const boxWidth = Math.max(
    74,
    Math.floor((winWidth - HORIZONTAL_PAD * 2 - GRID_GAP * 3) / 4)
  );

  const cacheKey = `${item.id}:${season}:${episode}`;

  const resolveStreams = useCallback(
    async (forceRefresh = false) => {
      if (!forceRefresh) {
        const hit = streamBundleCache.get(cacheKey);
        if (hit && Date.now() - hit.at < STREAM_CACHE_TTL_MS && (hit.data.sources?.length || 0) > 0) {
          setSources(hit.data.sources || []);
          setSubtitles(hit.data.subtitles || []);
          setProviderErrors(hit.data.providerErrors || []);
          setLoading(false);
          return;
        }
      }
      setLoading(true);
      setSources([]);
      setProviderErrors([]);
      try {
        const res: MovieStreamBundle = await StreamEngine.getInstance().getMovieStream(
          item,
          season,
          episode
        );
        if ((res.sources?.length || 0) > 0) {
          streamBundleCache.set(cacheKey, { at: Date.now(), data: res });
        }
        setSources(res.sources || []);
        setSubtitles(res.subtitles || []);
        setProviderErrors(res.providerErrors || []);
      } catch (e: any) {
        setProviderErrors([
          { provider: 'Resolver', message: e?.message || 'Failed to query sources.' },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [cacheKey, item, season, episode]
  );

  useEffect(() => {
    resolveStreams(false);
  }, [resolveStreams]);

  const providers = useMemo(() => {
    const names = Array.from(
      new Set(sources.map((s) => s.provider || s.serverName.split(' ')[0] || 'Source'))
    );
    return ['ALL', ...names];
  }, [sources]);

  const filteredSources = useMemo(() => {
    if (selectedFilter === 'ALL') return sources;
    return sources.filter(
      (s) => (s.provider || s.serverName.split(' ')[0] || 'Source') === selectedFilter
    );
  }, [sources, selectedFilter]);

  const rawEpTitle = useMemo(() => {
    if (item.type !== 'tv') return undefined;
    const match = item.episodes?.find(
      (ep) => (ep.seasonNumber || 1) === season && ep.episodeNumber === episode
    );
    return match?.title || `Episode ${episode}`;
  }, [item, season, episode]);

  const epDisplayTitle = useMemo(() => {
    if (item.type !== 'tv') return item.releaseYear || 'Movie';
    return rawEpTitle
      ? `S${season} • E${episode} — ${rawEpTitle}`
      : `Season ${season} • Episode ${episode}`;
  }, [item, season, episode, rawEpTitle]);

  const getQualityAccent = (q: string) => {
    const u = (q || '').toUpperCase();
    if (u.includes('4K') || u.includes('2160')) return C.accent;
    if (u.includes('1080')) return C.accentGreen;
    if (u.includes('720')) return C.accentGreen;
    return C.accentGreen;
  };

  const compactServerName = (raw: string) =>
    (raw || 'Server')
      .replace(/\((4K|2160p|1080p|720p|480p|360p|Auto|HLS)\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

  const handleDownloadSource = async (src: StreamSource) => {
    if (existingDownload?.status === 'downloading') {
      await cancelOrDeleteDownload(existingDownload.id);
      return;
    }
    const started = await enqueueDownload({
      item,
      season,
      episode,
      episodeTitle: rawEpTitle,
      audioPreference: 'sub',
      source: src,
      subtitles,
    });
    if (!started) {
      Alert.alert('Download Error', 'Could not start offline download for this stream.');
    }
  };

  return (
    <View style={styles.container}>
      {!!(item.backdropUrl || item.posterUrl) && (
        <Image
          source={{ uri: item.backdropUrl || item.posterUrl }}
          style={styles.backdropImg}
          blurRadius={22}
        />
      )}
      <LinearGradient
        colors={['rgba(4,5,8,0.68)', 'rgba(4,5,8,0.92)', C.bg]}
        style={StyleSheet.absoluteFill}
      />

      {/* Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
        <Pressable onPress={onBack} style={styles.iconBtn}>
          <View style={styles.iconGlass}>
            <NeuIcon name="chevron-back" size={22} color={C.accentGreen} />
          </View>
        </Pressable>

        <View style={styles.headerCenter}>
          <T size={11} w="bold" color={C.textSecondary} style={styles.headerEyebrow}>
            SELECT STREAM MEDIA FILE
          </T>
          <T size={18} w="bold" numberOfLines={1}>
            {item.title}
          </T>
          <T size={12} color={C.textMuted} numberOfLines={1}>
            {epDisplayTitle}
          </T>
        </View>

        <Pressable onPress={() => resolveStreams(true)} style={styles.iconBtn} disabled={loading}>
          <View style={styles.iconGlass}>
            <NeuIcon name="refresh" size={20} color={loading ? C.accent : C.accentGreen} />
          </View>
        </Pressable>
      </View>

      {/* Compact Horizontal Filter & Status Pills */}
      <View style={styles.metaBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {providers.map((p) => {
            const active = selectedFilter === p;
            return (
              <Pressable key={p} onPress={() => setSelectedFilter(p)}>
                <Glass
                  radius={R.pill}
                  elevated={active}
                  style={active ? [styles.filterChip, styles.activeFilterChip] : styles.filterChip}
                >
                  <T size={11} w="bold" color={active ? C.text : C.textSecondary}>
                    {p === 'ALL' ? `All (${sources.length})` : p}
                  </T>
                </Glass>
              </Pressable>
            );
          })}
          {initialSeekSec != null && initialSeekSec > 10 && (
            <Glass radius={R.pill} style={styles.resumeChip}>
              <NeuIcon name="time-outline" size={12} color={C.accentGreen} />
              <T size={11} w="bold" color={C.text}>
                Resume {formatTime(initialSeekSec)}
              </T>
            </Glass>
          )}
          {subtitles.length > 0 && (
            <Glass radius={R.pill} style={styles.subChip}>
              <NeuIcon name="chatbox-ellipses-outline" size={12} color={C.accentGreen} />
              <T size={11} w="bold" color={C.text}>
                {subtitles.length} Subs
              </T>
            </Glass>
          )}
        </ScrollView>
      </View>

      {/* Offline Banner */}
      {existingDownload && (
        <View style={styles.offlineBannerWrap}>
          <Glass radius={R.m} elevated style={styles.offlineBanner}>
            <NeuIcon
              name={
                existingDownload.status === 'completed'
                  ? 'cloud-done-outline'
                  : 'cloud-download-outline'
              }
              size={18}
              color={existingDownload.status === 'completed' ? C.accentGreen : C.accent}
            />
            <View style={{ flex: 1 }}>
              <T size={12} w="bold" numberOfLines={1}>
                {existingDownload.status === 'completed'
                  ? `Downloaded (${existingDownload.quality})`
                  : existingDownload.status === 'downloading'
                  ? `Downloading ${Math.round(existingDownload.progress * 100)}% • ${
                      existingDownload.serverName
                    }`
                  : `Download ${existingDownload.status}`}
              </T>
            </View>
            {existingDownload.status === 'completed' && onPlayOffline ? (
              <Pressable
                onPress={() => onPlayOffline(existingDownload)}
                style={styles.bannerAction}
              >
                <T size={11} w="bold" color={C.text}>
                  Play Offline
                </T>
              </Pressable>
            ) : existingDownload.status === 'downloading' ? (
              <Pressable
                onPress={() => cancelOrDeleteDownload(existingDownload.id)}
                style={styles.bannerAction}
              >
                <T size={11} w="bold" color={C.textSecondary}>
                  Cancel
                </T>
              </Pressable>
            ) : null}
          </Glass>
        </View>
      )}

      {/* Main Content: Compact 4-Boxes-Per-Row 3D Neumorphic Grid */}
      <ScrollView
        contentContainerStyle={[
          styles.scrollBody,
          {
            paddingHorizontal: HORIZONTAL_PAD,
            paddingBottom: Math.max(insets.bottom, 24) + 20,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <Glass radius={R.l} elevated style={styles.loadingCard}>
            <ActivityIndicator size="large" color={C.accent} />
            <T size={15} w="bold" style={{ marginTop: 14 }}>
              Finding Playable Media Files...
            </T>
            <T size={12} color={C.textMuted} align="center" style={{ marginTop: 6 }}>
              Searching available high-speed streams and subtitles
            </T>
          </Glass>
        ) : filteredSources.length === 0 ? (
          <Glass radius={R.l} elevated style={styles.emptyCard}>
            <NeuIcon name="cloud-offline-outline" size={40} color={C.accent} accentGlow />
            <T size={16} w="bold" style={{ marginTop: 12 }}>
              No Playable Media Files Found
            </T>
            <T
              size={13}
              color={C.textSecondary}
              align="center"
              style={{ marginTop: 6, lineHeight: 19 }}
            >
              None of the active sources returned a playable stream for this title right now.
            </T>

            {providerErrors.length > 0 && (
              <View style={styles.errBox}>
                {providerErrors.slice(0, 4).map((pe, idx) => (
                  <T key={idx} size={11} color={C.textMuted} numberOfLines={2}>
                    • {pe.provider}: {pe.message}
                  </T>
                ))}
              </View>
            )}

            <View style={styles.emptyActions}>
              <Pressable onPress={() => resolveStreams(true)} style={styles.actionPill}>
                <Glass radius={R.pill} style={styles.actionPillInner}>
                  <NeuIcon name="refresh" size={16} color={C.accentGreen} />
                  <T size={13} w="bold">
                    Retry Resolve
                  </T>
                </Glass>
              </Pressable>
              <Pressable onPress={onBack} style={styles.actionPill}>
                <Glass
                  radius={R.pill}
                  style={[styles.actionPillInner, { borderColor: C.accent }]}
                >
                  <NeuIcon name="chevron-back" size={16} color={C.accent} accentGlow />
                  <T size={13} w="bold" color={C.text}>
                    Go Back
                  </T>
                </Glass>
              </Pressable>
            </View>
          </Glass>
        ) : (
          <View style={[styles.gridWrap, { gap: GRID_GAP }]}>
            {filteredSources.map((src, idx) => {
              const sameUrl = existingDownload?.remoteUrl === src.url;
              const isDownloadingThis = sameUrl && existingDownload?.status === 'downloading';
              const isDoneThis = sameUrl && existingDownload?.status === 'completed';
              const qColor = getQualityAccent(src.quality || 'Auto');
              const fmt = (src.format || (src.isM3U8 ? 'HLS' : 'MP4')).toUpperCase();
              const langCode = (src.audioLang || 'EN').slice(0, 4).toUpperCase();

              return (
                <Pressable
                  key={`${src.url}-${idx}`}
                  onPress={() => onSelectStream(src, sources, subtitles, season, episode)}
                  style={{ width: boxWidth }}
                >
                  <Glass
                    radius={R.m}
                    elevated={isDoneThis || qColor === C.accent}
                    style={styles.gridBox}
                  >
                    {/* Top Row: Quality Chip + Mini Download Button */}
                    <View style={styles.boxTopRow}>
                      <View
                        style={[
                          styles.qPill,
                          { borderColor: qColor, backgroundColor: 'rgba(0,0,0,0.42)' },
                        ]}
                      >
                        <T size={9} w="heavy" color={C.text} numberOfLines={1}>
                          {src.quality || 'Auto'}
                        </T>
                      </View>

                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation?.();
                          if (isDoneThis && onPlayOffline && existingDownload) {
                            onPlayOffline(existingDownload);
                          } else {
                            handleDownloadSource(src);
                          }
                        }}
                        hitSlop={6}
                        style={styles.miniDlBtn}
                      >
                        {isDownloadingThis ? (
                          <T size={8} w="bold" color={C.text}>
                            {Math.round((existingDownload?.progress || 0) * 100)}%
                          </T>
                        ) : isDoneThis ? (
                          <NeuIcon name="checkmark-circle" size={15} color={C.accentGreen} />
                        ) : (
                          <NeuIcon
                            name="cloud-download-outline"
                            size={14}
                            color={C.accentGreen}
                          />
                        )}
                      </Pressable>
                    </View>

                    {/* Center Play Orb & Server Name */}
                    <View style={styles.boxCenter}>
                      <View style={styles.miniPlayOrb}>
                        <NeuIcon name="play" size={15} color={C.accent} accentGlow style={{ marginLeft: 1 }} />
                      </View>
                      <T
                        size={10}
                        w="bold"
                        align="center"
                        numberOfLines={2}
                        style={styles.boxTitle}
                      >
                        {compactServerName(src.serverName)}
                      </T>
                    </View>

                    {/* Bottom Meta Tags: Format + Lang */}
                    <View style={styles.boxBottomRow}>
                      <T size={8} w="bold" color={C.text}>
                        {fmt}
                      </T>
                      <T size={8} color={C.textMuted}>
                        • {src.audioKind === 'dub' ? `DUB ${langCode}` : langCode}
                      </T>
                    </View>
                  </Glass>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  backdropImg: {
    ...StyleSheet.absoluteFill,
    opacity: 0.35,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: S.m,
    paddingBottom: S.s,
    gap: 10,
  },
  iconBtn: {
    width: 38,
    height: 38,
  },
  iconGlass: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  headerCenter: {
    flex: 1,
  },
  headerEyebrow: {
    letterSpacing: 1.1,
    marginBottom: 1,
  },
  metaBar: {
    height: 36,
    marginBottom: S.s,
  },
  filterRow: {
    paddingHorizontal: S.m,
    gap: 7,
    alignItems: 'center',
  },
  filterChip: {
    height: 28,
    paddingHorizontal: 11,
    justifyContent: 'center',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.24)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.82)',
  },
  activeFilterChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderTopColor: 'rgba(255, 255, 255, 0.48)',
  },
  resumeChip: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
  },
  subChip: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
  },
  offlineBannerWrap: {
    paddingHorizontal: S.m,
    marginBottom: S.s,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  bannerAction: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  scrollBody: {
    paddingTop: 2,
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'stretch',
  },
  gridBox: {
    height: 112,
    paddingHorizontal: 6,
    paddingVertical: 7,
    justifyContent: 'space-between',
    alignItems: 'stretch',
  },
  boxTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  qPill: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    borderWidth: 0.8,
  },
  miniDlBtn: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 1,
  },
  miniPlayOrb: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxTitle: {
    lineHeight: 12.5,
  },
  boxBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  loadingCard: {
    padding: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
  },
  emptyCard: {
    padding: 24,
    alignItems: 'center',
    marginTop: 16,
  },
  errBox: {
    width: '100%',
    marginTop: 14,
    padding: 12,
    borderRadius: R.m,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    borderWidth: 1,
    borderColor: C.borderSubtle,
    gap: 4,
  },
  emptyActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  actionPill: {
    borderRadius: R.pill,
  },
  actionPillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
});
