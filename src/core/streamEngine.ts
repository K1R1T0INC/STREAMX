import { StreamResponse, SubtitleTrack } from '../types/stream';
import { MediaItem } from '../types/media';
import { CloudStreamProvider } from './cloudstreamProvider';
import { ZokoScraper } from './zokoScraper';
import { OnyxScraper } from './onyxScraper';
import { NativeProviderError } from '../services/nativeResolver';

export interface MovieStreamBundle extends StreamResponse {
  providerErrors?: NativeProviderError[];
}

export class StreamEngine {
  private static instance: StreamEngine;
  private zoko = ZokoScraper.getInstance();
  private onyx = OnyxScraper.getInstance();
  private cloudStream = CloudStreamProvider.getInstance();

  public static getInstance(): StreamEngine {
    if (!StreamEngine.instance) {
      StreamEngine.instance = new StreamEngine();
    }
    return StreamEngine.instance;
  }

  /**
   * Resolve Anime Stream:
   * Primary: ZokoAnime (zokoanime.video) for Sub and English Dub.
   * Fallback: Onyx (only used automatically if Zoko is unavailable or unplayable).
   */
  public async getAnimeStream(
    animeId: number,
    episode: number = 1,
    audioPreference: 'sub' | 'dub' = 'sub',
    malId?: number
  ): Promise<StreamResponse> {
    const zokoRes = await this.zoko.getStream(animeId, episode, audioPreference, malId);
    if (zokoRes.success && zokoRes.sources.length > 0) {
      return zokoRes;
    }

    // Automatic fallback to Onyx only when Zoko failed or returned no playable URL
    const onyxRes = await this.onyx.getStream(animeId, episode, audioPreference);
    if (onyxRes.success && onyxRes.sources.length > 0) {
      return onyxRes;
    }

    return {
      success: false,
      provider: 'Zoko / Onyx',
      mediaType: 'anime',
      episode,
      sources: [],
      subtitles: [],
      error: onyxRes.error || zokoRes.error || 'No playable anime stream found.',
    };
  }

  /**
   * Direct Onyx emergency runtime fallback if Zoko stream fails mid-playback inside VLC.
   */
  public async getOnyxFallbackStream(
    animeId: number,
    episode: number = 1,
    audioPreference: 'sub' | 'dub' = 'sub'
  ): Promise<StreamResponse> {
    return this.onyx.getStream(animeId, episode, audioPreference);
  }

  /**
   * Resolve Movie / Show Streams via Kotlin multi-provider engine across all developer repos.
   */
  public async getMovieStream(
    item: MediaItem,
    season: number = 1,
    episode: number = 1
  ): Promise<MovieStreamBundle> {
    const nativeRes = await this.cloudStream.resolveStream(item, season, episode);
    const subtitles: SubtitleTrack[] = [...(nativeRes.subtitles || [])];
    return {
      ...nativeRes,
      subtitles,
    };
  }
}
