import React, { useState } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  Pressable,
  Image,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, R, S } from '../theme/tokens';
import { Glass, NeuIcon, T } from '../theme/ui';
import { useAppStore, WatchProgress } from '../state/store';
import { MediaItem } from '../types/media';

interface LibraryScreenProps {
  onSelectMedia: (item: MediaItem) => void;
  onResumeMedia: (progress: WatchProgress) => void;
  onOpenDownloadsTab: () => void;
}

const formatTime = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
};

export function LibraryScreen({
  onSelectMedia,
  onResumeMedia,
  onOpenDownloadsTab,
}: LibraryScreenProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cardWidth = Math.max(120, (width - S.l * 2 - 12) / 2);

  const { watchlist, history, removeFromWatchlist, removeProgress } = useAppStore();
  const [activeTab, setActiveTab] = useState<'history' | 'watchlist'>('history');

  return (
    <View style={[styles.container, { paddingTop: insets.top + S.s }]}>
      <View style={styles.header}>
        <T size={24} w="heavy">
          Library
        </T>
        <Pressable onPress={onOpenDownloadsTab} style={styles.dlShortcut}>
          <NeuIcon name="cloud-download-outline" size={15} color={C.accentGreen} />
          <T size={11} w="bold" color={C.text}>
            Offline Downloads
          </T>
        </Pressable>
      </View>

      {/* Tabs Row */}
      <View style={styles.tabsRow}>
        <Pressable
          onPress={() => setActiveTab('history')}
          style={[styles.tabChip, activeTab === 'history' && styles.activeTabChip]}
        >
          <T
            size={12}
            w={activeTab === 'history' ? 'bold' : 'med'}
            color={activeTab === 'history' ? C.text : C.textSecondary}
          >
            Continue Watching ({history.length})
          </T>
        </Pressable>

        <Pressable
          onPress={() => setActiveTab('watchlist')}
          style={[styles.tabChip, activeTab === 'watchlist' && styles.activeTabChip]}
        >
          <T
            size={12}
            w={activeTab === 'watchlist' ? 'bold' : 'med'}
            color={activeTab === 'watchlist' ? C.text : C.textSecondary}
          >
            Watchlist ({watchlist.length})
          </T>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {activeTab === 'watchlist' ? (
          watchlist.length > 0 ? (
            <View style={styles.grid}>
              {watchlist.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => onSelectMedia(item)}
                  style={{ width: cardWidth, height: cardWidth * 1.48 }}
                >
                  <Glass radius={R.m} style={styles.cardGlass}>
                    <Image
                      source={{ uri: item.posterUrl }}
                      style={styles.cardImage}
                      resizeMode="cover"
                    />
                    <Pressable
                      style={styles.removeButton}
                      onPress={() => removeFromWatchlist(item.id)}
                    >
                      <NeuIcon name="trash-outline" size={16} color={C.accent} accentGlow />
                    </Pressable>
                    <View style={styles.cardTitleOverlay}>
                      <T size={12} w="bold" numberOfLines={1}>
                        {item.title}
                      </T>
                    </View>
                  </Glass>
                </Pressable>
              ))}
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <NeuIcon name="bookmark-outline" size={50} color={C.accentGreen} />
              <T size={13} color={C.textMuted} style={{ marginTop: 12 }}>
                Your watchlist is empty. Add anime, movies, or shows you love!
              </T>
            </View>
          )
        ) : history.length > 0 ? (
          <View style={styles.historyList}>
            {history.map((h, idx) => {
              const percent = Math.min(100, Math.round((h.positionSec / (h.durationSec || 1)) * 100));
              const media = h.item;
              const titleText = media?.title || (h.type === 'anime' ? 'Anime' : 'Movie / Show');
              const epLine =
                h.type === 'tv'
                  ? `Season ${h.season || 1} • Episode ${h.episode || 1}${h.episodeTitle ? ` — ${h.episodeTitle}` : ''}`
                  : h.type === 'anime'
                  ? `Episode ${h.episode || 1}${h.episodeTitle ? ` — ${h.episodeTitle}` : ''}`
                  : media?.releaseYear || 'Movie';

              return (
                <Glass key={`${h.itemId}-${h.season || 1}-${h.episode || 1}-${idx}`} radius={R.m} style={styles.historyCard}>
                  <Pressable onPress={() => onResumeMedia(h)} style={styles.historyInner}>
                    {media?.posterUrl ? (
                      <Image
                        source={{ uri: media.posterUrl }}
                        style={styles.historyPoster}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={[styles.historyPoster, styles.placeholderPoster]}>
                        <NeuIcon name="film-outline" size={22} color={C.accent} />
                      </View>
                    )}

                    <View style={styles.historyInfo}>
                      <T size={14} w="bold" numberOfLines={1}>
                        {titleText}
                      </T>
                      <T size={11} color={C.textSecondary} numberOfLines={1}>
                        {epLine}
                      </T>
                      <T size={11} color={C.textMuted}>
                        {formatTime(h.positionSec)} / {formatTime(h.durationSec)} • {percent}%
                      </T>
                      <View style={styles.progressBarBg}>
                        <View style={[styles.progressBarFill, { width: `${percent}%` }]} />
                      </View>
                    </View>

                    <View style={styles.historyActions}>
                      {media && (
                        <Pressable
                          onPress={() => onSelectMedia(media)}
                          style={styles.smallCircleBtn}
                        >
                          <NeuIcon name="information-outline" size={17} color={C.accentGreen} />
                        </Pressable>
                      )}
                      <Pressable
                        onPress={() => removeProgress(h.itemId, h.season, h.episode)}
                        style={styles.smallCircleBtn}
                      >
                        <NeuIcon name="close" size={17} color={C.accent} />
                      </Pressable>
                    </View>
                  </Pressable>
                </Glass>
              );
            })}
          </View>
        ) : (
          <View style={styles.emptyContainer}>
            <NeuIcon name="play-outline" size={50} color={C.accentGreen} />
            <T size={13} color={C.textMuted} style={{ marginTop: 12 }}>
              No watch history yet. Start watching anime, movies, or shows!
            </T>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.l,
    marginBottom: S.m,
  },
  dlShortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  tabsRow: {
    flexDirection: 'row',
    paddingHorizontal: S.l,
    gap: 8,
    marginBottom: S.m,
  },
  tabChip: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: R.pill,
    backgroundColor: 'rgba(12, 14, 20, 0.88)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.24)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.82)',
  },
  activeTabChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderTopColor: 'rgba(255, 255, 255, 0.48)',
  },
  scrollContent: {
    paddingHorizontal: S.l,
    paddingBottom: 108,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  cardGlass: {
    width: '100%',
    height: '100%',
    borderRadius: R.m,
    overflow: 'hidden',
    position: 'relative',
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  removeButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 6,
    backgroundColor: 'rgba(2, 2, 4, 0.82)',
  },
  historyList: {
    gap: 10,
  },
  historyCard: {
    borderRadius: R.m,
    backgroundColor: 'rgba(10, 11, 16, 0.88)',
  },
  historyInner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    gap: 12,
  },
  historyPoster: {
    width: 58,
    height: 84,
    borderRadius: R.s,
  },
  placeholderPoster: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyInfo: {
    flex: 1,
    gap: 3,
  },
  historyActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smallCircleBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressBarBg: {
    height: 3.5,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 2,
    marginTop: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: C.accent,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 85,
  },
});
