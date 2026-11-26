import React from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MediaItem } from '../types/media';
import { C, R, S } from '../theme/tokens';
import { Glass, T } from '../theme/ui';

interface MediaShelfProps {
  title: string;
  items: MediaItem[];
  onSelect: (item: MediaItem) => void;
  onSeeAll?: () => void;
}

export function MediaShelf({ title, items, onSelect, onSeeAll }: MediaShelfProps) {
  if (!items || items.length === 0) return null;

  return (
    <View style={styles.container}>
      {/* Shelf Header */}
      <View style={styles.header}>
        <T size={18} w="bold">
          {title}
        </T>
        {onSeeAll && (
          <Pressable onPress={onSeeAll}>
            <T size={13} color={C.textSecondary} w="med">
              See all
            </T>
          </Pressable>
        )}
      </View>

      {/* Horizontal Carousel */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {items.map((item) => (
          <Pressable key={item.id} onPress={() => onSelect(item)} style={styles.cardWrapper}>
            <Glass radius={R.m} elevated style={styles.card}>
              <Image
                source={{ uri: item.posterUrl }}
                style={styles.poster}
                resizeMode="cover"
              />
              <LinearGradient
                colors={['transparent', 'rgba(4, 5, 8, 0.92)']}
                style={styles.titleOverlay}
              >
                <T size={12} w="bold" numberOfLines={1} color={C.text}>
                  {item.title}
                </T>
              </LinearGradient>
            </Glass>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: S.m,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: S.l,
    marginBottom: S.s,
  },
  scrollContent: {
    paddingHorizontal: S.l,
    gap: 12,
  },
  cardWrapper: {
    width: 120,
    height: 175,
  },
  card: {
    width: '100%',
    height: '100%',
    borderRadius: R.m,
    overflow: 'hidden',
    position: 'relative',
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  titleOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
});
