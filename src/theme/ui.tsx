import React from 'react';
import {
  Animated,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { C, R } from './tokens';

export type IconName = keyof typeof Ionicons.glyphMap;

interface GlassProps {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  intensity?: number;
  elevated?: boolean;
  borderWidth?: number;
  blur?: boolean;
}

/**
 * 3D Neumorphic Glass Container:
 * Uses lightweight GPU frosted gradient + top-left specular bevels + bottom-right shadows by default
 * for 120fps scrolling, with optional native BlurView (`blur`) reserved for floating overlays.
 */
export function Glass({
  children,
  style,
  radius = R.m,
  intensity = 34,
  elevated = false,
  blur = false,
}: GlassProps) {
  return (
    <View
      style={[
        styles.glassContainer,
        {
          borderRadius: radius,
          backgroundColor: elevated ? C.bgGlassElevated : C.bgGlass,
          borderTopColor: elevated ? C.borderActive : C.neuTopLight,
          borderLeftColor: elevated ? C.neuTopLight : C.neuLeftLight,
          borderBottomColor: C.neuBottomShade,
          borderRightColor: C.neuRightShade,
        },
        style,
      ]}
    >
      {blur && (
        <BlurView
          intensity={intensity}
          tint="dark"
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        />
      )}
      <LinearGradient
        pointerEvents="none"
        colors={
          elevated
            ? ['rgba(255, 255, 255, 0.14)', 'rgba(255, 255, 255, 0.03)', 'rgba(0, 0, 0, 0.24)']
            : ['rgba(255, 255, 255, 0.09)', 'rgba(255, 255, 255, 0.02)', 'rgba(0, 0, 0, 0.30)']
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      />
      {children}
    </View>
  );
}

interface NeuButtonProps {
  onPress?: () => void;
  style?: ViewStyle;
  children: React.ReactNode;
  radius?: number;
  active?: boolean;
}

export function NeuButton({
  onPress,
  style,
  children,
  radius = R.pill,
  active = false,
}: NeuButtonProps) {
  const scale = React.useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    Animated.spring(scale, {
      toValue: 0.94,
      useNativeDriver: true,
      speed: 22,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 22,
    }).start();
  };

  return (
    <Pressable
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
    >
      <Animated.View style={[{ transform: [{ scale }] }, style]}>
        <Glass
          radius={radius}
          elevated={active}
          style={[
            styles.neuButton,
            active ? { backgroundColor: 'rgba(255, 255, 255, 0.16)' } : {},
          ]}
        >
          {children}
        </Glass>
      </Animated.View>
    </Pressable>
  );
}

const neuIconStyles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  layer: {
    position: 'absolute',
  },
});

export interface NeuIconProps {
  name: React.ComponentProps<typeof Ionicons>['name'];
  size?: number;
  color?: string;
  active?: boolean;
  accentGlow?: boolean;
  style?: import('react-native').StyleProp<import('react-native').ViewStyle>;
}

/**
 * 3D sculpted frosted-glass neumorphic icon matching the BottomDock icons.
 */
export function NeuIcon({
  name,
  size = 20,
  color = 'rgba(244, 247, 255, 0.94)',
  active = false,
  accentGlow = false,
  style,
}: NeuIconProps) {
  const recessDx = size >= 18 ? 1.1 : 0.75;
  const recessDy = size >= 18 ? 1.4 : 0.95;
  const specDx = size >= 18 ? -0.8 : -0.55;
  const specDy = size >= 18 ? -0.9 : -0.65;
  const glow = active || accentGlow;

  return (
    <View style={[neuIconStyles.wrap, style]}>
      <Ionicons
        name={name}
        size={size}
        color="rgba(0, 0, 0, 0.86)"
        style={[
          neuIconStyles.layer,
          { transform: [{ translateX: recessDx }, { translateY: recessDy }] },
        ]}
      />
      <Ionicons
        name={name}
        size={size}
        color={glow ? 'rgba(255, 255, 255, 0.66)' : 'rgba(255, 255, 255, 0.30)'}
        style={[
          neuIconStyles.layer,
          { transform: [{ translateX: specDx }, { translateY: specDy }] },
        ]}
      />
      <Ionicons
        name={name}
        size={size}
        color={color}
        style={{
          textShadowColor: glow
            ? 'rgba(255, 255, 255, 0.52)'
            : 'rgba(255, 255, 255, 0.20)',
          textShadowOffset: { width: 0, height: 0 },
          textShadowRadius: glow ? 8 : 3,
        }}
      />
    </View>
  );
}

interface GlassPillProps {
  label: string;
  icon?: IconName;
  onPress?: () => void;
  active?: boolean;
  filled?: boolean;
  style?: ViewStyle;
}

export function GlassPill({
  label,
  icon,
  onPress,
  active = false,
  filled = false,
  style,
}: GlassPillProps) {
  return (
    <NeuButton onPress={onPress} active={active} style={style}>
      <View
        style={[
          styles.pillInner,
          filled && { backgroundColor: 'rgba(255, 255, 255, 0.14)' },
        ]}
      >
        {icon && (
          <NeuIcon
            name={icon}
            size={16}
            color={C.accent}
            active={active}
            style={{ marginRight: 6 }}
          />
        )}
        <T w="bold" size={13}>
          {label}
        </T>
      </View>
    </NeuButton>
  );
}

interface BadgeProps {
  text: string;
  variant?: 'match' | 'quality' | 'rating' | 'liked';
  icon?: IconName;
  style?: ViewStyle;
}

export function Badge({ text, variant = 'quality', icon, style }: BadgeProps) {
  let color = C.textSecondary;
  let bg = 'rgba(255, 255, 255, 0.08)';
  let borderColor = C.borderSubtle;

  if (variant === 'match') {
    color = C.accentGreen;
    bg = 'transparent';
    borderColor = 'transparent';
  } else if (variant === 'liked') {
    color = C.text;
    bg = 'rgba(255, 255, 255, 0.14)';
    borderColor = 'rgba(255, 255, 255, 0.30)';
  } else if (variant === 'quality') {
    color = C.text;
    borderColor = 'rgba(255, 255, 255, 0.22)';
  }

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: bg, borderColor },
        style,
      ]}
    >
      {icon && (
        <NeuIcon
          name={icon}
          size={12}
          color={C.text}
          style={{ marginRight: 4 }}
        />
      )}
      <T
        size={11}
        w="bold"
        color={color}
        style={{ letterSpacing: 0.3 }}
      >
        {text}
      </T>
    </View>
  );
}

interface TextProps {
  children?: React.ReactNode;
  size?: number;
  w?: 'reg' | 'med' | 'semi' | 'bold' | 'heavy';
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  align?: 'left' | 'center' | 'right';
}

export function T({
  children,
  size = 14,
  w = 'reg',
  color = C.text,
  style,
  numberOfLines,
  align = 'left',
}: TextProps) {
  const fontWeight =
    w === 'heavy'
      ? '800'
      : w === 'bold'
      ? '700'
      : w === 'semi'
      ? '600'
      : w === 'med'
      ? '500'
      : '400';

  const isBold = w === 'bold' || w === 'heavy';
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[
        {
          fontSize: size,
          fontWeight,
          color,
          textAlign: align,
          letterSpacing: isBold ? 0.25 : 0.1,
          textShadowColor: isBold
            ? 'rgba(0, 0, 0, 0.88)'
            : 'rgba(0, 0, 0, 0.72)',
          textShadowOffset: { width: 0.6, height: isBold ? 1.5 : 1.1 },
          textShadowRadius: isBold ? 3.5 : 2.2,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  glassContainer: {
    overflow: 'hidden',
    position: 'relative',
    borderTopWidth: 1.25,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1.75,
    shadowColor: C.shadowDark,
    shadowOffset: { width: 2, height: 8 },
    shadowOpacity: 0.72,
    shadowRadius: 12,
    elevation: 9,
  },
  neuButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: R.pill,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: R.xs,
    borderWidth: 1,
  },
});
