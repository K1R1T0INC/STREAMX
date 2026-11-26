import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { C, R } from '../theme/tokens';
import { TabKey, useAppStore } from '../state/store';

export function BottomDock() {
  const { activeTab, setActiveTab } = useAppStore();

  const tabs: Array<{
    key: TabKey;
    icon: keyof typeof Ionicons.glyphMap;
    activeIcon: keyof typeof Ionicons.glyphMap;
  }> = [
    { key: 'home', icon: 'home-outline', activeIcon: 'home' },
    { key: 'search', icon: 'compass-outline', activeIcon: 'compass' },
    { key: 'downloads', icon: 'cloud-download-outline', activeIcon: 'cloud-download' },
    { key: 'library', icon: 'film-outline', activeIcon: 'film' },
  ];

  return (
    <View style={styles.dockWrapper} pointerEvents="box-none">
      <View style={styles.dockContainer}>
        <BlurView intensity={48} tint="dark" style={StyleSheet.absoluteFill} />
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,255,255,0.12)', 'rgba(255,255,255,0.02)', 'rgba(0,0,0,0.34)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />

        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          const iconName = isActive ? tab.activeIcon : tab.icon;
          return (
            <Pressable
              key={tab.key}
              focusable={false}
              onPress={() => setActiveTab(tab.key)}
              style={styles.tabButton}
            >
              {/* Bare 3D Neumorphic Glass Icon (no enclosing circle or focus box) */}
              <View
                style={[
                  styles.neuIconLayer,
                  isActive ? styles.activeIconScale : styles.inactiveIconScale,
                ]}
              >
                {/* Bottom-right recessed dark bevel */}
                <Ionicons
                  name={iconName}
                  size={23}
                  color="rgba(0, 0, 0, 0.85)"
                  style={styles.iconShadowOffset}
                />
                {/* Top-left specular frosted glass bevel */}
                <Ionicons
                  name={iconName}
                  size={23}
                  color={isActive ? 'rgba(255, 255, 255, 0.66)' : 'rgba(255, 255, 255, 0.22)'}
                  style={styles.iconHighlightOffset}
                />
                {/* Frosted glass icon face */}
                <Ionicons
                  name={iconName}
                  size={23}
                  color={isActive ? 'rgba(255, 255, 255, 0.95)' : 'rgba(205, 215, 232, 0.50)'}
                  style={isActive ? styles.activeNeuFace : styles.inactiveNeuFace}
                />
              </View>
              {isActive && <View style={styles.activeBar} />}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dockWrapper: {
    position: 'absolute',
    bottom: 22,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 100,
  },
  dockContainer: {
    flexDirection: 'row',
    width: 286,
    height: 58,
    borderRadius: R.pill,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderTopWidth: 1.4,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 2,
    borderTopColor: 'rgba(255, 255, 255, 0.26)',
    borderLeftColor: 'rgba(255, 255, 255, 0.16)',
    borderBottomColor: 'rgba(0, 0, 0, 0.90)',
    borderRightColor: 'rgba(0, 0, 0, 0.72)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.75,
    shadowRadius: 18,
    elevation: 14,
    backgroundColor: 'rgba(13, 15, 23, 0.90)',
  },
  tabButton: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  neuIconLayer: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  activeIconScale: {
    transform: [{ scale: 1.1 }, { translateY: -1 }],
  },
  inactiveIconScale: {
    transform: [{ scale: 1 }],
  },
  iconShadowOffset: {
    position: 'absolute',
    transform: [{ translateX: 1.2 }, { translateY: 1.6 }],
  },
  iconHighlightOffset: {
    position: 'absolute',
    transform: [{ translateX: -0.9 }, { translateY: -1.0 }],
  },
  activeNeuFace: {
    textShadowColor: 'rgba(255, 255, 255, 0.48)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  inactiveNeuFace: {
    textShadowColor: 'rgba(0, 0, 0, 0.68)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  activeBar: {
    position: 'absolute',
    bottom: 7,
    width: 14,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    shadowColor: '#FFFFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 5,
  },
});
