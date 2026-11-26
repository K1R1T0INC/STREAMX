import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { VLCPlayerTracks } from '@lunarr/vlc-player';
import { EpisodeItem, SeasonItem } from '../../types/media';
import { StreamSource, SubtitleTrack } from '../../types/stream';
import { C, R } from '../../theme/tokens';
import { Glass, NeuIcon, T } from '../../theme/ui';
import { MovieMetadataService } from '../../core/movieMetadata';

export type PlayerPanelType = 'episodes' | 'subtitles' | 'audio' | 'scale' | 'speed' | 'sources' | null;
export type ScaleMode = 'contain' | 'stretch' | 'cover' | 'center';

interface PanelFrameProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

function PanelFrame({ title, onClose, children }: PanelFrameProps) {
  return (
    <View style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <Glass radius={R.l} style={styles.panelCard}>
        <View style={styles.panelHeader}>
          <T size={15} w="bold">
            {title}
          </T>
          <Pressable onPress={onClose} style={styles.closeBtn}>
            <NeuIcon name="close" size={19} color={C.accent} />
          </Pressable>
        </View>
        <ScrollView style={styles.panelScroll} showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      </Glass>
    </View>
  );
}

interface EpisodesPanelProps {
  mediaType: 'anime' | 'movie' | 'tv';
  tmdbId?: number;
  fallbackBackdrop?: string;
  episodes: EpisodeItem[];
  seasons?: SeasonItem[];
  currentSeason: number;
  currentEpisode: number;
  onSelectEpisode: (season: number, episode: number) => void;
  onUpdateEpisodes?: (eps: EpisodeItem[]) => void;
  onClose: () => void;
}

export function EpisodesPanel({
  mediaType,
  tmdbId,
  fallbackBackdrop,
  episodes,
  seasons,
  currentSeason,
  currentEpisode,
  onSelectEpisode,
  onUpdateEpisodes,
  onClose,
}: EpisodesPanelProps) {
  const [viewSeason, setViewSeason] = useState(
    episodes[0]?.seasonNumber || currentSeason || 1
  );
  const [loadingSeason, setLoadingSeason] = useState(false);

  const handleSwitchSeason = async (snNum: number) => {
    setViewSeason(snNum);
    if (mediaType !== 'tv' || !tmdbId) return;
    setLoadingSeason(true);
    try {
      const eps = await MovieMetadataService.getInstance().getTvSeasonEpisodes(
        tmdbId,
        snNum,
        fallbackBackdrop
      );
      if (eps.length > 0 && onUpdateEpisodes) {
        onUpdateEpisodes(eps);
      }
    } finally {
      setLoadingSeason(false);
    }
  };

  return (
    <PanelFrame title="Episodes" onClose={onClose}>
      {mediaType === 'tv' && seasons && seasons.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, marginBottom: 10 }}
        >
          {seasons.map((sn) => {
            const active = sn.seasonNumber === viewSeason;
            return (
              <Pressable
                key={sn.seasonNumber}
                onPress={() => handleSwitchSeason(sn.seasonNumber)}
                style={[styles.chip, active && styles.activeChip]}
              >
                <T size={11} w="bold" color={active ? C.text : C.textSecondary}>
                  S{sn.seasonNumber}
                </T>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {loadingSeason ? (
        <T size={12} color={C.textMuted} style={{ paddingVertical: 16 }}>
          Loading Season {viewSeason}...
        </T>
      ) : episodes.length === 0 ? (
        <T size={12} color={C.textMuted} style={{ paddingVertical: 16 }}>
          No episodes metadata available for this title.
        </T>
      ) : (
        <View style={{ gap: 6 }}>
          {episodes.map((ep) => {
            const epSeason = ep.seasonNumber || viewSeason || 1;
            const active = epSeason === currentSeason && ep.episodeNumber === currentEpisode;
            return (
              <Pressable
                key={`${epSeason}-${ep.episodeNumber}-${ep.id}`}
                onPress={() => {
                  onSelectEpisode(epSeason, ep.episodeNumber);
                  onClose();
                }}
                style={[styles.rowItem, active && styles.activeRowItem]}
              >
                <View style={{ flex: 1 }}>
                  <T size={13} w="bold" color={C.text} numberOfLines={1}>
                    {mediaType === 'tv' ? `S${epSeason}E${ep.episodeNumber}` : `Ep ${ep.episodeNumber}`} • {ep.title}
                  </T>
                  {!!ep.duration && (
                    <T size={11} color={C.textMuted}>
                      {ep.duration} min
                    </T>
                  )}
                </View>
                {active && <NeuIcon name="volume-high" size={16} color={C.accent} accentGlow />}
              </Pressable>
            );
          })}
        </View>
      )}
    </PanelFrame>
  );
}

interface SubtitlesPanelProps {
  tracks: VLCPlayerTracks;
  externalSubtitles: SubtitleTrack[];
  activeExternalUrl: string | null;
  subDelayMs: number;
  subFontSize: number;
  onSelectEmbeddedSub: (id: number) => void;
  onSelectExternalSub: (sub: SubtitleTrack) => void;
  onDisableSub: () => void;
  onChangeDelay: (ms: number) => void;
  onChangeFontSize: (sz: number) => void;
  onClose: () => void;
}

export function SubtitlesPanel({
  tracks,
  externalSubtitles,
  activeExternalUrl,
  subDelayMs,
  subFontSize,
  onSelectEmbeddedSub,
  onSelectExternalSub,
  onDisableSub,
  onChangeDelay,
  onChangeFontSize,
  onClose,
}: SubtitlesPanelProps) {
  const isDisabled = !activeExternalUrl && tracks.subtitleIndex === -1;

  return (
    <PanelFrame title="Subtitles" onClose={onClose}>
      {/* Sync Delay & Font Size */}
      <View style={styles.controlBlock}>
        <View style={styles.controlHeader}>
          <T size={12} color={C.textSecondary}>Subtitle Delay</T>
          <T size={12} w="bold" color={C.text}>{subDelayMs > 0 ? `+${subDelayMs}` : subDelayMs} ms</T>
        </View>
        <View style={styles.btnRow}>
          <Pressable onPress={() => onChangeDelay(subDelayMs - 250)} style={styles.miniBtn}>
            <T size={11} w="bold">-250ms</T>
          </Pressable>
          <Pressable onPress={() => onChangeDelay(0)} style={styles.miniBtn}>
            <T size={11} w="bold">Reset</T>
          </Pressable>
          <Pressable onPress={() => onChangeDelay(subDelayMs + 250)} style={styles.miniBtn}>
            <T size={11} w="bold">+250ms</T>
          </Pressable>
        </View>
      </View>

      <View style={styles.controlBlock}>
        <View style={styles.controlHeader}>
          <T size={12} color={C.textSecondary}>Subtitle Size</T>
        </View>
        <View style={styles.btnRow}>
          {[
            { label: 'Small', val: 12 },
            { label: 'Medium', val: 16 },
            { label: 'Large', val: 20 },
            { label: 'XL', val: 24 },
          ].map((opt) => (
            <Pressable
              key={opt.val}
              onPress={() => onChangeFontSize(opt.val)}
              style={[styles.miniBtn, subFontSize === opt.val && styles.activeChip]}
            >
              <T size={11} w="bold">{opt.label}</T>
            </Pressable>
          ))}
        </View>
      </View>

      <Pressable
        onPress={onDisableSub}
        style={[styles.rowItem, isDisabled && styles.activeRowItem]}
      >
        <T size={13} w="bold" color={C.text}>
          Off (Disabled)
        </T>
        {isDisabled && <NeuIcon name="checkmark" size={16} color={C.accent} accentGlow />}
      </Pressable>

      {/* Embedded VLC Subtitle Tracks */}
      {tracks.subtitle.length > 0 && (
        <>
          <T size={11} color={C.textMuted} style={styles.groupLabel}>
            EMBEDDED STREAM SUBTITLES
          </T>
          {tracks.subtitle.map((t) => {
            const active = !activeExternalUrl && tracks.subtitleIndex === t.id;
            return (
              <Pressable
                key={`emb-sub-${t.id}`}
                onPress={() => onSelectEmbeddedSub(t.id)}
                style={[styles.rowItem, active && styles.activeRowItem]}
              >
                <T size={13} w="semi" color={C.text} numberOfLines={1} style={{ flex: 1 }}>
                  {t.name || `Track ${t.id}`}
                </T>
                {active && <NeuIcon name="checkmark" size={16} color={C.accent} accentGlow />}
              </Pressable>
            );
          })}
        </>
      )}

      {/* External Zoko / OpenSubtitles / CNCVerse Subtitles */}
      {externalSubtitles.length > 0 && (
        <>
          <T size={11} color={C.textMuted} style={styles.groupLabel}>
            ONLINE SUBTITLES ({externalSubtitles.length})
          </T>
          {externalSubtitles.map((sub, i) => {
            const active = activeExternalUrl === sub.url;
            return (
              <Pressable
                key={`ext-sub-${i}-${sub.url}`}
                onPress={() => onSelectExternalSub(sub)}
                style={[styles.rowItem, active && styles.activeRowItem]}
              >
                <T size={13} w="semi" color={C.text} numberOfLines={1} style={{ flex: 1 }}>
                  {sub.label || sub.lang.toUpperCase()}
                </T>
                {active && <NeuIcon name="checkmark" size={16} color={C.accent} accentGlow />}
              </Pressable>
            );
          })}
        </>
      )}
    </PanelFrame>
  );
}

interface AudioPanelProps {
  tracks: VLCPlayerTracks;
  allSources: StreamSource[];
  activeSourceUrl: string;
  audioDelayMs: number;
  volumeBoost: number;
  onSelectAudioTrack: (id: number) => void;
  onSelectAlternateSource: (src: StreamSource) => void;
  onChangeAudioDelay: (ms: number) => void;
  onChangeVolumeBoost: (vol: number) => void;
  onClose: () => void;
}

/**
 * Multi-Audio Panel: Strictly for Movies / TV Shows ONLY (NEVER rendered for Anime).
 */
export function AudioPanel({
  tracks,
  allSources,
  activeSourceUrl,
  audioDelayMs,
  volumeBoost,
  onSelectAudioTrack,
  onSelectAlternateSource,
  onChangeAudioDelay,
  onChangeVolumeBoost,
  onClose,
}: AudioPanelProps) {
  return (
    <PanelFrame title="Audio Tracks & Boost" onClose={onClose}>
      {/* Volume Boost 0..200% */}
      <View style={styles.controlBlock}>
        <View style={styles.controlHeader}>
          <T size={12} color={C.textSecondary}>Volume Boost</T>
          <T size={12} w="bold" color={C.text}>
            {Math.round(volumeBoost)}%
          </T>
        </View>
        <View style={styles.btnRow}>
          {[50, 100, 150, 200].map((v) => (
            <Pressable
              key={v}
              onPress={() => onChangeVolumeBoost(v)}
              style={[styles.miniBtn, Math.round(volumeBoost) === v && styles.activeChip]}
            >
              <T size={11} w="bold">{v}%</T>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Audio Sync */}
      <View style={styles.controlBlock}>
        <View style={styles.controlHeader}>
          <T size={12} color={C.textSecondary}>Audio Delay</T>
          <T size={12} w="bold" color={C.text}>{audioDelayMs > 0 ? `+${audioDelayMs}` : audioDelayMs} ms</T>
        </View>
        <View style={styles.btnRow}>
          <Pressable onPress={() => onChangeAudioDelay(audioDelayMs - 100)} style={styles.miniBtn}>
            <T size={11} w="bold">-100ms</T>
          </Pressable>
          <Pressable onPress={() => onChangeAudioDelay(0)} style={styles.miniBtn}>
            <T size={11} w="bold">Reset</T>
          </Pressable>
          <Pressable onPress={() => onChangeAudioDelay(audioDelayMs + 100)} style={styles.miniBtn}>
            <T size={11} w="bold">+100ms</T>
          </Pressable>
        </View>
      </View>

      {/* Embedded Multi-Audio Tracks in current stream */}
      <T size={11} color={C.textMuted} style={styles.groupLabel}>
        STREAM AUDIO TRACKS
      </T>
      {tracks.audio.length === 0 ? (
        <T size={12} color={C.textMuted} style={{ paddingVertical: 6 }}>
          Default stream audio active
        </T>
      ) : (
        tracks.audio.map((t) => {
          const active = tracks.audioIndex === t.id;
          return (
            <Pressable
              key={`aud-${t.id}`}
              onPress={() => onSelectAudioTrack(t.id)}
              style={[styles.rowItem, active && styles.activeRowItem]}
            >
              <T size={13} w="semi" color={active ? C.accent : C.text} numberOfLines={1} style={{ flex: 1 }}>
                {t.name || `Audio Track ${t.id}`}
              </T>
              {active && <NeuIcon name="checkmark" size={16} color={C.accent} accentGlow />}
            </Pressable>
          );
        })
      )}
    </PanelFrame>
  );
}

interface ScalePanelProps {
  scaleMode: ScaleMode;
  aspectRatio: string | null;
  pinchZoom: number;
  onChangeScale: (mode: ScaleMode) => void;
  onChangeAspect: (ar: string | null) => void;
  onResetZoom: () => void;
  onClose: () => void;
}

export function ScalePanel({
  scaleMode,
  aspectRatio,
  pinchZoom,
  onChangeScale,
  onChangeAspect,
  onResetZoom,
  onClose,
}: ScalePanelProps) {
  const scales: Array<{ id: ScaleMode; label: string; desc: string }> = [
    { id: 'contain', label: 'Fit to Screen', desc: 'Preserve aspect ratio' },
    { id: 'stretch', label: 'Stretch', desc: 'Fill full width & height' },
    { id: 'cover', label: 'Zoom (Crop)', desc: 'Edge-to-edge cinema crop' },
    { id: 'center', label: '100% Original', desc: 'Unscaled source pixels' },
  ];

  const aspects: Array<{ val: string | null; label: string }> = [
    { val: null, label: 'Auto' },
    { val: '16:9', label: '16:9' },
    { val: '4:3', label: '4:3' },
    { val: '21:9', label: '21:9' },
  ];

  return (
    <PanelFrame title="Display & Scale" onClose={onClose}>
      <T size={11} color={C.textMuted} style={styles.groupLabel}>
        SCALING MODE
      </T>
      {scales.map((sc) => {
        const active = scaleMode === sc.id;
        return (
          <Pressable
            key={sc.id}
            onPress={() => onChangeScale(sc.id)}
            style={[styles.rowItem, active && styles.activeRowItem]}
          >
            <View style={{ flex: 1 }}>
              <T size={13} w="bold" color={C.text}>
                {sc.label}
              </T>
              <T size={11} color={C.textMuted}>{sc.desc}</T>
            </View>
            {active && <NeuIcon name="checkmark" size={16} color={C.accent} accentGlow />}
          </Pressable>
        );
      })}

      <T size={11} color={C.textMuted} style={styles.groupLabel}>
        ASPECT RATIO
      </T>
      <View style={styles.btnRow}>
        {aspects.map((a) => {
          const active = aspectRatio === a.val;
          return (
            <Pressable
              key={a.label}
              onPress={() => onChangeAspect(a.val)}
              style={[styles.miniBtn, active && styles.activeChip]}
            >
              <T size={11} w="bold">{a.label}</T>
            </Pressable>
          );
        })}
      </View>

      {pinchZoom !== 1 && (
        <Pressable onPress={onResetZoom} style={[styles.rowItem, { marginTop: 12 }]}>
          <T size={13} w="bold" color={C.text}>
            Reset Pinch Zoom ({Math.round(pinchZoom * 100)}%)
          </T>
          <NeuIcon name="contract-outline" size={16} color={C.accentGreen} />
        </Pressable>
      )}
    </PanelFrame>
  );
}

interface SpeedPanelProps {
  rate: number;
  onChangeRate: (r: number) => void;
  onClose: () => void;
}

export function SpeedPanel({ rate, onChangeRate, onClose }: SpeedPanelProps) {
  const presets = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5];
  return (
    <PanelFrame title="Playback Speed" onClose={onClose}>
      <View style={styles.speedGrid}>
        {presets.map((p) => {
          const active = Math.abs(rate - p) < 0.01;
          return (
            <Pressable
              key={p}
              onPress={() => {
                onChangeRate(p);
                onClose();
              }}
              style={[styles.speedChip, active && styles.activeChip]}
            >
              <T size={13} w="bold" color={active ? C.text : C.textSecondary}>
                {p}x
              </T>
            </Pressable>
          );
        })}
      </View>
    </PanelFrame>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingRight: 20,
    zIndex: 180,
  },
  panelCard: {
    width: 310,
    maxHeight: '84%',
    padding: 16,
    backgroundColor: 'rgba(6, 7, 11, 0.94)',
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  closeBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  panelScroll: {
    maxHeight: 280,
  },
  groupLabel: {
    letterSpacing: 0.8,
    marginTop: 12,
    marginBottom: 6,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: R.s,
    backgroundColor: 'rgba(14, 16, 22, 0.85)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.16)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.78)',
    marginBottom: 4,
  },
  activeRowItem: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderTopColor: 'rgba(255, 255, 255, 0.46)',
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: R.pill,
    backgroundColor: 'rgba(18, 20, 28, 0.88)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.24)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.82)',
  },
  activeChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderTopColor: 'rgba(255, 255, 255, 0.48)',
  },
  controlBlock: {
    marginBottom: 10,
    padding: 10,
    borderRadius: R.s,
    backgroundColor: 'rgba(14, 16, 22, 0.84)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.14)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.75)',
  },
  controlHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 6,
  },
  miniBtn: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    borderRadius: R.s,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.2)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.72)',
  },
  speedGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  speedChip: {
    width: '22%',
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: R.s,
    backgroundColor: 'rgba(18, 20, 28, 0.88)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.2)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.82)',
  },
});
