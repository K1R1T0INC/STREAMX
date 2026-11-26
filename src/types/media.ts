export type MediaType = 'anime' | 'movie' | 'tv';

export interface CastMember {
  id: string | number;
  name: string;
  character: string;
  profileUrl?: string;
}

export interface EpisodeItem {
  id: string | number;
  episodeNumber: number;
  seasonNumber: number;
  title: string;
  overview?: string;
  stillUrl?: string;
  airDate?: string;
  duration?: number;
  hasDub?: boolean;
  hasSub?: boolean;
}

export interface SeasonItem {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  posterUrl?: string;
  episodes?: EpisodeItem[];
}

export interface MediaItem {
  id: string | number;
  tmdbId?: number;
  anilistId?: number;
  malId?: number;
  imdbId?: string;
  title: string;
  originalTitle?: string;
  type: MediaType;
  overview: string;
  posterUrl: string;
  backdropUrl: string;
  voteAverage: number;
  matchScore: number; // e.g. 95%
  releaseDate: string;
  releaseYear: string;
  genres: string[];
  durationText?: string; // e.g. "2h 49m" or "24m/ep"
  ageRating: string; // e.g. "R", "PG-13", "TV-MA"
  qualityBadge: string; // "HD", "4K", "FHD"
  isMostLiked?: boolean;
  totalEpisodes?: number;
  seasonsCount?: number;
  seasons?: SeasonItem[];
  cast?: CastMember[];
  episodes?: EpisodeItem[];
}

export interface ShelfSection {
  id: string;
  title: string;
  seeAllKey?: string;
  items: MediaItem[];
}
