import { MediaItem, EpisodeItem, CastMember } from '../types/media';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const JIKAN_ENDPOINT = 'https://api.jikan.moe/v4';

const MEDIA_FIELDS = `
  id
  idMal
  title {
    english
    romaji
    native
  }
  bannerImage
  coverImage {
    extraLarge
    large
    medium
  }
  description
  averageScore
  episodes
  duration
  season
  seasonYear
  startDate {
    year
  }
  status
  format
  genres
  studios(isMain: true) {
    nodes {
      name
    }
  }
  characters(role: MAIN, sort: [ROLE, RELEVANCE]) {
    edges {
      node {
        name {
          full
        }
        image {
          medium
        }
      }
      voiceActors(language: JAPANESE) {
        name {
          full
        }
        image {
          medium
        }
      }
    }
  }
`;

export class AnimeMetadataService {
  private static instance: AnimeMetadataService;
  private cache: Map<string, { data: any; timestamp: number }> = new Map();
  private readonly ttlMs = 15 * 60 * 1000; // 15 mins

  public static getInstance(): AnimeMetadataService {
    if (!AnimeMetadataService.instance) {
      AnimeMetadataService.instance = new AnimeMetadataService();
    }
    return AnimeMetadataService.instance;
  }

  private getCached<T>(key: string): T | null {
    const item = this.cache.get(key);
    if (!item) return null;
    if (Date.now() - item.timestamp > this.ttlMs) {
      this.cache.delete(key);
      return null;
    }
    return item.data as T;
  }

  private setCached<T>(key: string, data: T): T {
    this.cache.set(key, { data, timestamp: Date.now() });
    return data;
  }

  private async queryAniList(query: string, variables: Record<string, any> = {}): Promise<any> {
    try {
      const response = await fetch(ANILIST_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ query, variables }),
      });
      if (response.ok) {
        const json = await response.json();
        return json?.data;
      }
    } catch (e) {
      // Fallback
    }
    return null;
  }

  private mapAniListMedia(m: any): MediaItem {
    const title = m.title?.english || m.title?.romaji || m.title?.native || 'Untitled Anime';
    const score = m.averageScore || 85;
    const year = m.startDate?.year ? String(m.startDate.year) : (m.seasonYear ? String(m.seasonYear) : '2024');
    const duration = m.duration ? `${m.duration}m` : (m.episodes ? `${m.episodes} eps` : 'TV Series');

    // Extract cast
    const cast: CastMember[] = [];
    if (m.characters?.edges) {
      for (const edge of m.characters.edges.slice(0, 10)) {
        const charName = edge.node?.name?.full || '';
        const actorName = edge.voiceActors?.[0]?.name?.full || charName;
        const profileUrl = edge.voiceActors?.[0]?.image?.medium || edge.node?.image?.medium || '';
        if (charName) {
          cast.push({
            id: charName,
            name: actorName,
            character: charName,
            profileUrl,
          });
        }
      }
    }

    // Generate episode list
    const episodeCount = m.episodes || 12;
    const episodes: EpisodeItem[] = [];
    for (let i = 1; i <= episodeCount; i++) {
      episodes.push({
        id: `${m.id}_ep_${i}`,
        episodeNumber: i,
        seasonNumber: 1,
        title: `Episode ${i}`,
        overview: `Episode ${i} of ${title}`,
        stillUrl: m.bannerImage || m.coverImage?.large,
        duration: m.duration || 24,
        hasDub: true,
        hasSub: true,
      });
    }

    return {
      id: m.id,
      anilistId: m.id,
      malId: m.idMal || undefined,
      title,
      originalTitle: m.title?.native || m.title?.romaji,
      type: 'anime',
      overview: (m.description || '').replace(/<[^>]*>?/gm, ''),
      posterUrl: m.coverImage?.extraLarge || m.coverImage?.large || m.coverImage?.medium || '',
      backdropUrl: m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large || '',
      voteAverage: score / 10,
      matchScore: Math.min(99, Math.max(80, Math.round(score))),
      releaseDate: `${year}-01-01`,
      releaseYear: year,
      genres: m.genres || ['Action', 'Animation'],
      durationText: duration,
      ageRating: m.isAdult ? '18+' : (m.format === 'MOVIE' ? 'PG-13' : 'TV-14'),
      qualityBadge: 'HD',
      isMostLiked: score >= 85,
      totalEpisodes: m.episodes || 12,
      seasonsCount: 1,
      cast,
      episodes,
    };
  }

  public async getHeroCarousel(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('anime_hero');
    if (cached) return cached;

    const q = `
      query {
        Page(page: 1, perPage: 6) {
          media(sort: TRENDING_DESC, type: ANIME, isAdult: false) {
            ${MEDIA_FIELDS}
          }
        }
      }
    `;
    const data = await this.queryAniList(q);
    if (data?.Page?.media) {
      const items = data.Page.media
        .filter((m: any) => !!m.bannerImage)
        .map((m: any) => this.mapAniListMedia(m));
      if (items.length > 0) return this.setCached('anime_hero', items);
    }

    return this.setCached('anime_hero', this.getMockAnime());
  }

  public async getTrending(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('anime_trending');
    if (cached) return cached;

    const q = `
      query {
        Page(page: 1, perPage: 12) {
          media(sort: TRENDING_DESC, type: ANIME, isAdult: false) {
            ${MEDIA_FIELDS}
          }
        }
      }
    `;
    const data = await this.queryAniList(q);
    if (data?.Page?.media) {
      const items = data.Page.media.map((m: any) => this.mapAniListMedia(m));
      return this.setCached('anime_trending', items);
    }
    return this.setCached('anime_trending', this.getMockAnime());
  }

  public async getPopularSeason(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('anime_popular_season');
    if (cached) return cached;

    const q = `
      query {
        Page(page: 1, perPage: 12) {
          media(sort: POPULARITY_DESC, type: ANIME, isAdult: false) {
            ${MEDIA_FIELDS}
          }
        }
      }
    `;
    const data = await this.queryAniList(q);
    if (data?.Page?.media) {
      const items = data.Page.media.map((m: any) => this.mapAniListMedia(m));
      return this.setCached('anime_popular_season', items);
    }
    return this.setCached('anime_popular_season', this.getMockAnime());
  }

  public async getTopRated(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('anime_top_rated');
    if (cached) return cached;

    const q = `
      query {
        Page(page: 1, perPage: 12) {
          media(sort: SCORE_DESC, type: ANIME, isAdult: false) {
            ${MEDIA_FIELDS}
          }
        }
      }
    `;
    const data = await this.queryAniList(q);
    if (data?.Page?.media) {
      const items = data.Page.media.map((m: any) => this.mapAniListMedia(m));
      return this.setCached('anime_top_rated', items);
    }
    return this.setCached('anime_top_rated', this.getMockAnime());
  }

  public async getUpcoming(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('anime_upcoming');
    if (cached) return cached;

    const q = `
      query {
        Page(page: 1, perPage: 12) {
          media(status: NOT_YET_RELEASED, sort: POPULARITY_DESC, type: ANIME, isAdult: false) {
            ${MEDIA_FIELDS}
          }
        }
      }
    `;
    const data = await this.queryAniList(q);
    if (data?.Page?.media) {
      const items = data.Page.media.map((m: any) => this.mapAniListMedia(m));
      return this.setCached('anime_upcoming', items);
    }
    return this.setCached('anime_upcoming', this.getMockAnime());
  }

  public async search(query: string): Promise<MediaItem[]> {
    const q = `
      query($search: String) {
        Page(page: 1, perPage: 20) {
          media(search: $search, type: ANIME, isAdult: false) {
            ${MEDIA_FIELDS}
          }
        }
      }
    `;
    const data = await this.queryAniList(q, { search: query });
    if (data?.Page?.media) {
      return data.Page.media.map((m: any) => this.mapAniListMedia(m));
    }
    return [];
  }

  public async getDetails(id: number): Promise<MediaItem | null> {
    const q = `
      query($id: Int) {
        Media(id: $id, type: ANIME) {
          ${MEDIA_FIELDS}
        }
      }
    `;
    const data = await this.queryAniList(q, { id });
    if (data?.Media) {
      return this.mapAniListMedia(data.Media);
    }
    return null;
  }

  private getMockAnime(): MediaItem[] {
    return [
      {
        id: 16498,
        anilistId: 16498,
        title: 'Attack on Titan',
        originalTitle: 'Shingeki no Kyojin',
        type: 'anime',
        overview: 'Several hundred years ago, humans were nearly exterminated by giants. Giants are typically several stories tall, seem to have no intelligence, devour human beings and do it for the pleasure rather than as a food source.',
        posterUrl: 'https://image.tmdb.org/t/p/w500/hTP1DtLGFamjfu8WqjnuQdP1n4i.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/original/s4A4W6p97uWf8X8bXFf4G4C9WJ8.jpg',
        voteAverage: 9.1,
        matchScore: 98,
        releaseDate: '2013-04-07',
        releaseYear: '2013',
        genres: ['Action', 'Fantasy', 'Mystery'],
        durationText: '24m/ep',
        ageRating: 'TV-MA',
        qualityBadge: 'HD',
        isMostLiked: true,
        totalEpisodes: 25,
        seasonsCount: 4,
        cast: [
          { id: '1', name: 'Yuki Kaji', character: 'Eren Yeager', profileUrl: 'https://image.tmdb.org/t/p/w185/873rWJ7z2c6Gv5zJ.jpg' },
          { id: '2', name: 'Yui Ishikawa', character: 'Mikasa Ackerman', profileUrl: 'https://image.tmdb.org/t/p/w185/7gX3K6P4W9w2C8f.jpg' },
          { id: '3', name: 'Hiroshi Kamiya', character: 'Levi Ackerman', profileUrl: 'https://image.tmdb.org/t/p/w185/3b9B7N4p0A5F2w1.jpg' },
        ],
        episodes: Array.from({ length: 25 }, (_, i) => ({
          id: `16498_ep_${i + 1}`,
          episodeNumber: i + 1,
          seasonNumber: 1,
          title: `Episode ${i + 1}`,
          overview: `Episode ${i + 1} of Attack on Titan`,
          duration: 24,
          hasDub: true,
          hasSub: true,
        })),
      },
      {
        id: 151807,
        anilistId: 151807,
        title: 'Solo Leveling',
        originalTitle: 'Ore dake Level Up na Ken',
        type: 'anime',
        overview: 'They say whatever doesn’t kill you makes you stronger, but that’s not the case for the world’s weakest hunter Sung Jinwoo.',
        posterUrl: 'https://image.tmdb.org/t/p/w500/geCRueV3ElhRTr0xtJuPxJ8BGdM.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/original/8p4qF68MvB2pD8J3v8A8E8r6k.jpg',
        voteAverage: 8.9,
        matchScore: 96,
        releaseDate: '2024-01-06',
        releaseYear: '2024',
        genres: ['Action', 'Adventure', 'Fantasy'],
        durationText: '24m/ep',
        ageRating: 'TV-MA',
        qualityBadge: 'HD',
        isMostLiked: true,
        totalEpisodes: 12,
        seasonsCount: 1,
        episodes: Array.from({ length: 12 }, (_, i) => ({
          id: `151807_ep_${i + 1}`,
          episodeNumber: i + 1,
          seasonNumber: 1,
          title: `Episode ${i + 1}`,
          duration: 24,
          hasDub: true,
          hasSub: true,
        })),
      },
      {
        id: 101922,
        anilistId: 101922,
        title: 'Demon Slayer: Kimetsu no Yaiba',
        originalTitle: 'Kimetsu no Yaiba',
        type: 'anime',
        overview: 'Tanjiro Kamado, a kindhearted boy who sells charcoal for a living, finds his family slaughtered by a demon.',
        posterUrl: 'https://image.tmdb.org/t/p/w500/xUfRZu2mi8jH6SzQEJGP6tjBuYj.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/original/nTvM4mhqZlHIHG2X2ujjw0da8q.jpg',
        voteAverage: 8.8,
        matchScore: 95,
        releaseDate: '2019-04-06',
        releaseYear: '2019',
        genres: ['Action', 'Supernatural'],
        durationText: '24m/ep',
        ageRating: 'TV-14',
        qualityBadge: 'HD',
        isMostLiked: true,
        totalEpisodes: 26,
        seasonsCount: 3,
        episodes: Array.from({ length: 26 }, (_, i) => ({
          id: `101922_ep_${i + 1}`,
          episodeNumber: i + 1,
          seasonNumber: 1,
          title: `Episode ${i + 1}`,
          duration: 24,
          hasDub: true,
          hasSub: true,
        })),
      },
    ];
  }
}
