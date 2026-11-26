import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  RefreshControl,
  Image,
  Pressable,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, R, S } from '../theme/tokens';
import { Glass, NeuIcon, T } from '../theme/ui';
import { ModeToggle } from '../components/ModeToggle';
import { HeroCarousel } from '../components/HeroCarousel';
import { MediaShelf } from '../components/MediaShelf';
import { useAppStore, WatchProgress } from '../state/store';
import { AnimeMetadataService } from '../core/animeMetadata';
import { MovieMetadataService } from '../core/movieMetadata';
import { MediaItem } from '../types/media';

interface SectionFeed {
  hero: MediaItem[];
  shelves: Array<{ title: string; items: MediaItem[] }>;
  loaded: boolean;
}

const EMPTY_FEED: SectionFeed = {
  hero: [],
  shelves: [],
  loaded: false,
};

// Preserve loaded section feeds across tab/details unmounts so switching back renders instantaneously
let cachedAnimeFeed: SectionFeed | null = null;
let cachedMovieFeed: SectionFeed | null = null;

interface HomeScreenProps {
  onSelectMedia: (item: MediaItem) => void;
  onPlayMedia: (item: MediaItem, season?: number, episode?: number) => void;
  onResumeMedia: (prog: WatchProgress) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

export function HomeScreen({
  onSelectMedia,
  onPlayMedia,
  onResumeMedia,
  onOpenSearch,
  onOpenSettings,
}: HomeScreenProps) {
  const insets = useSafeAreaInsets();
  const { activeSection, storeReady, history } = useAppStore();

  const [refreshing, setRefreshing] = useState(false);
  const [animeFeed, setAnimeFeed] = useState<SectionFeed>(() => cachedAnimeFeed || EMPTY_FEED);
  const [movieFeed, setMovieFeed] = useState<SectionFeed>(() => cachedMovieFeed || EMPTY_FEED);
  const reqGenRef = useRef(0);

  const loadAnimeFeed = useCallback(async (gen: number) => {
    const animeService = AnimeMetadataService.getInstance();
    const [hero, trending, popular, topRated, upcoming] = await Promise.all([
      animeService.getHeroCarousel(),
      animeService.getTrending(),
      animeService.getPopularSeason(),
      animeService.getTopRated(),
      animeService.getUpcoming(),
    ]);
    if (gen !== reqGenRef.current) return;
    const feed: SectionFeed = {
      hero,
      shelves: [
        { title: 'Trending Now', items: trending },
        { title: 'Popular This Season', items: popular },
        { title: 'Top Rated Anime', items: topRated },
        { title: 'Upcoming Releases', items: upcoming },
      ],
      loaded: true,
    };
    cachedAnimeFeed = feed;
    setAnimeFeed(feed);
  }, []);

  const loadMovieFeed = useCallback(async (gen: number) => {
    const movieService = MovieMetadataService.getInstance();
    const [hero, trending, series, korean, topRated] = await Promise.all([
      movieService.getHeroCarousel(),
      movieService.getTrendingNow(),
      movieService.getSeries(),
      movieService.getKoreanDramas(),
      movieService.getTopRated(),
    ]);
    if (gen !== reqGenRef.current) return;
    const feed: SectionFeed = {
      hero,
      shelves: [
        { title: 'Trending Now', items: trending },
        { title: 'Series', items: series },
        { title: 'Korean TV Drama', items: korean },
        { title: 'Top Rated', items: topRated },
      ],
      loaded: true,
    };
    cachedMovieFeed = feed;
    setMovieFeed(feed);
  }, []);

  // Wait for AsyncStorage storeReady, then prioritize active section AND pre-warm the other so toggles are instant!
  useEffect(() => {
    if (!storeReady) return;
    const gen = ++reqGenRef.current;
    if (activeSection === 'anime') {
      if (!animeFeed.loaded) {
        loadAnimeFeed(gen).then(() => {
          if (!movieFeed.loaded) loadMovieFeed(gen);
        });
      } else if (!movieFeed.loaded) {
        loadMovieFeed(gen);
      }
    } else {
      if (!movieFeed.loaded) {
        loadMovieFeed(gen).then(() => {
          if (!animeFeed.loaded) loadAnimeFeed(gen);
        });
      } else if (!animeFeed.loaded) {
        loadAnimeFeed(gen);
      }
    }
  }, [storeReady, activeSection, animeFeed.loaded, movieFeed.loaded, loadAnimeFeed, loadMovieFeed]);

  const handleRefresh = async () => {
    setRefreshing(true);
    const gen = ++reqGenRef.current;
    if (activeSection === 'anime') {
      await loadAnimeFeed(gen);
    } else {
      await loadMovieFeed(gen);
    }
    setRefreshing(false);
  };

  const activeFeed = activeSection === 'anime' ? animeFeed : movieFeed;

  const sectionContinueWatching = useMemo(() => {
    return history.filter((h) => {
      if (!h.item) return false;
      return activeSection === 'anime' ? h.type === 'anime' : h.type !== 'anime';
    });
  }, [history, activeSection]);

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* Floating Top Header */}
      <View style={[styles.topHeader, { paddingTop: insets.top + 6 }]}>
        <Pressable onPress={onOpenSettings} style={styles.avatarButton}>
          <Glass radius={R.pill} style={styles.avatarGlass}>
            <Image
              source={require('../../assets/icon.png')}
              style={styles.avatarImage}
            />
          </Glass>
        </Pressable>

        {/* Center Mode Switcher Toggle: [ Anime | Movies & Shows ] */}
        <ModeToggle />

        {/* Right Sculpted Glass Search Icon (no box/circle) */}
        <Pressable onPress={onOpenSearch} style={styles.searchButton}>
          <View style={styles.searchGlass}>
            <NeuIcon name="search" size={21} color={C.accent} accentGlow />
          </View>
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 108 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={C.accent}
          />
        }
      >
        {/* Hero Featured Carousel strictly matching activeSection */}
        {activeFeed.hero.length > 0 ? (
          <HeroCarousel
            items={activeFeed.hero}
            onPlay={(it) => onPlayMedia(it, 1, 1)}
            onDetails={onSelectMedia}
          />
        ) : (
          <View style={{ paddingTop: insets.top + 86 }} />
        )}

        {/* Real Continue Watching Shelf (Per Active Section) */}
        {sectionContinueWatching.length > 0 && (
          <View style={styles.continueWrap}>
            <T size={18} w="bold" style={styles.continueTitle}>
              Continue Watching
            </T>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.continueRow}
            >
              {sectionContinueWatching.map((h) => {
                const media = h.item!;
                const pct = Math.min(
                  100,
                  Math.max(4, Math.round((h.positionSec / (h.durationSec || 1)) * 100))
                );
                return (
                  <Pressable
                    key={`${h.itemId}-${h.season || 1}-${h.episode || 1}`}
                    onPress={() => onResumeMedia(h)}
                    style={styles.cwCardWrap}
                  >
                    <Glass radius={R.m} style={styles.cwCard}>
                      <Image
                        source={{ uri: media.backdropUrl || media.posterUrl }}
                        style={styles.cwImage}
                        resizeMode="cover"
                      />
                      <View style={styles.cwPlayBadge}>
                        <NeuIcon name="play" size={14} color={C.accent} accentGlow style={{ marginLeft: 1 }} />
                      </View>
                      <View style={styles.cwBottom}>
                        <T size={11} w="bold" numberOfLines={1}>
                          {media.title}
                        </T>
                        <T size={10} color={C.textSecondary} numberOfLines={1}>
                          {h.type === 'tv'
                            ? `S${h.season || 1} E${h.episode || 1}`
                            : h.type === 'anime'
                            ? `Ep ${h.episode || 1}`
                            : `${pct}% watched`}
                        </T>
                        <View style={styles.cwProgBg}>
                          <View style={[styles.cwProgFill, { width: `${pct}%` }]} />
                        </View>
                      </View>
                    </Glass>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Dynamic Category Shelves strictly matching activeSection */}
        {activeFeed.shelves.map((shelf) => (
          <MediaShelf
            key={`${activeSection}-${shelf.title}`}
            title={shelf.title}
            items={shelf.items}
            onSelect={onSelectMedia}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  topHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: S.l,
    backgroundColor: 'transparent',
  },
  avatarButton: {
    width: 38,
    height: 38,
  },
  avatarGlass: {
    width: 38,
    height: 38,
    borderRadius: R.pill,
    padding: 2,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: R.pill,
  },
  searchButton: {
    width: 38,
    height: 38,
  },
  searchGlass: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  continueWrap: {
    marginTop: S.s,
    marginBottom: S.m,
  },
  continueTitle: {
    paddingHorizontal: S.l,
    marginBottom: S.s,
  },
  continueRow: {
    paddingHorizontal: S.l,
    gap: 12,
  },
  cwCardWrap: {
    width: 170,
    height: 106,
  },
  cwCard: {
    width: '100%',
    height: '100%',
    borderRadius: R.m,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: 'rgba(10, 11, 16, 0.9)',
  },
  cwImage: {
    width: '100%',
    height: '100%',
  },
  cwPlayBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cwBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 8,
    paddingTop: 10,
    paddingBottom: 6,
    backgroundColor: 'rgba(2, 2, 4, 0.78)',
  },
  cwProgBg: {
    height: 3,
    borderRadius: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    marginTop: 4,
    overflow: 'hidden',
  },
  cwProgFill: {
    height: '100%',
    backgroundColor: C.accent,
  },
});
