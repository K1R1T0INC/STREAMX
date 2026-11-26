import { SkipInterval, StreamResponse, StreamSource, SubtitleTrack } from '../types/stream';

const ZOKO_BASE_URL = 'https://zokoanime.video';
const ZOKO_XOR_KEY = 'otaku-embed-v1';
const ZOKO_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/=]/g, '');
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const byteLen = Math.floor((clean.length * 3) / 4) - padding;
  const bytes = new Uint8Array(byteLen);
  let p = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const c1 = BASE64_CHARS.indexOf(clean[i]);
    const c2 = BASE64_CHARS.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3]);

    const triplet = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (p < byteLen) bytes[p++] = (triplet >> 16) & 0xff;
    if (p < byteLen) bytes[p++] = (triplet >> 8) & 0xff;
    if (p < byteLen) bytes[p++] = triplet & 0xff;
  }
  return bytes;
}

function decodeUtf8(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const c = bytes[i++];
    if (c < 128) {
      out += String.fromCharCode(c);
    } else if (c > 191 && c < 224) {
      const c2 = bytes[i++];
      out += String.fromCharCode(((c & 31) << 6) | (c2 & 63));
    } else if (c > 223 && c < 240) {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      out += String.fromCharCode(((c & 15) << 12) | ((c2 & 63) << 6) | (c3 & 63));
    } else {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      const c4 = bytes[i++];
      const cp =
        (((c & 7) << 18) | ((c2 & 63) << 12) | ((c3 & 63) << 6) | (c4 & 63)) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function resolveRelativeUrl(rel: string, base: string): string {
  if (/^https?:\/\//i.test(rel)) return rel;
  if (rel.startsWith('//')) return 'https:' + rel;
  try {
    return new URL(rel, base).toString();
  } catch {
    return base.replace(/\/[^/]*$/, '/') + rel.replace(/^\/+/, '');
  }
}

/**
 * ZokoAnime Scraper (primary anime provider for Sub & English Dub).
 * Validates master & variant playlists before returning so dead episodes trigger Onyx fallback.
 */
export class ZokoScraper {
  private static instance: ZokoScraper;

  public static getInstance(): ZokoScraper {
    if (!ZokoScraper.instance) {
      ZokoScraper.instance = new ZokoScraper();
    }
    return ZokoScraper.instance;
  }

  private async resolveMalId(anilistId: number): Promise<number | null> {
    try {
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          query: 'query ($id: Int) { Media(id: $id, type: ANIME) { idMal } }',
          variables: { id: anilistId },
        }),
      });
      if (!res.ok) return null;
      const json = await res.json();
      const malId = json?.data?.Media?.idMal;
      return typeof malId === 'number' && malId > 0 ? malId : null;
    } catch {
      return null;
    }
  }

  private async verifyPlayableStream(
    src: string,
    headers: Record<string, string>
  ): Promise<boolean> {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(src, {
        headers: src.toLowerCase().includes('.m3u8') ? headers : { ...headers, Range: 'bytes=0-128' },
        signal: ctrl.signal,
      }).finally(() => clearTimeout(timer));

      if (!r.ok && r.status !== 206) return false;
      if (!src.toLowerCase().includes('.m3u8')) return true;

      const txt = await r.text();
      if (!txt.includes('#EXTM3U')) return false;

      // Also verify first child playlist or segment is accessible
      const firstRef = txt
        .split('\n')
        .map((l) => l.trim())
        .find((l) => l.length > 0 && !l.startsWith('#'));
      if (!firstRef) return false;

      const childUrl = resolveRelativeUrl(firstRef, src);
      const ctrl2 = new AbortController();
      const timer2 = setTimeout(() => ctrl2.abort(), 4500);
      const r2 = await fetch(childUrl, {
        headers: childUrl.includes('.m3u8') ? headers : { ...headers, Range: 'bytes=0-64' },
        signal: ctrl2.signal,
      }).finally(() => clearTimeout(timer2));
      return r2.ok || r2.status === 206;
    } catch {
      return false;
    }
  }

  public async getStream(
    animeId: number,
    episode: number = 1,
    audioPreference: 'sub' | 'dub' = 'sub',
    malId?: number
  ): Promise<StreamResponse> {
    try {
      const targetMalId = malId && malId > 0 ? malId : await this.resolveMalId(animeId);
      if (!targetMalId) {
        throw new Error('Could not resolve MAL ID for ZokoAnime playback.');
      }

      const track = audioPreference === 'dub' ? 'dub' : 'sub';
      const streamPageUrl = `${ZOKO_BASE_URL}/stream/mal/${targetMalId}/${episode}/${track}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 11000);
      const response = await fetch(streamPageUrl, {
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          Referer: `${ZOKO_BASE_URL}/`,
          'User-Agent': ZOKO_UA,
        },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (!response.ok) {
        throw new Error(`ZokoAnime returned status ${response.status}`);
      }

      const html = await response.text();
      const match = /window\.__P\s*=\s*"([^"]+)"/.exec(html);
      if (!match || !match[1]) {
        throw new Error(
          audioPreference === 'dub'
            ? 'English Dub stream is not available for this episode on Zoko.'
            : 'No Zoko stream payload found for this episode.'
        );
      }

      const encrypted = decodeBase64ToBytes(match[1]);
      const keyLen = ZOKO_XOR_KEY.length;
      const decodedBytes = new Uint8Array(encrypted.length);
      for (let i = 0; i < encrypted.length; i++) {
        decodedBytes[i] = encrypted[i] ^ ZOKO_XOR_KEY.charCodeAt(i % keyLen);
      }

      const decodedJson = decodeUtf8(decodedBytes);
      const payload = JSON.parse(decodedJson);

      const src = typeof payload?.src === 'string' ? payload.src.trim() : '';
      if (!src) {
        throw new Error('Zoko payload contained no playable video URL.');
      }

      const playbackHeaders: Record<string, string> = {
        Referer: `${ZOKO_BASE_URL}/`,
        Origin: ZOKO_BASE_URL,
        'User-Agent': ZOKO_UA,
      };

      const reachable = await this.verifyPlayableStream(src, playbackHeaders);
      if (!reachable) {
        throw new Error('Zoko stream endpoint rejected playlist/segment verification.');
      }

      const subtitles: SubtitleTrack[] = Array.isArray(payload?.subtitles)
        ? payload.subtitles
            .filter((s: any) => s && typeof s.src === 'string' && s.src.trim().length > 0)
            .map((s: any, idx: number) => {
              const lang = String(s.lang || s.label || 'en');
              return {
                url: String(s.src).trim(),
                lang,
                label: String(s.label || s.lang || `Subtitle ${idx + 1}`),
                isDefault: Boolean(s.default),
                referer: `${ZOKO_BASE_URL}/`,
              };
            })
        : [];

      let skip: SkipInterval | undefined;
      if (payload?.skip && typeof payload.skip === 'object') {
        const intro = payload.skip.intro;
        const outro = payload.skip.outro;
        skip = {
          introStart: typeof intro?.start === 'number' ? intro.start : undefined,
          introEnd: typeof intro?.end === 'number' ? intro.end : undefined,
          outroStart: typeof outro?.start === 'number' ? outro.start : undefined,
          outroEnd: typeof outro?.end === 'number' ? outro.end : undefined,
        };
      }

      const isM3U8 = src.toLowerCase().includes('.m3u8') || !src.toLowerCase().includes('.mp4');
      const source: StreamSource = {
        url: src,
        quality: 'auto',
        isM3U8,
        format: isM3U8 ? 'hls' : 'mp4',
        headers: playbackHeaders,
        referer: `${ZOKO_BASE_URL}/`,
        audioKind: track,
        audioLang: track === 'dub' ? 'English' : 'Japanese',
        serverName: `Zoko (${track.toUpperCase()})`,
        provider: 'ZokoAnime',
      };

      return {
        success: true,
        provider: 'ZokoAnime',
        mediaType: 'anime',
        episode,
        sources: [source],
        subtitles,
        headers: playbackHeaders,
        skip,
      };
    } catch (error: any) {
      return {
        success: false,
        provider: 'ZokoAnime',
        mediaType: 'anime',
        episode,
        sources: [],
        subtitles: [],
        error: error?.message || 'Failed to resolve ZokoAnime stream.',
      };
    }
  }
}
