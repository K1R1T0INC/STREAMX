import React from 'react';
import { StyleSheet, View } from 'react-native';
import { C } from '../../theme/tokens';
import { NeuIcon, T } from '../../theme/ui';

interface PlayerHudProps {
  volume: number | null; // 0..200
  brightness: number | null; // 0..100
  seekTime: { target: number; delta: number } | null;
  pinchZoom?: number | null; // 1.0..3.0
  speedPlay?: boolean;
  doubleTapIndicator?: { side: 'left' | 'right'; seconds: number } | null;
}

const formatTime = (sec: number) => {
  const t = Math.max(0, Math.floor(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
};

export function PlayerHud({
  volume,
  brightness,
  seekTime,
  pinchZoom,
  speedPlay,
  doubleTapIndicator,
}: PlayerHudProps) {
  return (
    <View pointerEvents="none" style={styles.container}>
      {/* Left Vertical Bar: Brightness (Borderless MX Player Indicator) */}
      {brightness !== null && (
        <View style={styles.leftBarWrap}>
          <View style={styles.verticalIndicator}>
            <NeuIcon
              name={brightness > 55 ? 'sunny' : 'sunny-outline'}
              size={20}
              color={C.accentYellow}
            />
            <View style={styles.verticalTrack}>
              <View
                style={[
                  styles.verticalFill,
                  {
                    height: `${Math.min(100, Math.max(0, brightness))}%`,
                    backgroundColor: C.accentYellow,
                  },
                ]}
              />
            </View>
            <T size={12} w="bold" style={styles.textShadow}>
              {Math.round(brightness)}%
            </T>
          </View>
        </View>
      )}

      {/* Right Vertical Bar: Volume 0..200% (Borderless MX Player Indicator) */}
      {volume !== null && (
        <View style={styles.rightBarWrap}>
          <View style={styles.verticalIndicator}>
            <NeuIcon
              name={
                volume <= 0
                  ? 'volume-mute'
                  : volume < 50
                  ? 'volume-low'
                  : 'volume-high'
              }
              size={20}
              color={volume > 100 ? C.accent : C.accentGreen}
              accentGlow={volume > 100}
            />
            <View style={styles.verticalTrack}>
              <View
                style={[
                  styles.verticalFill,
                  {
                    height: `${Math.min(100, (Math.max(0, volume) / 200) * 100)}%`,
                    backgroundColor: volume > 100 ? C.accent : C.accentGreen,
                  },
                ]}
              />
              <View style={styles.nominalMarker} />
            </View>
            <T
              size={12}
              w="bold"
              color={volume > 100 ? C.text : C.textSecondary}
              style={styles.textShadow}
            >
              {Math.round(volume)}%
            </T>
          </View>
        </View>
      )}

      {/* Center Horizontal Seek Scrubbing HUD (Borderless Text + Drop Shadow) */}
      {seekTime && (
        <View style={styles.centerOverlay}>
          <T size={28} w="bold" color={C.text} style={styles.textShadow}>
            {formatTime(seekTime.target)}
          </T>
          <T
            size={15}
            w="bold"
            color={seekTime.delta >= 0 ? C.text : C.textSecondary}
            style={[styles.textShadow, { marginTop: 4 }]}
          >
            [{seekTime.delta >= 0 ? '+' : ''}
            {Math.round(seekTime.delta)}s]
          </T>
        </View>
      )}

      {/* Double-Tap Seek Cumulative Indicator (Borderless Floating Icon) */}
      {doubleTapIndicator && (
        <View
          style={[
            styles.doubleTapBadge,
            doubleTapIndicator.side === 'left' ? { left: '16%' } : { right: '16%' },
          ]}
        >
          <NeuIcon
            name={doubleTapIndicator.side === 'left' ? 'play-back' : 'play-forward'}
            size={28}
            color={C.accentGreen}
            accentGlow
          />
          <T size={15} w="bold" style={[styles.textShadow, { marginTop: 4 }]}>
            {doubleTapIndicator.side === 'left' ? '-' : '+'}
            {doubleTapIndicator.seconds}s
          </T>
        </View>
      )}

      {/* SpeedPlay 2.0x Hold Label */}
      {speedPlay && (
        <View style={styles.topCenterBanner}>
          <View style={styles.inlineIndicator}>
            <NeuIcon name="play-forward" size={16} color={C.accent} accentGlow />
            <T size={13} w="bold" color={C.text} style={styles.textShadow}>
              2.0x
            </T>
          </View>
        </View>
      )}

      {/* Pinch-to-Zoom Live Scale Label */}
      {pinchZoom != null && (
        <View style={styles.topCenterBanner}>
          <View style={styles.inlineIndicator}>
            <NeuIcon name="expand-outline" size={16} color={C.accentGreen} />
            <T size={13} w="bold" style={styles.textShadow}>
              {Math.round(pinchZoom * 100)}%
            </T>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    zIndex: 25,
  },
  leftBarWrap: {
    position: 'absolute',
    left: 34,
    top: '22%',
    bottom: '22%',
    justifyContent: 'center',
  },
  rightBarWrap: {
    position: 'absolute',
    right: 34,
    top: '22%',
    bottom: '22%',
    justifyContent: 'center',
  },
  verticalIndicator: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  verticalTrack: {
    width: 4,
    height: 118,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
    justifyContent: 'flex-end',
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.7,
    shadowRadius: 3,
  },
  verticalFill: {
    width: '100%',
    borderRadius: 2,
  },
  nominalMarker: {
    position: 'absolute',
    bottom: '50%',
    left: 0,
    right: 0,
    height: 1.5,
    backgroundColor: 'rgba(255,255,255,0.65)',
  },
  centerOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doubleTapBadge: {
    position: 'absolute',
    top: '44%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topCenterBanner: {
    position: 'absolute',
    top: 26,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  inlineIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconShadow: {
    textShadowColor: 'rgba(0, 0, 0, 0.92)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  textShadow: {
    textShadowColor: 'rgba(0, 0, 0, 0.92)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
});
