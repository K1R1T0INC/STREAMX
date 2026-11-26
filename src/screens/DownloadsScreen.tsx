import React, { useMemo } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  Pressable,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, R, S } from '../theme/tokens';
import { Badge, Glass, NeuIcon, T } from '../theme/ui';
import { OfflineDownloadItem, useAppStore } from '../state/store';
import { MediaItem } from '../types/media';

interface DownloadsScreenProps {
  onPlayOffline: (download: OfflineDownloadItem) => void;
  onSelectMedia: (item: MediaItem) => void;
}

const formatBytes = (bytes: number) => {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
};

export function DownloadsScreen({ onPlayOffline, onSelectMedia }: DownloadsScreenProps) {
  const insets = useSafeAreaInsets();
  const { downloads, cancelOrDeleteDownload, getProgress } = useAppStore();

  const totalUsedBytes = useMemo(
    () =>
      downloads
        .filter((d) => d.status === 'completed')
        .reduce((acc, d) => acc + (d.bytesDownloaded || 0), 0),
    [downloads]
  );

  const completedCount = useMemo(
    () => downloads.filter((d) => d.status === 'completed').length,
    [downloads]
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top + S.s }]}>
      <View style={styles.header}>
        <View>
          <T size={24} w="heavy">
            Downloads
          </T>
          <T size={12} color={C.textMuted}>
            {completedCount} Ready Offline • {formatBytes(totalUsedBytes)} Used
          </T>
        </View>
        <View style={styles.offlineBadge}>
          <NeuIcon name="airplane-outline" size={14} color={C.accentGreen} />
          <T size={11} w="bold" color={C.text}>
            OFFLINE READY
          </T>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {downloads.length === 0 ? (
          <View style={styles.emptyState}>
            <NeuIcon name="cloud-download-outline" size={56} color={C.accentGreen} />
            <T size={15} w="bold" style={{ marginTop: 14 }}>
              No Offline Downloads Yet
            </T>
            <T size={12} color={C.textMuted} align="center" style={{ marginTop: 6, maxWidth: 260 }}>
              Tap the Download button on any anime episode or movie stream file to watch completely offline without internet.
            </T>
          </View>
        ) : (
          downloads.map((dl) => {
            const pct = Math.min(100, Math.max(1, Math.round((dl.progress || 0) * 100)));
            const isCompleted = dl.status === 'completed';
            const isDownloading = dl.status === 'downloading';
            const isFailed = dl.status === 'failed';
            const resumeProg = getProgress(dl.item.id, dl.season, dl.episode);

            return (
              <Glass key={dl.id} radius={R.m} style={styles.card}>
                <Pressable
                  onPress={() => (isCompleted ? onPlayOffline(dl) : onSelectMedia(dl.item))}
                  style={styles.cardInner}
                >
                  <Image
                    source={{ uri: dl.item.posterUrl || dl.item.backdropUrl }}
                    style={styles.poster}
                    resizeMode="cover"
                  />
                  <View style={styles.infoCol}>
                    <View style={styles.titleRow}>
                      <T size={14} w="bold" numberOfLines={1} style={{ flex: 1 }}>
                        {dl.item.title}
                      </T>
                      <Badge text={dl.quality || 'HD'} variant="quality" />
                    </View>

                    <T size={11} color={C.textSecondary} numberOfLines={1}>
                      {dl.item.type === 'tv'
                        ? `S${dl.season} E${dl.episode}${dl.episodeTitle ? ` • ${dl.episodeTitle}` : ''}`
                        : dl.item.type === 'anime'
                        ? `Episode ${dl.episode} (${(dl.audioPreference || 'sub').toUpperCase()})`
                        : dl.serverName}
                    </T>

                    <View style={styles.statusRow}>
                      {isDownloading ? (
                        <T size={11} w="bold" color={C.text}>
                          Downloading {pct}% • {formatBytes(dl.bytesDownloaded)}
                        </T>
                      ) : isCompleted ? (
                        <T size={11} w="bold" color={C.text}>
                          Offline Ready • {formatBytes(dl.bytesDownloaded)}
                          {resumeProg && resumeProg.durationSec > 0
                            ? ` • ${Math.round((resumeProg.positionSec / resumeProg.durationSec) * 100)}% watched`
                            : ''}
                        </T>
                      ) : (
                        <T size={11} color={C.textSecondary}>
                          {dl.error || 'Download failed'}
                        </T>
                      )}
                    </View>

                    {isDownloading && (
                      <View style={styles.progTrack}>
                        <View style={[styles.progFill, { width: `${pct}%` }]} />
                      </View>
                    )}
                  </View>

                  <View style={styles.actionsCol}>
                    {isCompleted && (
                      <Pressable
                        onPress={() => onPlayOffline(dl)}
                        style={styles.playBtn}
                      >
                        <NeuIcon name="play" size={18} color={C.accent} accentGlow style={{ marginLeft: 2 }} />
                      </Pressable>
                    )}
                    <Pressable
                      onPress={() => cancelOrDeleteDownload(dl.id)}
                      style={styles.deleteBtn}
                    >
                      <NeuIcon name="trash-outline" size={17} color={C.accentGreen} />
                    </Pressable>
                  </View>
                </Pressable>
              </Glass>
            );
          })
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.l,
    marginBottom: S.m,
  },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  scrollContent: {
    paddingHorizontal: S.l,
    paddingBottom: 110,
    gap: 10,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 95,
  },
  card: {
    backgroundColor: 'rgba(10, 11, 16, 0.88)',
    borderColor: C.borderLight,
  },
  cardInner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    gap: 12,
  },
  poster: {
    width: 64,
    height: 92,
    borderRadius: R.s,
    backgroundColor: '#0E1015',
  },
  infoCol: {
    flex: 1,
    gap: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusRow: {
    marginTop: 2,
  },
  progTrack: {
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    marginTop: 4,
    overflow: 'hidden',
  },
  progFill: {
    height: '100%',
    backgroundColor: C.accentBlue,
  },
  actionsCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  playBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
