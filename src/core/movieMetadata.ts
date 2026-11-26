import { MediaItem, EpisodeItem, CastMember, SeasonItem } from '../types/media';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_POSTER = 'https://image.tmdb.org/t/p/w500';
const TMDB_IMG_BACKDROP = 'https://image.tmdb.org/t/p/w1280';
const TMDB_IMG_PROFILE = 'https://image.tmdb.org/t/p/w185';
const COMMUNITY_KEY = '4e44d9029b1270a757cddc766a1bcb63';

export class MovieMetadataService {
  private static instance: MovieMetadataService;
  private apiKey: string = COMMUNITY_KEY;
  private cache: Map<string, { data: any; timestamp: number }> = new Map();
  private readonly ttlMs = 15 * 60 * 1000;

  public static getInstance(): MovieMetadataService {
    if (!MovieMetadataService.instance) {
      MovieMetadataService.instance = new MovieMetadataService();
    }
    return MovieMetadataService.instance;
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

  private async fetchTmdb(endpoint: string, params: Record<string, string> = {}): Promise<any> {
    const query = new URLSearchParams({
      api_key: this.apiKey,
      language: 'en-US',
      include_adult: 'false',
      ...params,
    }).toString();

    const url = `${TMDB_BASE}${endpoint}?${query}`;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        return await res.json();
      }
    } catch (e) {
      // Fallback
    }
    return null;
  }

  /**
   * CRITICAL REQUIREMENT:
   * In section of movie and show, DO NOT SHOW ANIME.
   * Anime is animation produced in Japan (Genre 16 with Japanese language/country).
   */
  private isAnime(item: any): boolean {
    const genreIds: number[] = item.genre_ids || (item.genres ? item.genres.map((g: any) => g.id) : []);
    const isAnimation = genreIds.includes(16);
    const origLang = (item.original_language || '').toLowerCase();
    const origCountry: string[] = item.origin_country || [];

    if (isAnimation && (origLang === 'ja' || origCountry.includes('JP'))) {
      return true;
    }
    return false;
  }

  private mapMovie(m: any): MediaItem {
    const vote = m.vote_average || 7.5;
    const matchScore = Math.min(99, Math.max(80, Math.round(vote * 10 + (vote > 8 ? 5 : 0))));
    const year = (m.release_date || '').split('-')[0] || '2023';
    const runtime = m.runtime ? `${Math.floor(m.runtime / 60)}h ${m.runtime % 60}m` : '2h 15m';

    // Parse cast if included
    const cast: CastMember[] = [];
    if (m.credits?.cast) {
      for (const c of m.credits.cast.slice(0, 10)) {
        cast.push({
          id: c.id,
          name: c.name,
          character: c.character || 'Cast',
          profileUrl: c.profile_path ? `${TMDB_IMG_PROFILE}${c.profile_path}` : undefined,
        });
      }
    }

    return {
      id: m.id,
      tmdbId: m.id,
      imdbId: m.imdb_id || m.external_ids?.imdb_id,
      title: m.title || m.original_title || 'Untitled Movie',
      originalTitle: m.original_title,
      type: 'movie',
      overview: m.overview || 'No synopsis available.',
      posterUrl: m.poster_path ? `${TMDB_IMG_POSTER}${m.poster_path}` : '',
      backdropUrl: m.backdrop_path ? `${TMDB_IMG_BACKDROP}${m.backdrop_path}` : (m.poster_path ? `${TMDB_IMG_POSTER}${m.poster_path}` : ''),
      voteAverage: vote,
      matchScore,
      releaseDate: m.release_date || `${year}-01-01`,
      releaseYear: year,
      genres: m.genres ? m.genres.map((g: any) => g.name) : ['Action', 'Thriller'],
      durationText: runtime,
      ageRating: m.adult ? '18+' : (vote > 8 ? 'R' : 'PG-13'),
      qualityBadge: 'HD',
      isMostLiked: vote >= 7.8,
      cast,
    };
  }

  private mapTv(t: any): MediaItem {
    const vote = t.vote_average || 7.8;
    const matchScore = Math.min(99, Math.max(80, Math.round(vote * 10)));
    const year = (t.first_air_date || '').split('-')[0] || '2023';

    // Parse cast
    const cast: CastMember[] = [];
    if (t.credits?.cast) {
      for (const c of t.credits.cast.slice(0, 10)) {
        cast.push({
          id: c.id,
          name: c.name,
          character: c.character || 'Cast',
          profileUrl: c.profile_path ? `${TMDB_IMG_PROFILE}${c.profile_path}` : undefined,
        });
      }
    }

    // Parse seasons & episodes
    const seasons: SeasonItem[] = [];
    if (t.seasons) {
      for (const s of t.seasons.filter((sn: any) => sn.season_number > 0)) {
        seasons.push({
          seasonNumber: s.season_number,
          name: s.name || `Season ${s.season_number}`,
          episodeCount: s.episode_count || 8,
          posterUrl: s.poster_path ? `${TMDB_IMG_POSTER}${s.poster_path}` : undefined,
        });
      }
    }

    return {
      id: t.id,
      tmdbId: t.id,
      imdbId: t.external_ids?.imdb_id,
      title: t.name || t.original_name || 'Untitled Series',
      originalTitle: t.original_name,
      type: 'tv',
      overview: t.overview || 'No synopsis available.',
      posterUrl: t.poster_path ? `${TMDB_IMG_POSTER}${t.poster_path}` : '',
      backdropUrl: t.backdrop_path ? `${TMDB_IMG_BACKDROP}${t.backdrop_path}` : (t.poster_path ? `${TMDB_IMG_POSTER}${t.poster_path}` : ''),
      voteAverage: vote,
      matchScore,
      releaseDate: t.first_air_date || `${year}-01-01`,
      releaseYear: year,
      genres: t.genres ? t.genres.map((g: any) => g.name) : ['Drama', 'Crime'],
      durationText: `${t.number_of_seasons || 1} Season${(t.number_of_seasons || 1) > 1 ? 's' : ''}`,
      ageRating: 'TV-MA',
      qualityBadge: 'HD',
      isMostLiked: vote >= 8.0,
      seasonsCount: t.number_of_seasons || 1,
      totalEpisodes: t.number_of_episodes || 10,
      seasons,
      cast,
    };
  }

  public async getHeroCarousel(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('movie_hero');
    if (cached) return cached;

    const data = await this.fetchTmdb('/trending/movie/day');
    if (data?.results) {
      const items = data.results
        .filter((m: any) => !this.isAnime(m) && !!m.backdrop_path)
        .slice(0, 6)
        .map((m: any) => this.mapMovie(m));
      if (items.length > 0) return this.setCached('movie_hero', items);
    }
    return this.setCached('movie_hero', this.getMockMovies());
  }

  public async getTrendingNow(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('movie_trending_now');
    if (cached) return cached;

    const data = await this.fetchTmdb('/trending/all/day');
    if (data?.results) {
      const filtered = data.results
        .filter((item: any) => !this.isAnime(item))
        .slice(0, 15)
        .map((item: any) => (item.media_type === 'tv' ? this.mapTv(item) : this.mapMovie(item)));
      if (filtered.length > 0) return this.setCached('movie_trending_now', filtered);
    }
    return this.setCached('movie_trending_now', this.getMockMovies());
  }

  public async getSeries(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('movie_series');
    if (cached) return cached;

    const data = await this.fetchTmdb('/trending/tv/day');
    if (data?.results) {
      const filtered = data.results
        .filter((t: any) => !this.isAnime(t))
        .slice(0, 15)
        .map((t: any) => this.mapTv(t));
      if (filtered.length > 0) return this.setCached('movie_series', filtered);
    }
    return this.setCached('movie_series', this.getMockSeries());
  }

  public async getKoreanDramas(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('korean_dramas');
    if (cached) return cached;

    const data = await this.fetchTmdb('/discover/tv', {
      with_original_language: 'ko',
      sort_by: 'popularity.desc',
    });
    if (data?.results) {
      const filtered = data.results
        .filter((t: any) => !this.isAnime(t))
        .slice(0, 15)
        .map((t: any) => this.mapTv(t));
      if (filtered.length > 0) return this.setCached('korean_dramas', filtered);
    }
    return this.setCached('korean_dramas', this.getMockKoreanDramas());
  }

  public async getTopRated(): Promise<MediaItem[]> {
    const cached = this.getCached<MediaItem[]>('movie_top_rated');
    if (cached) return cached;

    const data = await this.fetchTmdb('/movie/top_rated');
    if (data?.results) {
      const filtered = data.results
        .filter((m: any) => !this.isAnime(m))
        .slice(0, 15)
        .map((m: any) => this.mapMovie(m));
      if (filtered.length > 0) return this.setCached('movie_top_rated', filtered);
    }
    return this.setCached('movie_top_rated', this.getMockMovies());
  }

  public async search(query: string): Promise<MediaItem[]> {
    const data = await this.fetchTmdb('/search/multi', { query });
    if (data?.results) {
      return data.results
        .filter((item: any) => !this.isAnime(item) && (item.media_type === 'movie' || item.media_type === 'tv'))
        .map((item: any) => (item.media_type === 'tv' ? this.mapTv(item) : this.mapMovie(item)));
    }
    return [];
  }

  public async getDetails(id: number, type: 'movie' | 'tv'): Promise<MediaItem | null> {
    const data = await this.fetchTmdb(`/${type}/${id}`, {
      append_to_response: 'credits,recommendations,similar,external_ids',
    });
    if (data) {
      if (type === 'movie') return this.mapMovie(data);
      const tvItem = this.mapTv(data);

      // Fetch season 1 episodes
      const firstSeason = tvItem.seasons?.[0]?.seasonNumber || 1;
      const eps = await this.getTvSeasonEpisodes(id, firstSeason, tvItem.backdropUrl);
      if (eps.length > 0) tvItem.episodes = eps;
      return tvItem;
    }
    return null;
  }

  public async getTvSeasonEpisodes(
    id: number,
    seasonNumber: number,
    fallbackBackdrop?: string
  ) {
    try {
      const sData = await this.fetchTmdb(`/tv/${id}/season/${seasonNumber}`);
      if (sData?.episodes) {
        return sData.episodes.map((ep: any) => ({
          id: ep.id,
          episodeNumber: ep.episode_number,
          seasonNumber,
          title: ep.name || `Episode ${ep.episode_number}`,
          overview: ep.overview,
          stillUrl: ep.still_path ? `${TMDB_IMG_BACKDROP}${ep.still_path}` : fallbackBackdrop,
          airDate: ep.air_date,
          duration: ep.runtime || 45,
        }));
      }
    } catch {}
    return [];
  }

  private getMockMovies(): MediaItem[] {
    return [
      {
        id: 603692,
        tmdbId: 603692,
        imdbId: 'tt10366206',
        title: 'John Wick: Chapter 4',
        type: 'movie',
        overview: 'With the price on his head ever increasing, John Wick uncovers a path to defeating The High Table. But before he can earn his freedom, Wick must face off against a new enemy with powerful alliances across the globe and forces that turn old friends into foes.',
        posterUrl: 'https://image.tmdb.org/t/p/w500/vZloFAK7NKnMGKEslUsZloUfO30.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/original/h8gHn0OzBoaefW0YNXQMeq8Y9io.jpg',
        voteAverage: 8.0,
        matchScore: 95,
        releaseDate: '2023-03-24',
        releaseYear: '2023',
        genres: ['Action', 'Thriller', 'Crime'],
        durationText: '2h 49m',
        ageRating: 'R',
        qualityBadge: 'HD',
        isMostLiked: true,
        cast: [
          { id: '1', name: 'Keanu Reeves', character: 'John Wick', profileUrl: 'https://image.tmdb.org/t/p/w185/4D0PpNI0kmP58hgrwGC3wC5x0Vy.jpg' },
          { id: '2', name: 'Donnie Yen', character: 'Caine', profileUrl: 'https://image.tmdb.org/t/p/w185/hTlScwnv43P0G79WJp8mK6c4tUe.jpg' },
          { id: '3', name: 'Bill Skarsgård', character: 'Marquis de Gramont', profileUrl: 'https://image.tmdb.org/t/p/w185/96rZp0eL7y0bW6K9M0p6V5h8.jpg' },
          { id: '4', name: 'Laurence Fishburne', character: 'Bowery King', profileUrl: 'https://image.tmdb.org/t/p/w185/8suOhUmPbfKq9Yn6aqEZ0q9f7rS.jpg' },
          { id: '5', name: 'George Georgiou', character: 'The Elder', profileUrl: 'https://image.tmdb.org/t/p/w185/tN3h0U6l0O1m9B7fK4k9L3.jpg' },
        ],
      },
      {
        id: 157336,
        tmdbId: 157336,
        imdbId: 'tt0816692',
        title: 'Interstellar',
        type: 'movie',
        overview: 'The adventures of a group of explorers who make use of a newly discovered wormhole to surpass the limitations on human space travel and conquer the vast distances involved in an interstellar voyage.',
        posterUrl: 'https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/original/xJHokMbljvjADYdit5fK5VQsXEG.jpg',
        voteAverage: 8.6,
        matchScore: 98,
        releaseDate: '2014-11-05',
        releaseYear: '2014',
        genres: ['Sci-Fi', 'Drama', 'Adventure'],
        durationText: '2h 49m',
        ageRating: 'PG-13',
        qualityBadge: '4K',
        isMostLiked: true,
      },
    ];
  }

  private getMockSeries(): MediaItem[] {
    return [
      {
        id: 1396,
        tmdbId: 1396,
        imdbId: 'tt0903747',
        title: 'Breaking Bad',
        type: 'tv',
        overview: 'Walter White, a New Mexico chemistry teacher, is diagnosed with Stage III cancer and given a prognosis of only two years left to live. He becomes filled with a sense of fearlessness and an unrelenting desire to secure his family’s financial future at any cost as he enters the dangerous world of drugs and crime.',
        posterUrl: 'https://image.tmdb.org/t/p/w500/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/original/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg',
        voteAverage: 9.3,
        matchScore: 99,
        releaseDate: '2008-01-20',
        releaseYear: '2008',
        genres: ['Drama', 'Crime', 'Thriller'],
        durationText: '5 Seasons',
        ageRating: 'TV-MA',
        qualityBadge: 'HD',
        isMostLiked: true,
        seasonsCount: 5,
        totalEpisodes: 62,
      },
      {
        id: 78191,
        tmdbId: 78191,
        imdbId: 'tt6320628',
        title: 'YOU',
        type: 'tv',
        overview: 'A dangerously charming, intensely obsessive young man goes to extreme measures to insert himself into the lives of those he is transfixed by.',
        posterUrl: 'https://image.tmdb.org/t/p/w500/7bEY16a2NfQ88vO89B2B6Lp3y10.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/original/wNk5F7hW6F9p0m1aQ2v8l3c0r.jpg',
        voteAverage: 8.0,
        matchScore: 94,
        releaseDate: '2018-09-09',
        releaseYear: '2018',
        genres: ['Drama', 'Crime', 'Mystery'],
        durationText: '4 Seasons',
        ageRating: 'TV-MA',
        qualityBadge: 'HD',
        isMostLiked: true,
        seasonsCount: 4,
        totalEpisodes: 40,
      },
    ];
  }

  private getMockKoreanDramas(): MediaItem[] {
    return [
      {
        id: 136283,
        tmdbId: 136283,
        imdbId: 'tt21344706',
        title: 'The Glory',
        type: 'tv',
        overview: 'After a childhood marked by pain and violence, a woman puts a carefully planned revenge scheme in motion.',
        posterUrl: 'https://image.tmdb.org/t/p/w500/6jOpyXV9Jl4QCgyHGvgwtV98fL6.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/original/hW5Z17hK5pW3R3y9X8v8N6k4t1.jpg',
        voteAverage: 8.5,
        matchScore: 96,
        releaseDate: '2022-12-30',
        releaseYear: '2022',
        genres: ['Drama', 'Mystery'],
        durationText: '2 Seasons',
        ageRating: 'TV-MA',
        qualityBadge: 'HD',
        isMostLiked: true,
        seasonsCount: 2,
        totalEpisodes: 16,
      },
      {
        id: 117376,
        tmdbId: 117376,
        imdbId: 'tt14050478',
        title: 'Vincenzo',
        type: 'tv',
        overview: 'During a visit to his motherland, a Korean-Italian mafia lawyer gives a conglomerate a taste of its own medicine with a side of justice.',
        posterUrl: 'https://image.tmdb.org/t/p/w500/v6z9fK2k8pL0m4t0y2w6X4h7s.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/original/8r7K0P4M1l8x8L2p9f4.jpg',
        voteAverage: 8.4,
        matchScore: 95,
        releaseDate: '2021-02-20',
        releaseYear: '2021',
        genres: ['Action', 'Comedy', 'Crime', 'Drama'],
        durationText: '1 Season',
        ageRating: 'TV-MA',
        qualityBadge: 'HD',
        isMostLiked: true,
        seasonsCount: 1,
        totalEpisodes: 20,
      },
    ];
  }
}
