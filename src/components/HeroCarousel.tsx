import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Dimensions,
  Pressable,
  Image,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MediaItem } from '../types/media';
import { C, R, S } from '../theme/tokens';
import { Glass, GlassPill, NeuIcon, T } from '../theme/ui';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const HERO_HEIGHT = 440;

interface HeroCarouselProps {
  items: MediaItem[];
  onPlay: (item: MediaItem) => void;
  onDetails: (item: MediaItem) => void;
}

export function HeroCarousel({ items, onPlay, onDetails }: HeroCarouselProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (items.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % items.length);
    }, 8000);
    return () => clearInterval(timer);
  }, [items.length]);

  if (!items || items.length === 0) return null;
  const current = items[index] || items[0];

  return (
    <View style={styles.container}>
      {/* Backdrop Image */}
      <Image
        source={{ uri: current.backdropUrl || current.posterUrl }}
        style={styles.backdropImage}
        resizeMode="cover"
      />

      {/* Cinematic Gradient Fade into OLED Black */}
      <LinearGradient
        colors={[
          'rgba(7, 8, 10, 0.2)',
          'rgba(7, 8, 10, 0.4)',
          'rgba(7, 8, 10, 0.85)',
          C.bg,
        ]}
        locations={[0, 0.4, 0.75, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Hero Content */}
      <View style={styles.content}>
        {/* Stylized Title Logo */}
        <T
          size={30}
          w="heavy"
          align="center"
          style={styles.heroTitle}
          numberOfLines={2}
        >
          {current.title.toUpperCase()}
        </T>

        {/* Action Buttons Row */}
        <View style={styles.buttonsRow}>
          {/* Play Button */}
          <Pressable onPress={() => onPlay(current)}>
            <Glass radius={R.pill} elevated style={styles.playPill}>
              <View style={styles.pillInner}>
                <NeuIcon
                  name="play"
                  size={18}
                  color={C.accent}
                  accentGlow
                  style={{ marginRight: 6 }}
                />
                <T size={14} w="bold" color={C.text}>
                  Play
                </T>
              </View>
            </Glass>
          </Pressable>

          {/* Details Button */}
          <Pressable onPress={() => onDetails(current)}>
            <Glass radius={R.pill} style={styles.detailsPill}>
              <View style={styles.pillInner}>
                <T size={14} w="bold" color={C.textSecondary}>
                  Details
                </T>
              </View>
            </Glass>
          </Pressable>
        </View>

        {/* Carousel Indicators */}
        {items.length > 1 && (
          <View style={styles.indicators}>
            {items.map((_, i) => (
              <View
                key={i}
                style={[
                  styles.dot,
                  i === index && styles.activeDot,
                ]}
              />
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: SCREEN_WIDTH,
    height: HERO_HEIGHT,
    position: 'relative',
    justifyContent: 'flex-end',
  },
  backdropImage: {
    ...StyleSheet.absoluteFill,
    width: SCREEN_WIDTH,
    height: HERO_HEIGHT,
  },
  content: {
    paddingHorizontal: S.l,
    paddingBottom: S.m,
    alignItems: 'center',
  },
  heroTitle: {
    color: C.text,
    letterSpacing: 2,
    marginBottom: S.m,
    textShadowColor: 'rgba(255, 255, 255, 0.34)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  buttonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: S.m,
  },
  playPill: {
    backgroundColor: 'rgba(20, 23, 33, 0.90)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.30)',
  },
  detailsPill: {
    backgroundColor: 'rgba(13, 15, 22, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  pillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 9,
  },
  indicators: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  activeDot: {
    width: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
});
