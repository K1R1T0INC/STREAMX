import { StreamResponse, StreamSource, SubtitleTrack } from '../types/stream';
import { MediaItem } from '../types/media';
import { NativeProviderError, NativeStreamResolver } from '../services/nativeResolver';
import { MovieMetadataService } from './movieMetadata';

export interface CloudStreamPlugin {
  name: string;
  internalName?: string;
  url: string;
  version?: number;
  language?: string;
  tvTypes?: string[];
  status?: number;
}

export interface CloudStreamRepo {
  name: string;
  iconUrl?: string;
  description?: string;
  manifestVersion?: number;
  pluginLists?: string[];
}

// Developer-configured CloudStream repository URLs (not exposed or editable in UI)
export const DEVELOPER_CLOUDSTREAM_REPOS: string[] = [
  'https://raw.githubusercontent.com/NivinCNC/CNCVerse-Cloud-Stream-Extension/refs/heads/builds/CNC.json',
  'https://raw.githubusercontent.com/KSHITIJ8473/raghav/builds/repo.json',
  'https://raw.githubusercontent.com/dipender98/Indflix/builds/repo.json',
  'https://raw.githubusercontent.com/kotlinsyd/plaviohd/builds/repo.json',
  'https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/refs/heads/builds/repo.json',
];

export class CloudStreamProvider {
  private static instance: CloudStreamProvider;
  private plugins: CloudStreamPlugin[] = [];
  private isLoaded = false;

  public static getInstance(): CloudStreamProvider {
    if (!CloudStreamProvider.instance) {
      CloudStreamProvider.instance = new CloudStreamProvider();
    }
    return CloudStreamProvider.instance;
  }

  public async loadRepository(): Promise<CloudStreamPlugin[]> {
    if (this.isLoaded && this.plugins.length > 0) return this.plugins;
    try {
      const allPlugins: CloudStreamPlugin[] = [];
      await Promise.all(
        DEVELOPER_CLOUDSTREAM_REPOS.map(async (repoUrl) => {
          try {
            const res = await fetch(repoUrl);
            if (!res.ok) return;
            const repo: CloudStreamRepo = await res.json();
            const listUrls = repo.pluginLists || [];
            for (const pUrl of listUrls) {
              try {
                const pRes = await fetch(pUrl);
                if (pRes.ok) {
                  const list: CloudStreamPlugin[] = await pRes.json();
                  allPlugins.push(...list);
                }
              } catch {}
            }
          } catch {}
        })
      );

      this.plugins = allPlugins.filter((p) => {
        const types = p.tvTypes || [];
        return types.includes('Movie') || types.includes('Movies') || types.includes('TvSeries');
      });
      this.isLoaded = true;
      return this.plugins;
    } catch {
      this.isLoaded = true;
      return this.plugins;
    }
  }

  /**
   * Resolves Movie / Show streams natively in Kotlin across all developer-configured CloudStream repos
   * (PlavioHD, CNCVerse CastleTV, MovieBox, NetMirror, 111477 Index, StreamFlix & OpenSubtitles).
   */
  public async resolveStream(
    item: MediaItem,
    season: number = 1,
    episode: number = 1
  ): Promise<StreamResponse & { providerErrors?: NativeProviderError[] }> {
    const isTv = item.type === 'tv';
    let imdbId = item.imdbId;

    // Fetch external IMDB ID if opened directly from Hero carousel or Trending grid
    if (!imdbId && item.tmdbId) {
      try {
        const det = await MovieMetadataService.getInstance().getDetails(
          Number(item.tmdbId),
          isTv ? 'tv' : 'movie'
        );
        if (det?.imdbId) imdbId = det.imdbId;
      } catch {}
    }

    const nativeResult = await NativeStreamResolver.resolveAllMovieStreams({
      repoUrl: DEVELOPER_CLOUDSTREAM_REPOS[0],
      repoUrls: DEVELOPER_CLOUDSTREAM_REPOS,
      title: item.title,
      originalTitle: item.originalTitle,
      year: item.releaseYear,
      tmdbId: String(item.tmdbId || item.id || ''),
      imdbId: imdbId || '',
      mediaType: isTv ? 'tv' : 'movie',
      season,
      episode,
    });

    const sources: StreamSource[] = (nativeResult?.sources || []).filter(
      (s) => typeof s.url === 'string' && s.url.startsWith('http')
    );
    const subtitles: SubtitleTrack[] = nativeResult?.subtitles || [];

    return {
      success: sources.length > 0,
      provider: nativeResult?.provider || 'StreamX Multi-Provider Engine',
      mediaType: isTv ? 'tv' : 'movie',
      title: item.title,
      season: isTv ? season : undefined,
      episode: isTv ? episode : undefined,
      sources,
      subtitles,
      error:
        sources.length === 0
          ? nativeResult?.providerErrors?.[0]?.message ||
            'No playable streams found for this title.'
          : undefined,
      providerErrors: nativeResult?.providerErrors,
    };
  }
}
