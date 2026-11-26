import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import {
  findNodeHandle,
  NativeSyntheticEvent,
  requireNativeComponent,
  StyleProp,
  UIManager,
  ViewStyle,
} from 'react-native';
import { VLCPlayerTracks, VLCResizeMode } from '@lunarr/vlc-player';

const NativeStreamXExoPlayerView = requireNativeComponent<any>('StreamXExoPlayerView');

export interface ExoVideoSource {
  uri: string;
  headers?: Record<string, string>;
}

export interface ExoVideoRef {
  seek: (seconds: number) => void;
  getTracks: () => void;
  selectAudioTrack: (index: number) => void;
  selectSubtitleTrack: (index: number) => void;
  setSubtitleFile: (path: string) => void;
  clear: () => void;
}

interface ExoVideoProps {
  source?: ExoVideoSource;
  style?: StyleProp<ViewStyle>;
  paused?: boolean;
  muted?: boolean;
  rate?: number;
  volume?: number;
  resizeMode?: VLCResizeMode;
  subFontSize?: number;
  subDelayMs?: number;
  onLoad?: (e: { duration: number; currentTime: number }) => void;
  onPlaying?: () => void;
  onProgress?: (e: { currentTime: number; duration: number }) => void;
  onBuffer?: (e: { isBuffering: boolean }) => void;
  onEnd?: () => void;
  onError?: (e: { message: string; code?: string }) => void;
  onTracks?: (tracks: VLCPlayerTracks) => void;
}

function sendCmd(viewRef: React.RefObject<any>, command: string, args: any[] = []) {
  const handle = findNodeHandle(viewRef.current);
  if (!handle) return;
  try {
    UIManager.dispatchViewManagerCommand(handle, command as any, args);
  } catch {
    const config = UIManager.getViewManagerConfig?.('StreamXExoPlayerView') as any;
    const cmdId = config?.Commands?.[command];
    if (cmdId != null) {
      UIManager.dispatchViewManagerCommand(handle, cmdId, args);
    }
  }
}

export const ExoVideo = React.memo(
  forwardRef<ExoVideoRef, ExoVideoProps>(
    (
      {
        source,
        style,
        paused = false,
        muted = false,
        rate = 1,
        volume = 100,
        resizeMode = 'contain',
        subFontSize = 16,
        subDelayMs = 0,
        onLoad,
        onPlaying,
        onProgress,
        onBuffer,
        onEnd,
        onError,
        onTracks,
      },
      ref
    ) => {
      const nativeRef = useRef<any>(null);

      useImperativeHandle(ref, () => ({
        seek: (seconds: number) => sendCmd(nativeRef, 'seekTo', [seconds]),
        getTracks: () => sendCmd(nativeRef, 'getTracks'),
        selectAudioTrack: (index: number) => sendCmd(nativeRef, 'selectAudioTrack', [index]),
        selectSubtitleTrack: (index: number) => sendCmd(nativeRef, 'selectSubtitleTrack', [index]),
        setSubtitleFile: (path: string) => sendCmd(nativeRef, 'setSubtitleFile', [path]),
        clear: () => sendCmd(nativeRef, 'clear'),
      }));

      return (
        <NativeStreamXExoPlayerView
          ref={nativeRef}
          style={style}
          source={source}
          paused={paused}
          muted={muted}
          rate={rate}
          volume={Math.round(volume)}
          resizeMode={resizeMode}
          subFontSize={subFontSize}
          subDelayMs={Math.round(subDelayMs)}
          onExoLoad={(e: NativeSyntheticEvent<{ duration: number; currentTime: number }>) => {
            onLoad?.(e.nativeEvent);
          }}
          onExoPlaying={() => {
            onPlaying?.();
          }}
          onExoProgress={(e: NativeSyntheticEvent<{ currentTime: number; duration: number }>) => {
            onProgress?.(e.nativeEvent);
          }}
          onExoBuffer={(e: NativeSyntheticEvent<{ isBuffering: boolean }>) => {
            onBuffer?.(e.nativeEvent);
          }}
          onExoEnd={() => {
            onEnd?.();
          }}
          onExoError={(e: NativeSyntheticEvent<{ message: string; code?: string }>) => {
            onError?.(e.nativeEvent);
          }}
          onExoTracks={(e: NativeSyntheticEvent<VLCPlayerTracks>) => {
            onTracks?.(e.nativeEvent);
          }}
        />
      );
    }
  )
);
