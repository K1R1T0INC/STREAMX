import { NativeModules, Platform } from 'react-native';
import { StreamSource, SubtitleTrack } from '../types/stream';

const { StreamResolverModule } = NativeModules;

export interface NativeProviderError {
  provider: string;
  message: string;
}

export interface NativeStreamResult {
  success: boolean;
  provider: string;
  pluginCount?: number;
  sources: StreamSource[];
  subtitles: SubtitleTrack[];
  providerErrors?: NativeProviderError[];
}

export interface NativeResolveQuery {
  repoUrl: string;
  repoUrls?: string[];
  title: string;
  originalTitle?: string;
  year?: string;
  tmdbId?: string;
  imdbId?: string;
  mediaType: 'movie' | 'tv';
  season?: number;
  episode?: number;
  stremioUrls?: string[];
  nuviaUrls?: string[];
}

export class NativeStreamResolver {
  public static async resolveAllMovieStreams(
    query: NativeResolveQuery
  ): Promise<NativeStreamResult | null> {
    if (Platform.OS !== 'android' || !StreamResolverModule?.resolveAllMovieStreams) {
      return null;
    }
    try {
      return await StreamResolverModule.resolveAllMovieStreams(JSON.stringify(query));
    } catch {
      return null;
    }
  }

  public static async resolveMovieStream(
    tmdbId: string | number,
    isTv: boolean,
    season: number = 1,
    episode: number = 1
  ): Promise<NativeStreamResult | null> {
    if (Platform.OS !== 'android' || !StreamResolverModule) {
      return null;
    }
    try {
      return await StreamResolverModule.resolveMovieStream(
        String(tmdbId),
        isTv,
        season,
        episode
      );
    } catch {
      return null;
    }
  }

  public static async fetchRawJson(url: string): Promise<string | null> {
    if (Platform.OS !== 'android' || !StreamResolverModule) {
      return null;
    }
    try {
      return await StreamResolverModule.fetchRawJson(url);
    } catch {
      return null;
    }
  }

  public static async setWindowBrightness(brightness: number): Promise<void> {
    if (Platform.OS !== 'android' || !StreamResolverModule?.setWindowBrightness) return;
    await StreamResolverModule.setWindowBrightness(brightness).catch(() => {});
  }

  public static async getWindowBrightness(): Promise<number> {
    if (Platform.OS !== 'android' || !StreamResolverModule?.getWindowBrightness) return 0.5;
    return StreamResolverModule.getWindowBrightness().catch(() => 0.5);
  }

  public static async getSystemVolume(): Promise<number> {
    if (Platform.OS !== 'android' || !StreamResolverModule?.getSystemVolume) return 0.8;
    return StreamResolverModule.getSystemVolume().catch(() => 0.8);
  }

  public static async setSystemVolume(fraction: number): Promise<number> {
    if (Platform.OS !== 'android' || !StreamResolverModule?.setSystemVolume) return fraction;
    return StreamResolverModule.setSystemVolume(fraction).catch(() => fraction);
  }

  public static async downloadSubtitleToCache(url: string, referer?: string): Promise<string> {
    if (Platform.OS !== 'android' || !StreamResolverModule?.downloadSubtitleToCache) return url;
    return StreamResolverModule.downloadSubtitleToCache(url, referer || null).catch(() => url);
  }
}
