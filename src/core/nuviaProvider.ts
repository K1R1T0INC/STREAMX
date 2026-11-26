import { StreamResponse, StreamSource, SubtitleTrack } from '../types/stream';
import { MediaItem } from '../types/media';

export interface NuviaProviderConfig {
  name: string;
  url: string;
  type: 'nuvia';
}

export class NuviaProvider {
  private static instance: NuviaProvider;
  private providerUrls: string[] = [];

  public static getInstance(): NuviaProvider {
    if (!NuviaProvider.instance) {
      NuviaProvider.instance = new NuviaProvider();
    }
    return NuviaProvider.instance;
  }

  public setProviderUrls(urls: string[]) {
    this.providerUrls = urls.filter((u) => typeof u === 'string' && u.trim().length > 0);
  }

  public addProviderUrl(url: string) {
    if (!this.providerUrls.includes(url)) {
      this.providerUrls.push(url);
    }
  }

  public getProviderUrls(): string[] {
    return this.providerUrls;
  }

  public async resolveStream(
    item: MediaItem,
    season: number = 1,
    episode: number = 1
  ): Promise<StreamResponse | null> {
    if (this.providerUrls.length === 0) return null;

    const sources: StreamSource[] = [];
    const subtitles: SubtitleTrack[] = [];

    for (const url of this.providerUrls) {
      try {
        const queryUrl = `${url}?title=${encodeURIComponent(item.title)}&year=${item.releaseYear}&season=${season}&episode=${episode}`;
        const res = await fetch(queryUrl);
        if (res.ok) {
          const json = await res.json();
          if (json?.sources && Array.isArray(json.sources)) {
            for (const s of json.sources) {
              sources.push({
                url: s.url,
                quality: s.quality || 'Auto',
                isM3U8: s.url?.includes('.m3u8'),
                format: s.url?.includes('.m3u8') ? 'hls' : 'mp4',
                audioKind: 'original',
                audioLang: 'en',
                serverName: `Nuvia • ${s.server || 'Direct'}`,
                headers: s.headers,
              });
            }
          }
        }
      } catch {}
    }

    if (sources.length > 0) {
      return {
        success: true,
        provider: 'Nuvia JSON Provider',
        mediaType: item.type,
        title: item.title,
        season: item.type === 'tv' ? season : undefined,
        episode: item.type === 'tv' ? episode : undefined,
        sources,
        subtitles,
      };
    }
    return null;
  }
}
