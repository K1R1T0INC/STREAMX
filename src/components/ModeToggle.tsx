import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { C, R } from '../theme/tokens';
import { Glass, NeuIcon, T } from '../theme/ui';
import { useAppStore } from '../state/store';

export function ModeToggle() {
  const { activeSection, setActiveSection } = useAppStore();
  const slideAnim = useRef(new Animated.Value(activeSection === 'anime' ? 0 : 1)).current;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: activeSection === 'anime' ? 0 : 1,
      useNativeDriver: false,
      friction: 8,
      tension: 65,
    }).start();
  }, [activeSection, slideAnim]);

  const leftPosition = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['1.5%', '49%'],
  });

  return (
    <View style={styles.container}>
      <Glass radius={R.pill} intensity={38} blur style={styles.capsule}>
        {/* Raised 3D Neumorphic Glass Slider */}
        <Animated.View
          style={[
            styles.sliderIndicator,
            {
              left: leftPosition,
            },
          ]}
        />

        {/* Anime Segment */}
        <Pressable style={styles.segment} onPress={() => setActiveSection('anime')}>
          <View style={styles.segmentContent}>
            <NeuIcon
              name="sparkles"
              size={14}
              color={activeSection === 'anime' ? 'rgba(255, 255, 255, 0.95)' : 'rgba(202, 212, 230, 0.54)'}
              active={activeSection === 'anime'}
              style={{ marginRight: 6 }}
            />
            <T
              size={13}
              w={activeSection === 'anime' ? 'bold' : 'med'}
              color={activeSection === 'anime' ? C.text : C.textMuted}
            >
              Anime
            </T>
          </View>
        </Pressable>

        {/* Movies & Shows Segment */}
        <Pressable style={styles.segment} onPress={() => setActiveSection('movie')}>
          <View style={styles.segmentContent}>
            <NeuIcon
              name="film"
              size={14}
              color={activeSection === 'movie' ? 'rgba(255, 255, 255, 0.95)' : 'rgba(202, 212, 230, 0.54)'}
              active={activeSection === 'movie'}
              style={{ marginRight: 6 }}
            />
            <T
              size={13}
              w={activeSection === 'movie' ? 'bold' : 'med'}
              color={activeSection === 'movie' ? C.text : C.textMuted}
            >
              Movies & Shows
            </T>
          </View>
        </Pressable>
      </Glass>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'center',
    marginVertical: 8,
    zIndex: 10,
  },
  capsule: {
    flexDirection: 'row',
    height: 42,
    width: 280,
    borderRadius: R.pill,
    padding: 3,
    position: 'relative',
    alignItems: 'center',
    backgroundColor: 'rgba(8, 9, 14, 0.90)',
  },
  sliderIndicator: {
    position: 'absolute',
    width: '49%',
    height: 34,
    borderRadius: R.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderTopWidth: 1.2,
    borderLeftWidth: 1,
    borderBottomWidth: 1.5,
    borderRightWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.36)',
    borderLeftColor: 'rgba(255, 255, 255, 0.22)',
    borderBottomColor: 'rgba(0, 0, 0, 0.72)',
    borderRightColor: 'rgba(0, 0, 0, 0.5)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.55,
    shadowRadius: 6,
    elevation: 5,
  },
  segment: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  segmentContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
