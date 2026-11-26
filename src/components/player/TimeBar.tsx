import React, { useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { C } from '../../theme/tokens';

interface TimeBarProps {
  currentTime: number;
  duration: number;
  scrubTime: number | null;
  onSeek: (time: number) => void;
  onScrubStart?: () => void;
  onScrubMove?: (time: number) => void;
}

export function TimeBar({
  currentTime,
  duration,
  scrubTime,
  onSeek,
  onScrubStart,
  onScrubMove,
}: TimeBarProps) {
  const barWidthRef = useRef(1);
  const barLeftPageXRef = useRef(0);
  const durationRef = useRef(duration);
  const onSeekRef = useRef(onSeek);
  const onScrubStartRef = useRef(onScrubStart);
  const onScrubMoveRef = useRef(onScrubMove);

  durationRef.current = duration;
  onSeekRef.current = onSeek;
  onScrubStartRef.current = onScrubStart;
  onScrubMoveRef.current = onScrubMove;

  const activeTime = scrubTime !== null ? scrubTime : currentTime;
  const progress = duration > 0 ? Math.min(1, Math.max(0, activeTime / duration)) : 0;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        onScrubStartRef.current?.();
        const locX = e.nativeEvent.locationX;
        barLeftPageXRef.current = e.nativeEvent.pageX - locX;
        const w = barWidthRef.current || 1;
        const ratio = Math.min(1, Math.max(0, locX / w));
        onScrubMoveRef.current?.(ratio * (durationRef.current || 0));
      },
      onPanResponderMove: (e) => {
        const w = barWidthRef.current || 1;
        const x = e.nativeEvent.pageX - barLeftPageXRef.current;
        const ratio = Math.min(1, Math.max(0, x / w));
        onScrubMoveRef.current?.(ratio * (durationRef.current || 0));
      },
      onPanResponderRelease: (e) => {
        const w = barWidthRef.current || 1;
        const x = e.nativeEvent.pageX - barLeftPageXRef.current;
        const ratio = Math.min(1, Math.max(0, x / w));
        onSeekRef.current(ratio * (durationRef.current || 0));
      },
    })
  ).current;

  return (
    <View
      style={styles.touchArea}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0) barWidthRef.current = w;
      }}
      {...panResponder.panHandlers}
    >
      {/* Ultra Sleek Single-Line Track (Zero Background Dock) */}
      <View pointerEvents="none" style={styles.trackBackground}>
        <View style={[styles.trackFill, { width: `${progress * 100}%` }]} />
      </View>

      {/* Scrub Thumb */}
      <View
        pointerEvents="none"
        style={[
          styles.thumb,
          {
            left: `${progress * 100}%`,
            transform: [{ translateX: -5 }],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  touchArea: {
    height: 26,
    justifyContent: 'center',
    position: 'relative',
    width: '100%',
  },
  trackBackground: {
    height: 2.5,
    backgroundColor: 'rgba(255, 255, 255, 0.26)',
    borderRadius: 1.5,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  thumb: {
    position: 'absolute',
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.75,
    shadowRadius: 3,
    elevation: 3,
  },
});
