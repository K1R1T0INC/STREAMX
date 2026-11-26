export type AudioKind = 'sub' | 'dub' | 'original';

export interface AudioTrackInfo {
  groupId: string;
  name: string;
  lang: string;
  isDefault?: boolean;
}

export interface SubtitleTrack {
  url: string;
  lang: string;
  label: string;
  isDefault?: boolean;
  referer?: string;
}

export interface StreamSource {
  url: string;
  quality: string; // '360p' | '720p' | '1080p' | 'auto'
  isM3U8: boolean;
  format?: 'hls' | 'mp4' | 'dash';
  headers?: Record<string, string>;
  referer?: string;
  audioKind: AudioKind;
  audioLang: string;
  serverName: string;
  provider?: string;
  audioTracks?: AudioTrackInfo[];
}

export interface SkipInterval {
  introStart?: number;
  introEnd?: number;
  outroStart?: number;
  outroEnd?: number;
}

export interface StreamResponse {
  success: boolean;
  provider: string;
  mediaType: 'anime' | 'movie' | 'tv';
  title?: string;
  episode?: number;
  season?: number;
  sources: StreamSource[];
  subtitles: SubtitleTrack[];
  headers?: Record<string, string>;
  skip?: SkipInterval;
  error?: string;
}
