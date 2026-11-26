import { SkipInterval, StreamResponse, StreamSource, SubtitleTrack } from '../types/stream';

const ONYX_BASE_URL = 'https://core.justanime.to';
const ONYX_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

/**
 * Onyx Fallback Scraper (ported from Isekai tatakai_core / anihub_client).
 * Activated ONLY automatically when ZokoAnime fails or produces an unplayable stream.
 */
export class OnyxScraper {
  private static instance: OnyxScraper;

  public static getInstance(): OnyxScraper {
    if (!OnyxScraper.instance) {
      OnyxScraper.instance = new OnyxScraper();
    }
    return OnyxScraper.instance;
  }

  public async getStream(
    animeId: number,
    episode: number = 1,
    audioPreference: 'sub' | 'dub' = 'sub'
  ): Promise<StreamResponse> {
    const tryServers = ['onyx', 'revo'];
    const trackKey = audioPreference === 'dub' ? 'dub' : 'sub';
    let lastError = 'Onyx fallback could not resolve a playable stream.';

    for (const server of tryServers) {
      try {
        const endpoint = `${ONYX_BASE_URL}/api/watch/${animeId}/episode/${episode}/${server}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(endpoint, {
          headers: {
            Accept: 'application/json, text/plain, */*',
            Origin: 'https://justanime.to',
            Referer: 'https://justanime.to/',
            'User-Agent': ONYX_UA,
          },
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));

        if (!res.ok) {
          lastError = `Onyx (${server}) HTTP ${res.status}`;
          continue;
        }

        const parsed = await res.json();
        if (!parsed || typeof parsed !== 'object' || parsed.error) {
          lastError = parsed?.error ? String(parsed.error) : `Onyx (${server}) invalid payload`;
          continue;
        }

        // Strict sub/dub segregation (never serve dub on sub or vice-versa)
        const streamObj = parsed[trackKey];
        if (!streamObj || !Array.isArray(streamObj.sources) || streamObj.sources.length === 0) {
          lastError =
            trackKey === 'dub'
              ? `English Dub not available on ${server}.`
              : `Sub stream not available on ${server}.`;
          continue;
        }

        const referer =
          streamObj?.headers?.Referer || streamObj?.headers?.referer || 'https://justanime.to/';
        const playbackHeaders: Record<string, string> = {
          Referer: referer,
          Origin: referer.replace(/\/+$/, ''),
          'User-Agent': ONYX_UA,
        };

        const sources: StreamSource[] = [];
        for (const s of streamObj.sources) {
          const url = typeof s?.url === 'string' ? s.url.trim() : '';
          if (!url || !url.startsWith('http')) continue;
          const lower = url.toLowerCase();
          if (
            lower.includes('/embed/') ||
            lower.includes('megaplay.buzz/stream/s-2/') ||
            lower.includes('otakuhg.site/e/') ||
            lower.includes('playmogo.com/e/')
          ) {
            continue;
          }

          // Quick playlist reachability check so broken mirrors skip cleanly
          const isM3U8 = url.includes('.m3u8');
          if (isM3U8) {
            try {
              const pCtrl = new AbortController();
              const pTimer = setTimeout(() => pCtrl.abort(), 4500);
              const pr = await fetch(url, {
                headers: playbackHeaders,
                signal: pCtrl.signal,
              }).finally(() => clearTimeout(pTimer));
              if (!pr.ok) continue;
              const txt = await pr.text();
              if (!txt.includes('#EXTM3U')) continue;
            } catch {
              continue;
            }
          }

          sources.push({
            url,
            quality: s?.quality ? String(s.quality) : 'auto',
            isM3U8,
            format: isM3U8 ? 'hls' : 'mp4',
            headers: playbackHeaders,
            referer,
            audioKind: trackKey,
            audioLang: trackKey === 'dub' ? 'English' : 'Japanese',
            serverName: `Onyx (${trackKey.toUpperCase()})`,
            provider: 'Onyx',
          });
        }

        if (sources.length === 0) {
          lastError = `No verified playable URLs returned by ${server}.`;
          continue;
        }

        // Subtitles (fall back to counterpart only for subtitle files, never audio)
        const rawSubList: any[] = [];
        if (Array.isArray(streamObj.subtitles)) rawSubList.push(...streamObj.subtitles);
        else if (Array.isArray(streamObj.tracks)) rawSubList.push(...streamObj.tracks);
        if (rawSubList.length === 0) {
          const counterpart = parsed[trackKey === 'dub' ? 'sub' : 'dub'];
          if (Array.isArray(counterpart?.subtitles)) rawSubList.push(...counterpart.subtitles);
          else if (Array.isArray(counterpart?.tracks)) rawSubList.push(...counterpart.tracks);
        }

        const subtitles: SubtitleTrack[] = [];
        const seenSub = new Set<string>();
        for (let i = 0; i < rawSubList.length; i++) {
          const st = rawSubList[i];
          const subUrl = String(st?.file || st?.url || '').trim();
          if (
            !subUrl.startsWith('http') ||
            subUrl.includes('thumbnail') ||
            subUrl.includes('sprite') ||
            seenSub.has(subUrl)
          ) {
            continue;
          }
          seenSub.add(subUrl);
          const label = String(st?.label || st?.name || 'English');
          const lang = String(st?.lang || (label.toLowerCase().includes('en') ? 'en' : label));
          subtitles.push({
            url: subUrl,
            lang,
            label,
            isDefault: Boolean(st?.default) || label.toLowerCase().includes('en'),
            referer,
          });
        }

        let skip: SkipInterval | undefined;
        if (streamObj.intro || streamObj.outro) {
          skip = {
            introStart: typeof streamObj.intro?.start === 'number' ? streamObj.intro.start : undefined,
            introEnd: typeof streamObj.intro?.end === 'number' ? streamObj.intro.end : undefined,
            outroStart: typeof streamObj.outro?.start === 'number' ? streamObj.outro.start : undefined,
            outroEnd: typeof streamObj.outro?.end === 'number' ? streamObj.outro.end : undefined,
          };
        }

        return {
          success: true,
          provider: 'Onyx',
          mediaType: 'anime',
          episode,
          sources,
          subtitles,
          headers: playbackHeaders,
          skip,
        };
      } catch (e: any) {
        lastError = e?.message || `Onyx (${server}) network failure`;
      }
    }

    return {
      success: false,
      provider: 'Onyx',
      mediaType: 'anime',
      episode,
      sources: [],
      subtitles: [],
      error: lastError,
    };
  }
}
