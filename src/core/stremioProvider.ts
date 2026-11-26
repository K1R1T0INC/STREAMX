import { StreamResponse, StreamSource, SubtitleTrack } from '../types/stream';
import { MediaItem } from '../types/media';

export interface StremioManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  resources: Array<string | { name: string; types: string[]; idPrefixes?: string[] }>;
  types: string[];
  idPrefixes?: string[];
}

export class StremioProvider {
  private static instance: StremioProvider;
  private manifestUrls: string[] = [
    'https://v3-cinemeta.strem.io/manifest.json',
  ];

  public static getInstance(): StremioProvider {
    if (!StremioProvider.instance) {
      StremioProvider.instance = new StremioProvider();
    }
    return StremioProvider.instance;
  }

  public setManifestUrls(urls: string[]) {
    this.manifestUrls = urls.filter((u) => typeof u === 'string' && u.trim().length > 0);
  }

  public addManifestUrl(url: string) {
    if (!this.manifestUrls.includes(url)) {
      this.manifestUrls.push(url);
    }
  }

  public getManifestUrls(): string[] {
    return this.manifestUrls;
  }

  public async resolveStream(
    item: MediaItem,
    season: number = 1,
    episode: number = 1
  ): Promise<StreamResponse | null> {
    const isTv = item.type === 'tv';
    const type = isTv ? 'series' : 'movie';
    const id = item.imdbId || (isTv ? `tt${item.id}:${season}:${episode}` : `tt${item.id}`);

    const sources: StreamSource[] = [];
    const subtitles: SubtitleTrack[] = [];

    for (const manifestUrl of this.manifestUrls) {
      try {
        const baseUrl = manifestUrl.replace('/manifest.json', '');
        const streamEndpoint = `${baseUrl}/stream/${type}/${id}.json`;

        const res = await fetch(streamEndpoint);
        if (res.ok) {
          const data = await res.json();
          if (data?.streams && Array.isArray(data.streams)) {
            for (const s of data.streams) {
              if (s.url) {
                sources.push({
                  url: s.url,
                  quality: s.title?.includes('1080p') ? '1080p' : (s.title?.includes('720p') ? '720p' : 'Auto'),
                  isM3U8: s.url.includes('.m3u8'),
                  format: s.url.includes('.m3u8') ? 'hls' : 'mp4',
                  audioKind: 'original',
                  audioLang: 'en',
                  serverName: `Stremio • ${s.name || 'Addon'}`,
                  headers: s.behaviorHints?.proxyHeaders?.request,
                });
              }
            }
          }
        }
      } catch {}
    }

    if (sources.length > 0) {
      return {
        success: true,
        provider: 'Stremio Raw JSON Provider',
        mediaType: item.type,
        title: item.title,
        season: isTv ? season : undefined,
        episode: isTv ? episode : undefined,
        sources,
        subtitles,
      };
    }

    return null;
  }
}
