export type MediaType = 'movie' | 'series';

export type SyncSection =
  | 'releases-this-week'
  | 'releases-next-week'
  | 'weekly-top10'
  | 'yearly-top10'
  | 'news-feed';

export interface GroundingSource {
  title: string;
  url: string;
}

export interface TitleEntry {
  id: string;
  title: string;
  mediaType: MediaType;
  rank?: number;
  year?: number;
  country?: string;
  releaseDateISO: string;
  releaseLabel: string;
  runtimeLabel: string;
  runtimeMinutes?: number;
  rating?: string;
  maturityRating?: string;
  logline: string;
  fullStory: string;
  editorialNote?: string;
  cast: string[];
  directorOrCreator?: string;
  genres: string[];
  youtubeTrailerId: string;
  youtubeSearchQuery: string;
  thumbnailUrl: string;
  posterUrl?: string;
  viewsMetric?: string;
  weeksInTop10?: number;
  matchReason?: string;
}

export interface NewsArticle {
  id: string;
  headline: string;
  kicker: string;
  summary: string;
  body: string;
  publishedAt: string;
  sourceName: string;
  sourceUrl: string;
  relatedTitle: string;
  mediaType?: MediaType;
  youtubeTrailerId: string;
  thumbnailUrl: string;
  posterUrl?: string;
  readTimeMinutes: number;
}

export interface CatalogResponse {
  snapshotId: string;
  section: SyncSection;
  scope: string;
  items: TitleEntry[] | NewsArticle[];
  sources: GroundingSource[];
  updatedAtISO: string;
  nextRefreshAtISO: string;
  ttlMinutes: number;
  fromCache: boolean;
}

export type WatchlistStatus = 'want_to_watch' | 'watching' | 'completed';

export interface WatchlistItem {
  ownerUid: string;
  titleId: string;
  title: string;
  mediaType: MediaType;
  status: WatchlistStatus;
  releaseDateISO: string;
  runtimeLabel: string;
  youtubeTrailerId: string;
  thumbnailUrl: string;
  genres: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ForumCategory =
  | 'This Week'
  | 'Top 10 Debate'
  | 'Upcoming Hype'
  | 'Recommendations'
  | 'General';

export interface ForumThread {
  id: string;
  authorUid: string;
  authorName: string;
  title: string;
  body: string;
  category: ForumCategory;
  relatedMediaTitle: string;
  containsSpoilers: boolean;
  visibility: 'public';
  upvotes: number;
  replyCount: number;
  lastReplyId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ForumReply {
  id: string;
  authorUid: string;
  authorName: string;
  body: string;
  containsSpoilers: boolean;
  visibility: 'public';
  createdAt?: unknown;
}

export interface RecommendationRequest {
  mood: string;
  maxRuntime: 'short' | 'feature' | 'binge';
  format: 'any' | 'movie' | 'series';
  country: string;
}

export interface DeepTitleArticle {
  titleId: string;
  entry: TitleEntry;
  storyOverview: string;
  critiqueAndCraft: string;
  audienceAndViewingGuide: string;
  productionNotes: string;
  keyTakeaways: string[];
  relatedTitles: TitleEntry[];
  sources: GroundingSource[];
  generatedAtISO: string;
}

export interface DeepNewsArticle {
  articleId: string;
  article: NewsArticle;
  featuredEntry?: TitleEntry;
  storyLead: string;
  detailedReport: string;
  backgroundAndContext: string;
  whatToExpectNext: string;
  keyTakeaways: string[];
  moreArticles: NewsArticle[];
  sources: GroundingSource[];
  generatedAtISO: string;
}

export type StaticPageSlug = 'about' | 'privacy' | 'terms' | 'contact';

export const SUPPORTED_COUNTRIES = [
  'Global',
  'United States',
  'United Kingdom',
  'South Korea',
  'Japan',
  'India',
  'Brazil',
  'Germany',
  'France',
  'Canada',
  'Australia',
] as const;

export const ARCHIVE_YEARS = ['2026', '2025', '2024', '2023', '2022', '2021', '2020'] as const;
