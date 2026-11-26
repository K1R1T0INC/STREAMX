import React, { useState, useEffect } from 'react';
import {
  View,
  TextInput,
  ScrollView,
  StyleSheet,
  Pressable,
  Image,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, R, S } from '../theme/tokens';
import { Glass, NeuIcon, T } from '../theme/ui';
import { useAppStore } from '../state/store';
import { AnimeMetadataService } from '../core/animeMetadata';
import { MovieMetadataService } from '../core/movieMetadata';
import { MediaItem } from '../types/media';

interface SearchScreenProps {
  onSelectMedia: (item: MediaItem) => void;
}

export function SearchScreen({ onSelectMedia }: SearchScreenProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cardWidth = Math.max(96, (width - S.l * 2 - 24) / 3);
  const { activeSection } = useAppStore();

  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<MediaItem[]>([]);
  const [selectedGenre, setSelectedGenre] = useState<string>('All');

  const genres = ['All', 'Action', 'Drama', 'Comedy', 'Fantasy', 'Sci-Fi', 'Thriller'];

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res =
          activeSection === 'anime'
            ? await AnimeMetadataService.getInstance().search(query)
            : await MovieMetadataService.getInstance().search(query);
        if (!cancelled) setResults(res);
      } catch {}
      if (!cancelled) setLoading(false);
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, activeSection]);

  const filteredResults =
    selectedGenre === 'All'
      ? results
      : results.filter((item) =>
          item.genres?.some((g) => g.toLowerCase().includes(selectedGenre.toLowerCase()))
        );

  return (
    <View style={[styles.container, { paddingTop: insets.top + S.s }]}>
      {/* Search Input Bar */}
      <View style={styles.searchBarWrapper}>
        <Glass radius={R.pill} style={styles.searchGlass}>
          <NeuIcon name="search" size={17} color={C.accent} style={{ marginRight: 8 }} />
          <TextInput
            placeholder={`Search ${activeSection === 'anime' ? 'Anime...' : 'Movies & Series...'}`}
            placeholderTextColor={C.textMuted}
            value={query}
            onChangeText={setQuery}
            style={styles.textInput}
            autoCapitalize="none"
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')}>
              <NeuIcon name="close-circle" size={17} color={C.accent} />
            </Pressable>
          )}
        </Glass>
      </View>

      {/* Fixed-Height Compact Genre Filter Chips */}
      <View style={styles.genreBarWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.genreScrollView}
          contentContainerStyle={styles.genreScroll}
        >
          {genres.map((genre) => {
            const isSelected = selectedGenre === genre;
            return (
              <Pressable
                key={genre}
                onPress={() => setSelectedGenre(genre)}
                style={[
                  styles.genreChip,
                  isSelected && styles.activeGenreChip,
                ]}
              >
                <T size={11} w={isSelected ? 'bold' : 'med'} color={isSelected ? C.text : C.textSecondary}>
                  {genre}
                </T>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Results Content */}
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={C.accent} />
        </View>
      ) : filteredResults.length > 0 ? (
        <ScrollView contentContainerStyle={styles.gridContent}>
          <View style={styles.grid}>
            {filteredResults.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => onSelectMedia(item)}
                style={{ width: cardWidth, height: cardWidth * 1.5 }}
              >
                <Glass radius={R.m} style={styles.cardGlass}>
                  <Image
                    source={{ uri: item.posterUrl }}
                    style={styles.posterImage}
                    resizeMode="cover"
                  />
                  <View style={styles.cardTitleOverlay}>
                    <T size={11} w="bold" numberOfLines={1}>
                      {item.title}
                    </T>
                  </View>
                </Glass>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : query.length > 0 ? (
        <View style={styles.centered}>
          <T size={14} color={C.textMuted}>
            No results found for "{query}"
          </T>
        </View>
      ) : (
        <View style={styles.centered}>
          <NeuIcon name="compass-outline" size={44} color={C.accent} />
          <T size={14} color={C.textMuted} style={{ marginTop: 10 }}>
            Discover top trending {activeSection === 'anime' ? 'anime' : 'movies & shows'}
          </T>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  searchBarWrapper: {
    paddingHorizontal: S.l,
    marginBottom: 8,
  },
  searchGlass: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 42,
    paddingHorizontal: 14,
    borderRadius: R.pill,
    borderWidth: 1,
    borderColor: C.borderLight,
    backgroundColor: 'rgba(10, 11, 16, 0.9)',
  },
  textInput: {
    flex: 1,
    color: C.text,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  genreBarWrapper: {
    height: 32,
    marginBottom: 8,
  },
  genreScrollView: {
    flexGrow: 0,
  },
  genreScroll: {
    paddingHorizontal: S.l,
    gap: 6,
    alignItems: 'center',
  },
  genreChip: {
    height: 26,
    paddingHorizontal: 11,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: R.pill,
    backgroundColor: 'rgba(12, 14, 20, 0.88)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.24)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.82)',
  },
  activeGenreChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderTopColor: 'rgba(255, 255, 255, 0.48)',
  },
  gridContent: {
    paddingHorizontal: S.l,
    paddingBottom: 105,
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
  posterImage: {
    width: '100%',
    height: '100%',
  },
  cardTitleOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 5,
    backgroundColor: 'rgba(2, 2, 4, 0.82)',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 100,
  },
});
