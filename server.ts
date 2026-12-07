import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  CatalogResponse,
  DeepNewsArticle,
  DeepTitleArticle,
  GroundingSource,
  MediaType,
  NewsArticle,
  RecommendationRequest,
  SyncSection,
  TitleEntry,
} from './src/types/netflix.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_SECTIONS = new Set<SyncSection>([
  'releases-this-week',
  'releases-next-week',
  'weekly-top10',
  'yearly-top10',
  'news-feed',
]);

const SECTION_TTL_MINUTES: Record<SyncSection, number> = {
  'releases-this-week': 360,
  'releases-next-week': 360,
  'weekly-top10': 360,
  'news-feed': 360,
  'yearly-top10': 360,
};

interface TudumGlobalRow {
  week: string;
  category: string;
  weeklyRank: number;
  showTitle: string;
  seasonTitle: string;
  weeklyHoursViewed: number;
  runtimeHours: number;
  weeklyViews: number;
  cumulativeWeeks: number;
}

interface MediaEnrichment {
  youtubeTrailerId: string;
  thumbnailUrl: string;
  posterUrl: string;
  rating?: string;
  premiered?: string;
  runtimeMinutes?: number;
  genres?: string[];
  summary?: string;
}

interface RssNewsItem {
  title: string;
  link: string;
  pubDate: string;
  source: string;
}

const catalogCache = new Map<string, CatalogResponse>();
const inFlightSyncs = new Map<string, Promise<CatalogResponse>>();
const mediaCache = new Map<string, MediaEnrichment>();
const articleCache = new Map<string, DeepTitleArticle>();

let tudumGlobalCache: { fetchedAt: number; rows: TudumGlobalRow[]; latestWeek: string } | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeScope(raw: unknown, fallback = 'Global'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9\s\-]/g, '').slice(0, 64);
  return cleaned.length > 0 ? cleaned : fallback;
}

function makeSnapshotId(section: SyncSection, scope: string): string {
  const safeScope = scope.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Global';
  return `${section}-${safeScope}`.slice(0, 128);
}

function slugifyId(text: string, suffix = ''): string {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  const tail = suffix ? `_${suffix.replace(/[^a-zA-Z0-9_]/g, '')}` : '';
  return `${base || 'title'}${tail}`.slice(0, 120);
}

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function extractYoutubeId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const val = raw.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(val)) return val;
  try {
    const url = new URL(val);
    if (url.hostname === 'youtu.be') {
      const id = url.pathname.replace('/', '').slice(0, 11);
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : '';
    }
    if (url.hostname.includes('youtube.com') || url.hostname.includes('youtube-nocookie.com')) {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = url.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'v');
      if (embedIdx >= 0 && parts[embedIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    const match = val.match(/(?:v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/);
    if (match && match[1]) return match[1];
  }
  return '';
}

async function verifyYoutubeOEmbed(videoId: string): Promise<boolean> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return false;
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(2500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function searchYoutubeVideoId(title: string, mediaType: 'movie' | 'series'): Promise<string> {
  const queries = [
    `${title} Netflix official trailer ${mediaType === 'series' ? 'series' : 'movie'}`,
    `${title} official trailer`,
  ];

  for (const q of queries) {
    try {
      const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) continue;
      const html = await res.text();
      const matches = [...html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)].map((m) => m[1]);
      const unique = [...new Set(matches)].slice(0, 2);
      const checks = await Promise.all(
        unique.map(async (id) => ((await verifyYoutubeOEmbed(id)) ? id : ''))
      );
      const found = checks.find(Boolean);
      if (found) return found;
    } catch {
      // Non-fatal fallback
    }
  }
  return '';
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchTvMazeDetails(title: string): Promise<Partial<MediaEnrichment>> {
  try {
    const res = await fetch(
      `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title)}`,
      { signal: AbortSignal.timeout(3000) }
    );
    if (!res.ok) return {};
    const data = (await res.json()) as {
      image?: { original?: string; medium?: string };
      rating?: { average?: number | null };
      premiered?: string;
      averageRuntime?: number;
      runtime?: number;
      genres?: string[];
      summary?: string;
    };
    const posterUrl = sanitizeHttpUrl(data?.image?.original || data?.image?.medium || '');
    const ratingVal =
      typeof data?.rating?.average === 'number' ? `${data.rating.average.toFixed(1)} / 10` : undefined;
    return {
      posterUrl,
      rating: ratingVal,
      premiered: typeof data?.premiered === 'string' ? data.premiered : undefined,
      runtimeMinutes:
        typeof data?.averageRuntime === 'number'
          ? data.averageRuntime
          : typeof data?.runtime === 'number'
            ? data.runtime
            : undefined,
      genres: Array.isArray(data?.genres) && data.genres.length > 0 ? data.genres.slice(0, 3) : undefined,
      summary: typeof data?.summary === 'string' ? stripHtmlTags(data.summary) : undefined,
    };
  } catch {
    return {};
  }
}

async function fetchWikipediaPoster(title: string, mediaType: 'movie' | 'series'): Promise<Partial<MediaEnrichment>> {
  const queries = [
    `${title} ${mediaType === 'series' ? 'television series' : 'film'}`,
    title,
  ];

  for (const queryTerm of queries) {
    try {
      const searchRes = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
          queryTerm
        )}&format=json&srlimit=3`,
        {
          headers: { 'User-Agent': 'CinePulseWeekly/1.0 (https://netflix-guide.local)' },
          signal: AbortSignal.timeout(3000),
        }
      );
      if (!searchRes.ok) continue;
      const searchData = (await searchRes.json()) as {
        query?: { search?: Array<{ title?: string }> };
      };
      const candidates = (searchData?.query?.search || [])
        .map((s) => s.title)
        .filter((t): t is string => Boolean(t));

      for (const pageTitle of candidates) {
        const sumRes = await fetch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
            pageTitle.replace(/ /g, '_')
          )}`,
          {
            headers: { 'User-Agent': 'CinePulseWeekly/1.0 (https://netflix-guide.local)' },
            signal: AbortSignal.timeout(3000),
          }
        );
        if (!sumRes.ok) continue;
        const sumData = (await sumRes.json()) as {
          thumbnail?: { source?: string };
          originalimage?: { source?: string };
          extract?: string;
        };
        const rawImage = sumData?.thumbnail?.source || sumData?.originalimage?.source || '';
        const posterUrl = sanitizeHttpUrl(rawImage);
        if (posterUrl && !/\.svg($|\?)/i.test(posterUrl)) {
          return {
            posterUrl,
            summary: typeof sumData?.extract === 'string' ? sumData.extract.slice(0, 600) : undefined,
          };
        }
      }
    } catch {
      // Try next query
    }
  }
  return {};
}

async function resolveMediaForTitle(
  title: string,
  mediaType: 'movie' | 'series',
  candidateYoutubeUrl = ''
): Promise<MediaEnrichment> {
  const key = `${mediaType}:${title.toLowerCase().trim()}`;
  const cached = mediaCache.get(key);
  if (cached) return cached;

  const candidateId = extractYoutubeId(candidateYoutubeUrl);

  const [ytId, tvMaze, wiki] = await Promise.all([
    candidateId && (await verifyYoutubeOEmbed(candidateId))
      ? Promise.resolve(candidateId)
      : searchYoutubeVideoId(title, mediaType),
    mediaType === 'series' ? fetchTvMazeDetails(title) : Promise.resolve({} as Partial<MediaEnrichment>),
    fetchWikipediaPoster(title, mediaType),
  ]);

  const thumbnailUrl = ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '';
  const posterUrl = tvMaze.posterUrl || wiki.posterUrl || thumbnailUrl;

  const result: MediaEnrichment = {
    youtubeTrailerId: ytId,
    thumbnailUrl: thumbnailUrl || posterUrl,
    posterUrl,
    rating: tvMaze.rating,
    premiered: tvMaze.premiered,
    runtimeMinutes: tvMaze.runtimeMinutes,
    genres: tvMaze.genres,
    summary: tvMaze.summary || wiki.summary,
  };

  mediaCache.set(key, result);
  return result;
}

async function fetchTudumGlobalTsv(): Promise<{ rows: TudumGlobalRow[]; latestWeek: string }> {
  const now = Date.now();
  if (tudumGlobalCache && now - tudumGlobalCache.fetchedAt < 6 * 3600_000) {
    return { rows: tudumGlobalCache.rows, latestWeek: tudumGlobalCache.latestWeek };
  }

  const res = await fetch('https://www.netflix.com/tudum/top10/data/all-weeks-global.tsv', {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Unable to reach Netflix Tudum Top 10 dataset (HTTP ${res.status}).`);
  }
  const text = await res.text();
  const lines = text.split('\n');
  const rows: TudumGlobalRow[] = [];
  let latestWeek = '';

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length < 9) continue;
    const week = cols[0];
    if (!latestWeek || week > latestWeek) latestWeek = week;
    rows.push({
      week,
      category: cols[1],
      weeklyRank: Number(cols[2]) || 0,
      showTitle: cols[3],
      seasonTitle: cols[4] === 'N/A' ? '' : cols[4],
      weeklyHoursViewed: Number(cols[5]) || 0,
      runtimeHours: Number(cols[6]) || 0,
      weeklyViews: Number(cols[7]) || 0,
      cumulativeWeeks: Number(cols[8]) || 1,
    });
  }

  tudumGlobalCache = { fetchedAt: now, rows, latestWeek };
  return { rows, latestWeek };
}

function countryToTudumSlug(country: string): string {
  return country.toLowerCase().trim().replace(/\s+/g, '-');
}

async function fetchTudumCountryPage(country: string, kind: 'films' | 'tv'): Promise<Array<{ rank: number; title: string; weeks: number }>> {
  const slug = countryToTudumSlug(country);
  const url =
    kind === 'tv'
      ? `https://www.netflix.com/tudum/top10/${slug}/tv`
      : `https://www.netflix.com/tudum/top10/${slug}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return [];
  const html = await res.text();
  const tds = [...html.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((m) =>
    stripHtmlTags(m[1])
  );
  const items: Array<{ rank: number; title: string; weeks: number }> = [];
  for (let i = 0; i + 1 < tds.length; i += 2) {
    const cell = tds[i];
    const weeks = Number(tds[i + 1]) || 1;
    const rankMatch = cell.match(/^(\d{1,2})\s+(.+)$/);
    if (rankMatch) {
      items.push({
        rank: Number(rankMatch[1]),
        title: rankMatch[2].trim(),
        weeks,
      });
    }
    if (items.length >= 10) break;
  }
  return items;
}

async function fetchGoogleNewsRss(queryText: string, maxItems = 10): Promise<RssNewsItem[]> {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(
      queryText
    )}&hl=en-US&gl=US&ceid=US:en`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
    const results: RssNewsItem[] = [];

    for (const match of itemMatches) {
      const block = match[1];
      const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '';
      const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '';
      const pubDateRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '';
      const sourceRaw = block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || 'Entertainment Press';

      const cleanTitle = stripHtmlTags(titleRaw.replace(/<!\[CDATA\[|\]\]>/g, ''));
      const cleanLink = sanitizeHttpUrl(linkRaw.trim());
      if (cleanTitle && cleanLink) {
        results.push({
          title: cleanTitle,
          link: cleanLink,
          pubDate: pubDateRaw ? new Date(pubDateRaw).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
          source: stripHtmlTags(sourceRaw),
        });
      }
      if (results.length >= maxItems) break;
    }
    return results;
  } catch {
    return [];
  }
}

function extractJsonPayload(text: string): unknown {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const firstBracket = candidate.indexOf('[');
    let start = -1;
    let end = -1;

    if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
      start = firstBracket;
      end = candidate.lastIndexOf(']');
    } else if (firstBrace !== -1) {
      start = firstBrace;
      end = candidate.lastIndexOf('}');
    }

    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('Could not parse structured JSON from editorial generator.');
  }
}

async function generateEditorialJson<T>(prompt: string, systemInstruction: string): Promise<T | null> {
  const ai = getGeminiClient();
  if (!ai) return null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Editorial generation timeout')), 30_000)
        ),
      ]);
      if (!response.text) return null;
      const parsed = extractJsonPayload(response.text);
      if (Array.isArray(parsed)) {
        return { items: parsed } as T;
      }
      return parsed as T;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt === 0 && (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED'))) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      console.warn('[Gemini editorial fallback]', msg.slice(0, 160));
      return null;
    }
  }
  return null;
}

function formatRuntimeHours(hoursFloat: number, mediaType: 'movie' | 'series'): string {
  if (!hoursFloat || !Number.isFinite(hoursFloat)) {
    return mediaType === 'series' ? 'Full Season' : '1h 50m';
  }
  const totalMins = Math.round(hoursFloat * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (mediaType === 'series') {
    return `${h}h ${m}m total`;
  }
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatViewsMetric(views: number, rank: number, country: string): string {
  if (views >= 1_000_000) {
    return `${(views / 1_000_000).toFixed(1)}M views`;
  }
  if (views > 0) {
    return `${Math.round(views / 1000)}K views`;
  }
  return `#${rank} in ${country}`;
}

async function buildWeeklyTop10(scope: string): Promise<CatalogResponse> {
  const { rows, latestWeek } = await fetchTudumGlobalTsv();
  const sources: GroundingSource[] = [
    {
      title: 'Netflix Tudum Official Top 10',
      url:
        scope === 'Global'
          ? 'https://www.netflix.com/tudum/top10'
          : `https://www.netflix.com/tudum/top10/${countryToTudumSlug(scope)}`,
    },
  ];

  interface SeedRow {
    rank: number;
    title: string;
    seasonTitle?: string;
    mediaType: 'movie' | 'series';
    views: number;
    runtimeHours: number;
    weeks: number;
  }

  let seeds: SeedRow[] = [];

  if (scope === 'Global') {
    const weekRows = rows.filter((r) => r.week === latestWeek);
    const movies = weekRows
      .filter((r) => r.category === 'Films (English)')
      .slice(0, 10)
      .map((r) => ({
        rank: r.weeklyRank,
        title: r.showTitle,
        mediaType: 'movie' as const,
        views: r.weeklyViews,
        runtimeHours: r.runtimeHours,
        weeks: r.cumulativeWeeks,
      }));
    const series = weekRows
      .filter((r) => r.category === 'TV (English)')
      .slice(0, 10)
      .map((r) => ({
        rank: r.weeklyRank,
        title: r.seasonTitle || r.showTitle,
        seasonTitle: r.seasonTitle,
        mediaType: 'series' as const,
        views: r.weeklyViews,
        runtimeHours: r.runtimeHours,
        weeks: r.cumulativeWeeks,
      }));
    seeds = [...movies, ...series];
  } else {
    const [films, tv] = await Promise.all([
      fetchTudumCountryPage(scope, 'films'),
      fetchTudumCountryPage(scope, 'tv'),
    ]);
    seeds = [
      ...films.map((f) => ({
        rank: f.rank,
        title: f.title,
        mediaType: 'movie' as const,
        views: 0,
        runtimeHours: 0,
        weeks: f.weeks,
      })),
      ...tv.map((t) => ({
        rank: t.rank,
        title: t.title,
        mediaType: 'series' as const,
        views: 0,
        runtimeHours: 0,
        weeks: t.weeks,
      })),
    ];
  }

  // Fallback to Global if a regional page returned empty
  if (seeds.length === 0) {
    const weekRows = rows.filter((r) => r.week === latestWeek);
    seeds = [
      ...weekRows.filter((r) => r.category === 'Films (English)').slice(0, 10).map((r) => ({
        rank: r.weeklyRank,
        title: r.showTitle,
        mediaType: 'movie' as const,
        views: r.weeklyViews,
        runtimeHours: r.runtimeHours,
        weeks: r.cumulativeWeeks,
      })),
      ...weekRows.filter((r) => r.category === 'TV (English)').slice(0, 10).map((r) => ({
        rank: r.weeklyRank,
        title: r.seasonTitle || r.showTitle,
        mediaType: 'series' as const,
        views: r.weeklyViews,
        runtimeHours: r.runtimeHours,
        weeks: r.cumulativeWeeks,
      })),
    ];
  }

  // Enrich with Gemini editorial summaries, ratings, cast, genres, release dates (1 call)
  const titleList = seeds.map((s) => `${s.mediaType.toUpperCase()} #${s.rank}: ${s.title}`).join('\n');
  const enrichedMap = new Map<
    string,
    {
      logline?: string;
      fullStory?: string;
      genres?: string[];
      cast?: string[];
      directorOrCreator?: string;
      maturityRating?: string;
      rating?: string;
      releaseDateISO?: string;
      releaseLabel?: string;
    }
  >();

  const aiResult = await generateEditorialJson<{
    items?: Array<{
      title: string;
      logline?: string;
      fullStory?: string;
      genres?: string[];
      cast?: string[];
      directorOrCreator?: string;
      maturityRating?: string;
      rating?: string;
      releaseDateISO?: string;
      releaseLabel?: string;
    }>;
  }>(
    `For these official Netflix Top 10 titles (${scope}, week ${latestWeek}):\n${titleList}\n\nReturn JSON { "items": [ { "title": "exact title", "logline": "1 crisp sentence", "fullStory": "2 concise sentences", "genres": ["Genre1", "Genre2"], "cast": ["Actor 1", "Actor 2"], "maturityRating": "TV-MA or PG-13 or R", "rating": "7.8 / 10 IMDb", "releaseDateISO": "YYYY-MM-DD", "releaseLabel": "Released MMM YYYY" } ] }.`,
    'You are a cinema database editor. Return strictly valid compact JSON matching the exact input titles.'
  );

  if (Array.isArray(aiResult?.items)) {
    for (const item of aiResult.items) {
      if (item?.title) {
        enrichedMap.set(item.title.toLowerCase().trim(), item);
      }
    }
  }

  // Resolve real posters, TVMaze ratings/release dates, and YouTube trailers in parallel batches
  const entries: TitleEntry[] = await Promise.all(
    seeds.map(async (seed) => {
      const cleanName = seed.title.replace(/: Season \d+|: Limited Series/i, '').trim();
      const media = await resolveMediaForTitle(cleanName, seed.mediaType);
      const aiMeta = enrichedMap.get(seed.title.toLowerCase().trim()) || {};

      const runtimeMins =
        seed.runtimeHours > 0
          ? Math.round(seed.runtimeHours * 60)
          : media.runtimeMinutes;

      return {
        id: slugifyId(seed.title, `${seed.mediaType}_${seed.rank}`),
        title: seed.title,
        mediaType: seed.mediaType,
        rank: seed.rank,
        country: scope,
        releaseDateISO: media.premiered || aiMeta.releaseDateISO || latestWeek,
        releaseLabel:
          aiMeta.releaseLabel ||
          (media.premiered ? `Premiered ${media.premiered}` : `Week ${seed.weeks} in Top 10`),
        runtimeLabel: formatRuntimeHours(seed.runtimeHours, seed.mediaType),
        runtimeMinutes: runtimeMins,
        rating: media.rating || aiMeta.rating || 'Netflix Top 10',
        maturityRating: aiMeta.maturityRating || (seed.mediaType === 'series' ? 'TV-MA' : 'PG-13'),
        logline:
          aiMeta.logline ||
          media.summary?.slice(0, 220) ||
          `Ranked #${seed.rank} in Netflix ${scope} Top 10 (${latestWeek}).`,
        fullStory:
          aiMeta.fullStory ||
          media.summary ||
          `Currently trending at #${seed.rank} on Netflix in ${scope} for the week of ${latestWeek}, spending ${seed.weeks} cumulative ${seed.weeks === 1 ? 'week' : 'weeks'} in the Top 10.`,
        cast: Array.isArray(aiMeta.cast) ? aiMeta.cast.slice(0, 4) : [],
        directorOrCreator: aiMeta.directorOrCreator,
        genres:
          media.genres && media.genres.length > 0
            ? media.genres
            : Array.isArray(aiMeta.genres) && aiMeta.genres.length > 0
              ? aiMeta.genres
              : ['Trending'],
        youtubeTrailerId: media.youtubeTrailerId,
        youtubeSearchQuery: `${cleanName} Netflix official trailer`,
        thumbnailUrl: media.thumbnailUrl,
        posterUrl: media.posterUrl,
        viewsMetric: formatViewsMetric(seed.views, seed.rank, scope),
        weeksInTop10: seed.weeks,
      };
    })
  );

  const now = Date.now();
  return {
    snapshotId: makeSnapshotId('weekly-top10', scope),
    section: 'weekly-top10',
    scope,
    items: entries,
    sources,
    updatedAtISO: new Date(now).toISOString(),
    nextRefreshAtISO: new Date(now + SECTION_TTL_MINUTES['weekly-top10'] * 60_000).toISOString(),
    ttlMinutes: SECTION_TTL_MINUTES['weekly-top10'],
    fromCache: false,
  };
}

async function buildYearlyTop10(yearStr: string): Promise<CatalogResponse> {
  const yearNum = Number(yearStr) || 2026;
  const { rows } = await fetchTudumGlobalTsv();
  const sources: GroundingSource[] = [
    {
      title: `Netflix Tudum ${yearStr} Annual Top 10 Data`,
      url: 'https://www.netflix.com/tudum/top10',
    },
  ];

  const yearRows = rows.filter((r) => r.week.startsWith(`${yearStr}-`));

  interface YearAgg {
    title: string;
    mediaType: 'movie' | 'series';
    totalViews: number;
    totalHours: number;
    maxWeeks: number;
    runtimeHours: number;
    latestWeek: string;
  }

  let topMovies: YearAgg[] = [];
  let topSeries: YearAgg[] = [];

  if (yearRows.length > 0) {
    const movieMap = new Map<string, YearAgg>();
    const seriesMap = new Map<string, YearAgg>();

    for (const r of yearRows) {
      const isMovie = r.category.startsWith('Films');
      const target = isMovie ? movieMap : seriesMap;
      const keyTitle = isMovie ? r.showTitle : r.seasonTitle || r.showTitle;
      const existing = target.get(keyTitle);
      if (existing) {
        existing.totalViews += r.weeklyViews;
        existing.totalHours += r.weeklyHoursViewed;
        existing.maxWeeks = Math.max(existing.maxWeeks, r.cumulativeWeeks);
        if (r.week > existing.latestWeek) existing.latestWeek = r.week;
      } else {
        target.set(keyTitle, {
          title: keyTitle,
          mediaType: isMovie ? 'movie' : 'series',
          totalViews: r.weeklyViews,
          totalHours: r.weeklyHoursViewed,
          maxWeeks: r.cumulativeWeeks,
          runtimeHours: r.runtimeHours,
          latestWeek: r.week,
        });
      }
    }

    const score = (a: YearAgg) => (a.totalViews > 0 ? a.totalViews : a.totalHours);
    topMovies = [...movieMap.values()].sort((a, b) => score(b) - score(a)).slice(0, 10);
    topSeries = [...seriesMap.values()].sort((a, b) => score(b) - score(a)).slice(0, 10);
  } else {
    // Year 2020 predates Tudum TSV (launched June 2021)
    const aiYear = await generateEditorialJson<{
      items?: Array<{ title: string; mediaType: 'movie' | 'series'; viewsMetric?: string }>;
    }>(
      `List the Top 10 biggest Netflix Original Movies and Top 10 biggest Netflix Series of the year ${yearStr}. Return JSON { "items": [ { "title": "...", "mediaType": "movie" | "series", "viewsMetric": "e.g. 99M households in ${yearStr}" } ] }.`,
      'Return strictly valid JSON.'
    );
    const list = aiYear?.items || [];
    topMovies = list
      .filter((i) => i.mediaType === 'movie')
      .slice(0, 10)
      .map((i) => ({
        title: i.title,
        mediaType: 'movie' as const,
        totalViews: 0,
        totalHours: 0,
        maxWeeks: 8,
        runtimeHours: 1.9,
        latestWeek: `${yearStr}-06-15`,
      }));
    topSeries = list
      .filter((i) => i.mediaType === 'series')
      .slice(0, 10)
      .map((i) => ({
        title: i.title,
        mediaType: 'series' as const,
        totalViews: 0,
        totalHours: 0,
        maxWeeks: 10,
        runtimeHours: 8,
        latestWeek: `${yearStr}-06-15`,
      }));
  }

  const combined = [
    ...topMovies.map((m, idx) => ({ ...m, rank: idx + 1 })),
    ...topSeries.map((s, idx) => ({ ...s, rank: idx + 1 })),
  ];

  const titleList = combined.map((c) => `${c.mediaType.toUpperCase()} #${c.rank}: ${c.title}`).join('\n');
  const aiMetaMap = new Map<
    string,
    {
      logline?: string;
      fullStory?: string;
      genres?: string[];
      cast?: string[];
      maturityRating?: string;
      rating?: string;
      releaseDateISO?: string;
    }
  >();

  const aiMeta = await generateEditorialJson<{
    items?: Array<{
      title: string;
      logline?: string;
      fullStory?: string;
      genres?: string[];
      cast?: string[];
      maturityRating?: string;
      rating?: string;
      releaseDateISO?: string;
    }>;
  }>(
    `Provide editorial stories (3-4 sentences each), release dates, genres, cast, and IMDb ratings for these Top Netflix titles of ${yearStr}:\n${titleList}\nReturn JSON { "items": [ { "title": "...", "logline": "1 sentence", "fullStory": "3-4 sentences", "genres": ["..."], "cast": ["..."], "maturityRating": "TV-MA or PG-13", "rating": "e.g. 7.9 / 10 IMDb", "releaseDateISO": "${yearStr}-MM-DD" } ] }.`,
    'Return strictly valid JSON.'
  );

  for (const item of aiMeta?.items || []) {
    if (item?.title) aiMetaMap.set(item.title.toLowerCase().trim(), item);
  }

  const entries: TitleEntry[] = await Promise.all(
    combined.map(async (item) => {
      const cleanName = item.title.replace(/: Season \d+|: Limited Series/i, '').trim();
      const media = await resolveMediaForTitle(cleanName, item.mediaType);
      const meta = aiMetaMap.get(item.title.toLowerCase().trim()) || {};

      const metric =
        item.totalViews >= 1_000_000
          ? `${(item.totalViews / 1_000_000).toFixed(1)}M views in ${yearStr}`
          : item.totalHours >= 1_000_000
            ? `${(item.totalHours / 1_000_000).toFixed(1)}M hrs in ${yearStr}`
            : `#${item.rank} in ${yearStr}`;

      return {
        id: slugifyId(item.title, `${yearStr}_${item.mediaType}_${item.rank}`),
        title: item.title,
        mediaType: item.mediaType,
        rank: item.rank,
        year: yearNum,
        releaseDateISO: media.premiered || meta.releaseDateISO || item.latestWeek,
        releaseLabel: media.premiered ? `Premiered ${media.premiered}` : `Released ${yearStr}`,
        runtimeLabel: formatRuntimeHours(item.runtimeHours, item.mediaType),
        runtimeMinutes: Math.round(item.runtimeHours * 60) || media.runtimeMinutes,
        rating: media.rating || meta.rating || `Top ${yearStr} Hit`,
        maturityRating: meta.maturityRating || (item.mediaType === 'series' ? 'TV-MA' : 'PG-13'),
        logline: meta.logline || media.summary?.slice(0, 220) || `One of Netflix's top ${yearStr} releases.`,
        fullStory:
          meta.fullStory ||
          media.summary ||
          `Ranked #${item.rank} among Netflix's most-watched ${item.mediaType === 'series' ? 'TV series' : 'films'} of ${yearStr}.`,
        cast: Array.isArray(meta.cast) ? meta.cast.slice(0, 4) : [],
        genres: media.genres || meta.genres || ['Drama'],
        youtubeTrailerId: media.youtubeTrailerId,
        youtubeSearchQuery: `${cleanName} Netflix official trailer`,
        thumbnailUrl: media.thumbnailUrl,
        posterUrl: media.posterUrl,
        viewsMetric: metric,
        weeksInTop10: item.maxWeeks,
      };
    })
  );

  const now = Date.now();
  return {
    snapshotId: makeSnapshotId('yearly-top10', yearStr),
    section: 'yearly-top10',
    scope: yearStr,
    items: entries,
    sources,
    updatedAtISO: new Date(now).toISOString(),
    nextRefreshAtISO: new Date(now + SECTION_TTL_MINUTES['yearly-top10'] * 60_000).toISOString(),
    ttlMinutes: SECTION_TTL_MINUTES['yearly-top10'],
    fromCache: false,
  };
}

async function buildReleasesSection(
  section: 'releases-this-week' | 'releases-next-week',
  scope: string
): Promise<CatalogResponse> {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const [{ rows, latestWeek }, rssItems] = await Promise.all([
    fetchTudumGlobalTsv(),
    fetchGoogleNewsRss(
      section === 'releases-this-week'
        ? 'Netflix new movies series releasing this week'
        : 'Netflix upcoming releases next week premiere date trailer',
      10
    ),
  ]);

  // Grab brand-new debuts (cumulativeWeeks === 1) from latest Tudum week
  const freshDebuts = rows
    .filter((r) => r.week === latestWeek && r.cumulativeWeeks <= 2)
    .slice(0, 10)
    .map((r) => `${r.showTitle} (${r.category}, ${formatViewsMetric(r.weeklyViews, r.weeklyRank, scope)})`);

  const rssSummary = rssItems
    .map((r) => `- ${r.title} (${r.source}, ${r.pubDate})`)
    .join('\n');

  const futureWindowPrompt =
    section === 'releases-next-week'
      ? `Today is ${today}. Using these live Netflix news signals and upcoming premieres, curate 8 upcoming Netflix movies and TV series arriving next week and over the next 2–3 weeks (${today} onward).
Every "releaseDateISO" MUST be a future ISO 8601 UTC date after ${today} (e.g. "${new Date(now.getTime() + 5 * 86400_000).toISOString().slice(0, 10)}T08:00:00Z") so live countdown clocks count down accurately.`
      : `Today is ${today}. Using these live Netflix Tudum debuts and entertainment press signals, curate 9 movies and TV series streaming/debuting on Netflix this week for ${scope}.`;

  const aiResponse = await generateEditorialJson<{
    items?: Array<{
      title: string;
      mediaType: 'movie' | 'series';
      releaseDateISO: string;
      releaseLabel: string;
      runtimeLabel: string;
      runtimeMinutes?: number;
      rating?: string;
      maturityRating?: string;
      logline: string;
      fullStory: string;
      editorialNote?: string;
      cast?: string[];
      directorOrCreator?: string;
      genres?: string[];
    }>;
  }>(
    `${futureWindowPrompt}

Live Netflix Tudum Debuts (${latestWeek}):
${freshDebuts.join('\n') || 'N/A'}

Live Entertainment Press Headlines:
${rssSummary || 'N/A'}

Return ONLY valid JSON: { "items": [ { "title": "...", "mediaType": "movie" | "series", "releaseDateISO": "YYYY-MM-DDTHH:MM:SSZ", "releaseLabel": "e.g. Premieres Dec 12 or Streaming Now", "runtimeLabel": "e.g. 2h 02m or 8 Episodes · 48m", "runtimeMinutes": 115, "rating": "e.g. 8.1 / 10 IMDb or Anticipated", "maturityRating": "TV-MA or PG-13 or R", "logline": "1 sharp hook sentence", "fullStory": "3-5 engaging sentences about the plot and production", "editorialNote": "Why it matters", "cast": ["Actor 1", "Actor 2", "Actor 3"], "directorOrCreator": "Name", "genres": ["Genre 1", "Genre 2"] } ] }`,
    'You are the lead film & television editor of a streaming magazine. Output strictly valid JSON.'
  );

  interface ReleaseSeedItem {
    title: string;
    mediaType: 'movie' | 'series';
    releaseDateISO: string;
    releaseLabel: string;
    runtimeLabel: string;
    runtimeMinutes?: number;
    rating?: string;
    maturityRating?: string;
    logline: string;
    fullStory: string;
    editorialNote?: string;
    cast?: string[];
    directorOrCreator?: string;
    genres?: string[];
  }

  const rawItems: ReleaseSeedItem[] = aiResponse?.items || [];
  const rssFallbackUpcoming: ReleaseSeedItem[] =
    section === 'releases-next-week' && rssItems.length > 0
      ? rssItems.slice(0, 8).map((r, idx) => {
          const quotedMatch = r.title.match(/[‘'“"]([^’'”"]{3,60})[’'”"]/);
          const cleanTitle = quotedMatch
            ? quotedMatch[1].trim()
            : r.title.replace(/\s+-\s+[^-]+$/, '').replace(/^(Netflix.?s|What.?s)\s+/i, '').slice(0, 65).trim();
          const isSeries = /season|series|episodes|show|anime/i.test(r.title);
          const futureDate = new Date(now.getTime() + (idx + 2) * 86400_000);
          return {
            title: cleanTitle || `Netflix Premiere #${idx + 1}`,
            mediaType: isSeries ? 'series' : 'movie',
            releaseDateISO: futureDate.toISOString(),
            releaseLabel: `Premieres ${futureDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
            runtimeLabel: isSeries ? 'New Season' : 'Feature Film',
            runtimeMinutes: isSeries ? 48 : 110,
            rating: 'Anticipated',
            maturityRating: 'TV-MA',
            logline: r.title.replace(/\s+-\s+[^-]+$/, ''),
            fullStory: `${r.title}. Reported by ${r.source} (${r.pubDate}).`,
            cast: [],
            genres: [isSeries ? 'Series Premiere' : 'Upcoming Film'],
          };
        })
      : [];

  const fallbackList: ReleaseSeedItem[] =
    rawItems.length > 0
      ? rawItems
      : rssFallbackUpcoming.length > 0
        ? rssFallbackUpcoming
        : rows
            .filter((r) => r.week === latestWeek)
            .slice(0, 8)
            .map((r, idx) => ({
              title: r.seasonTitle || r.showTitle,
              mediaType: r.category.startsWith('Films') ? 'movie' : 'series',
              releaseDateISO:
                section === 'releases-next-week'
                  ? new Date(now.getTime() + (idx + 2) * 86400_000).toISOString()
                  : latestWeek,
              releaseLabel:
                section === 'releases-next-week'
                  ? `Premieres in ${idx + 2} days`
                  : `Week ${r.cumulativeWeeks} on Netflix`,
              runtimeLabel: formatRuntimeHours(r.runtimeHours, r.category.startsWith('Films') ? 'movie' : 'series'),
              runtimeMinutes: Math.round(r.runtimeHours * 60) || 105,
              rating: `#${r.weeklyRank} Global`,
              maturityRating: r.category.startsWith('Films') ? 'PG-13' : 'TV-MA',
              logline: `Streaming on Netflix (${formatViewsMetric(r.weeklyViews, r.weeklyRank, scope)}).`,
              fullStory: `Featured in Netflix's official global chart for the week of ${latestWeek}.`,
              cast: [],
              genres: ['Drama'],
            }));

  const entries: TitleEntry[] = await Promise.all(
    fallbackList.map(async (item, idx) => {
      const cleanName = item.title.replace(/: Season \d+|: Limited Series/i, '').trim();
      const media = await resolveMediaForTitle(cleanName, item.mediaType);

      let releaseISO = item.releaseDateISO || today;
      if (section === 'releases-next-week') {
        const parsedMs = Date.parse(releaseISO);
        if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
          releaseISO = new Date(Date.now() + (idx + 2) * 86400_000).toISOString();
        }
      }

      return {
        id: slugifyId(item.title, `${section}_${idx + 1}`),
        title: item.title,
        mediaType: item.mediaType,
        country: scope,
        releaseDateISO: releaseISO,
        releaseLabel: item.releaseLabel || releaseISO.slice(0, 10),
        runtimeLabel: item.runtimeLabel || 'Feature',
        runtimeMinutes: item.runtimeMinutes || media.runtimeMinutes,
        rating: media.rating || item.rating || 'Streaming Highlight',
        maturityRating: item.maturityRating || 'TV-MA',
        logline: item.logline || media.summary?.slice(0, 220) || 'Streaming on Netflix.',
        fullStory: item.fullStory || media.summary || item.logline || 'Streaming on Netflix.',
        editorialNote: item.editorialNote,
        cast: Array.isArray(item.cast) ? item.cast.slice(0, 4) : [],
        directorOrCreator: item.directorOrCreator,
        genres:
          media.genres && media.genres.length > 0
            ? media.genres
            : Array.isArray(item.genres) && item.genres.length > 0
              ? item.genres
              : ['Drama'],
        youtubeTrailerId: media.youtubeTrailerId,
        youtubeSearchQuery: `${cleanName} Netflix official trailer`,
        thumbnailUrl: media.thumbnailUrl,
        posterUrl: media.posterUrl,
      };
    })
  );

  const sources: GroundingSource[] = [
    { title: 'Netflix Tudum Charts', url: 'https://www.netflix.com/tudum/top10' },
    ...rssItems.slice(0, 4).map((r) => ({ title: r.source, url: r.link })),
  ];

  const nowMs = Date.now();
  return {
    snapshotId: makeSnapshotId(section, scope),
    section,
    scope,
    items: entries,
    sources,
    updatedAtISO: new Date(nowMs).toISOString(),
    nextRefreshAtISO: new Date(nowMs + SECTION_TTL_MINUTES[section] * 60_000).toISOString(),
    ttlMinutes: SECTION_TTL_MINUTES[section],
    fromCache: false,
  };
}

function extractSubjectTitle(headline: string): string {
  const withoutSource = headline.replace(/\s+[-–|]\s+[^-–|]{2,45}$/, '').trim();
  const beforeColon = withoutSource.split(':')[0].trim();

  const candidate =
    beforeColon.length >= 4 && !/^(watch|exclusive|first look|new|breaking)\b/i.test(beforeColon)
      ? beforeColon
      : withoutSource;

  const cleaned = candidate
    .replace(
      /\s+(?:will return|returns|has been|is now|makes history(?:\s+with)?|gets|sets|announces|drops|reveals|shares|renewed|canceled|cancelled|season\s+\d+|part\s+\d+|release date|trailer|teaser|first look|cast|sets premiere|gets renewal|coming to netflix|review|ending explained)\b.*$/i,
      ''
    )
    .replace(/:\s*(?:Season|Part|Chapter|Volume)\s+\d+.*$/i, '')
    .replace(/^[‘'“"]+|[’'"”"]+$/g, '')
    .trim();

  if (cleaned.length >= 3) return cleaned.slice(0, 75);

  const quoted = withoutSource.match(/[‘'“"]([^’'"”]{3,60})[’'"”"]/);
  if (quoted?.[1]) return quoted[1].trim().slice(0, 75);

  return withoutSource.slice(0, 75);
}

function inferNewsMediaType(headline: string): MediaType {
  return /\b(season|series|episode|episodes|showrunner|limited series|renewed|renewal|spin-off|spinoff)\b/i.test(
    headline
  )
    ? 'series'
    : 'movie';
}

function buildRichNewsFallback(params: {
  headline: string;
  subjectTitle: string;
  kicker: string;
  sourceName: string;
  pubDate: string;
  mediaType: MediaType;
  media: MediaEnrichment;
}): { summary: string; body: string } {
  const { headline, subjectTitle, kicker, sourceName, pubDate, mediaType, media } = params;
  const formatLabel = mediaType === 'series' ? 'Netflix series' : 'Netflix film';
  const genreText =
    media.genres && media.genres.length > 0 ? media.genres.join(', ') : 'Drama & Suspense';
  const isRenewal = /\b(return|renew|season\s*\d+|sequel|part\s*\d+)\b/i.test(headline);
  const isPremiere = /\b(release|premiere|date|coming|arrives|debut|trailer|teaser)\b/i.test(headline);

  const synopsisSentence = media.summary
    ? media.summary
    : `${subjectTitle} is a featured ${formatLabel} spanning ${genreText.toLowerCase()}, drawing strong viewer conversation across global streaming circles.`;

  const summary = isRenewal
    ? `${sourceName} reports major continuation news for ${subjectTitle}, confirming what comes next for the ${formatLabel}. ${synopsisSentence.slice(0, 175)}`
    : isPremiere
      ? `${sourceName} shared new release and preview details for ${subjectTitle}. ${synopsisSentence.slice(0, 175)}`
      : `Published by ${sourceName} (${pubDate}), this ${kicker.toLowerCase()} dispatch highlights the latest update on ${subjectTitle}. ${synopsisSentence.slice(0, 165)}`;

  const p1 = `${headline} — ${sourceName} reported on ${pubDate} that ${subjectTitle} is making fresh headlines across the streaming landscape. ${
    isRenewal
      ? `For viewers who followed its debut run closely, the renewal confirmation signals Netflix's continued investment in character-driven ${genreText.toLowerCase()} storytelling and opens the door for deeper narrative arcs in the upcoming chapter.`
      : isPremiere
        ? `With anticipation building ahead of release, the update clarifies key timing and creative direction for viewers planning their upcoming Netflix watch schedule.`
        : `The announcement arrives at a moment of heightened audience engagement on Netflix, adding new momentum to discussions among fans and critics alike.`
  }`;

  const p2 = `About ${subjectTitle}: ${synopsisSentence}${
    media.premiered || media.rating || media.runtimeMinutes
      ? ` Known catalog details place the ${formatLabel} within ${genreText}${
          media.premiered ? `, originally debuting ${media.premiered}` : ''
        }${media.rating ? ` with a notable audience score of ${media.rating}` : ''}${
          media.runtimeMinutes ? ` and ${media.runtimeMinutes}-minute pacing` : ''
        }.`
      : ''
  }`;

  const p3 = `Editorial Context & What to Watch Next: ${
    isRenewal
      ? `Returning installments on Netflix typically expand both ensemble dynamics and unresolved central mysteries while preserving the tonal hooks that made the first run stand out. While production and premiere dates are finalized, readers can queue ${subjectTitle} in their personal CinePulse Watchlist, revisit official trailers, and join spoiler-tagged community forum threads to debate theories on where the story heads next.`
      : `Whether you are catching up before the next release window or tracking weekly chart movements, exploring ${subjectTitle}'s dedicated CinePulse title guide gives you full synopsis details, verified YouTube trailers, release timing, and six curated follow-up recommendations.`
  }`;

  return {
    summary: summary.slice(0, 320),
    body: [p1, p2, p3].join('\n\n'),
  };
}

async function buildNewsFeed(): Promise<CatalogResponse> {
  const rssItems = await fetchGoogleNewsRss('Netflix series movie trailer premiere renewal Tudum', 8);

  const preResolved = await Promise.all(
    rssItems.slice(0, 7).map(async (r) => {
      const subjectTitle = extractSubjectTitle(r.title);
      const mediaType = inferNewsMediaType(r.title);
      const media = await resolveMediaForTitle(subjectTitle, mediaType);
      return { r, subjectTitle, mediaType, media };
    })
  );

  const rssContext = preResolved
    .map(
      ({ r, subjectTitle, media }, i) =>
        `${i + 1}. Headline: "${r.title}" | Subject: "${subjectTitle}" | Source: ${r.source} (${r.pubDate}) | URL: ${r.link}${
          media.summary ? ` | Known Synopsis: ${media.summary.slice(0, 200)}` : ''
        }`
    )
    .join('\n');

  const aiNews = await generateEditorialJson<{
    items?: Array<{
      headline: string;
      kicker: string;
      summary: string;
      body: string;
      publishedAt: string;
      sourceName: string;
      sourceUrl: string;
      relatedTitle: string;
      readTimeMinutes: number;
    }>;
  }>(
    `Turn these 7 live Netflix entertainment news dispatches into detailed, publication-grade magazine articles using BOTH the headline details and the Known Synopsis provided for each title:\n${rssContext}\n\nReturn ONLY valid JSON: { "items": [ { "headline": "...", "kicker": "Casting | Renewal | Premiere Date | Charts | Trailer", "summary": "2-3 informative sentences explaining both the news update and what the movie/series is about", "body": "3-4 full editorial paragraphs (at least 300 words total, separated by \\n\\n) covering the announcement, the show/movie premise and cast context, and what viewers should expect next", "publishedAt": "YYYY-MM-DD", "sourceName": "...", "sourceUrl": "original URL", "relatedTitle": "Clean Movie or Series Name", "readTimeMinutes": 4 } ] }.`,
    'You are a senior entertainment journalist writing informative streaming articles. Output strictly valid JSON grounded in the provided headlines and synopses.'
  );

  const articles: NewsArticle[] = preResolved.map(({ r, subjectTitle, mediaType, media }, idx) => {
    const aiItem = aiNews?.items?.[idx];
    const headline = (aiItem?.headline || r.title).slice(0, 180);
    const cleanRelated = extractSubjectTitle(aiItem?.relatedTitle || subjectTitle);
    const fallback = buildRichNewsFallback({
      headline,
      subjectTitle: cleanRelated,
      kicker: aiItem?.kicker || 'Netflix Dispatch',
      sourceName: aiItem?.sourceName || r.source,
      pubDate: aiItem?.publishedAt || r.pubDate,
      mediaType,
      media,
    });

    const rawBody = (aiItem?.body || '').trim();
    const finalBody = rawBody.length >= 420 ? rawBody.slice(0, 8000) : fallback.body;
    const rawSummary = (aiItem?.summary || '').trim();
    const finalSummary = rawSummary.length >= 90 ? rawSummary.slice(0, 320) : fallback.summary;
    const wordCount = finalBody.split(/\s+/).filter(Boolean).length;

    return {
      id: slugifyId(headline, `news_${idx + 1}`),
      headline,
      kicker: (aiItem?.kicker || 'Netflix Dispatch').slice(0, 48),
      summary: finalSummary,
      body: finalBody,
      publishedAt: aiItem?.publishedAt || r.pubDate || new Date().toISOString().slice(0, 10),
      sourceName: aiItem?.sourceName || r.source || 'Entertainment Press',
      sourceUrl: sanitizeHttpUrl(aiItem?.sourceUrl) || r.link || 'https://www.netflix.com/tudum',
      relatedTitle: cleanRelated,
      mediaType,
      youtubeTrailerId: media.youtubeTrailerId,
      thumbnailUrl: media.thumbnailUrl || media.posterUrl,
      posterUrl: media.posterUrl,
      readTimeMinutes: Math.max(3, Math.ceil(wordCount / 180)),
    };
  });

  const nowMs = Date.now();
  return {
    snapshotId: makeSnapshotId('news-feed', 'Global'),
    section: 'news-feed',
    scope: 'Global',
    items: articles,
    sources: rssItems.slice(0, 5).map((r) => ({ title: r.source, url: r.link })),
    updatedAtISO: new Date(nowMs).toISOString(),
    nextRefreshAtISO: new Date(nowMs + SECTION_TTL_MINUTES['news-feed'] * 60_000).toISOString(),
    ttlMinutes: SECTION_TTL_MINUTES['news-feed'],
    fromCache: false,
  };
}

async function syncSectionFromInternet(section: SyncSection, scope: string): Promise<CatalogResponse> {
  const snapshotId = makeSnapshotId(section, scope);
  const existingPromise = inFlightSyncs.get(snapshotId);
  if (existingPromise) return existingPromise;

  const syncPromise = (async (): Promise<CatalogResponse> => {
    let snapshot: CatalogResponse;
    if (section === 'weekly-top10') {
      snapshot = await buildWeeklyTop10(scope);
    } else if (section === 'yearly-top10') {
      snapshot = await buildYearlyTop10(scope);
    } else if (section === 'news-feed') {
      snapshot = await buildNewsFeed();
    } else {
      snapshot = await buildReleasesSection(section, scope);
    }
    catalogCache.set(snapshotId, snapshot);
    return snapshot;
  })();

  inFlightSyncs.set(snapshotId, syncPromise);
  try {
    return await syncPromise;
  } finally {
    inFlightSyncs.delete(snapshotId);
  }
}

async function generateRecommendations(reqBody: RecommendationRequest) {
  const mood = String(reqBody.mood || 'Edge-of-Seat Thriller').slice(0, 80);
  const maxRuntime =
    reqBody.maxRuntime === 'short'
      ? 'under 95 minutes'
      : reqBody.maxRuntime === 'feature'
        ? 'around 95 to 140 minutes'
        : 'a binge-worthy multi-episode series';
  const formatDesc =
    reqBody.format === 'movie'
      ? 'movies only'
      : reqBody.format === 'series'
        ? 'TV series only'
        : 'movies or TV series';
  const country = sanitizeScope(reqBody.country, 'Global');

  const { rows, latestWeek } = await fetchTudumGlobalTsv().catch(() => ({
    rows: [] as TudumGlobalRow[],
    latestWeek: new Date().toISOString().slice(0, 10),
  }));
  const currentCatalog = rows
    .filter((r) => r.week === latestWeek)
    .slice(0, 30)
    .map((r) => `${r.showTitle} (${r.category})`)
    .join(', ');

  const aiResult = await generateEditorialJson<{
    items?: Array<{
      title: string;
      mediaType: 'movie' | 'series';
      releaseDateISO?: string;
      releaseLabel?: string;
      runtimeLabel?: string;
      runtimeMinutes?: number;
      rating?: string;
      maturityRating?: string;
      logline: string;
      fullStory: string;
      matchReason: string;
      cast?: string[];
      genres?: string[];
    }>;
  }>(
    `Recommend 4 real acclaimed Netflix titles streaming in ${country} matching:
- Mood: "${mood}"
- Format: ${formatDesc}
- Runtime: ${maxRuntime}
Current global Netflix catalog highlights include: ${currentCatalog || 'Netflix Originals'}.

Return ONLY valid JSON: { "items": [ { "title": "...", "mediaType": "movie" | "series", "releaseDateISO": "YYYY-MM-DD", "releaseLabel": "Released YYYY", "runtimeLabel": "e.g. 1h 48m or 8 Episodes", "runtimeMinutes": 108, "rating": "e.g. 8.0 / 10 IMDb", "maturityRating": "TV-MA or PG-13", "logline": "...", "fullStory": "2 paragraphs", "matchReason": "1-2 sentences explaining why it fits ${mood} and ${maxRuntime}", "cast": ["..."], "genres": ["..."] } ] }.`,
    'You are a film critic and streaming curator. Output strictly valid JSON.'
  );

  const fallbackFromTudum = rows
    .filter((r) => {
      if (r.week !== latestWeek) return false;
      const isMovie = r.category.startsWith('Films');
      if (reqBody.format === 'movie' && !isMovie) return false;
      if (reqBody.format === 'series' && isMovie) return false;
      if (reqBody.maxRuntime === 'binge' && isMovie) return false;
      if (reqBody.maxRuntime === 'short' && r.runtimeHours > 1.75) return false;
      return true;
    })
    .slice(0, 4)
    .map((r) => ({
      title: r.seasonTitle || r.showTitle,
      mediaType: (r.category.startsWith('Films') ? 'movie' : 'series') as 'movie' | 'series',
      releaseDateISO: latestWeek,
      releaseLabel: `Charted ${latestWeek}`,
      runtimeLabel: formatRuntimeHours(r.runtimeHours, r.category.startsWith('Films') ? 'movie' : 'series'),
      runtimeMinutes: Math.round(r.runtimeHours * 60) || 105,
      rating: `#${r.weeklyRank} Global`,
      maturityRating: r.category.startsWith('Films') ? 'PG-13' : 'TV-MA',
      logline: `Currently #${r.weeklyRank} in Netflix Global Top 10 (${formatViewsMetric(r.weeklyViews, r.weeklyRank, country)}).`,
      fullStory: `Streaming now on Netflix and ranked #${r.weeklyRank} worldwide for the week of ${latestWeek}.`,
      matchReason: `Selected from live Netflix ${country} Top 10 charts matching your ${mood} and runtime preference.`,
      cast: [] as string[],
      genres: ['Trending'],
    }));

  const rawRecs = aiResult?.items && aiResult.items.length > 0 ? aiResult.items : fallbackFromTudum;

  if (rawRecs.length === 0) {
    throw new Error('Recommender could not find matching titles right now. Please retry shortly.');
  }

  const items: TitleEntry[] = await Promise.all(
    rawRecs.slice(0, 4).map(async (item, idx) => {
      const cleanName = item.title.replace(/: Season \d+|: Limited Series/i, '').trim();
      const media = await resolveMediaForTitle(cleanName, item.mediaType);
      return {
        id: slugifyId(item.title, `rec_${idx + 1}`),
        title: item.title,
        mediaType: item.mediaType,
        country,
        releaseDateISO: media.premiered || item.releaseDateISO || new Date().toISOString().slice(0, 10),
        releaseLabel: item.releaseLabel || (media.premiered ? `Premiered ${media.premiered}` : 'Streaming on Netflix'),
        runtimeLabel: item.runtimeLabel || 'Feature',
        runtimeMinutes: item.runtimeMinutes || media.runtimeMinutes,
        rating: media.rating || item.rating || 'Recommended',
        maturityRating: item.maturityRating || 'TV-MA',
        logline: item.logline,
        fullStory: item.fullStory || media.summary || item.logline,
        matchReason: item.matchReason,
        cast: Array.isArray(item.cast) ? item.cast.slice(0, 4) : [],
        genres: media.genres || item.genres || ['Drama'],
        youtubeTrailerId: media.youtubeTrailerId,
        youtubeSearchQuery: `${cleanName} Netflix official trailer`,
        thumbnailUrl: media.thumbnailUrl,
        posterUrl: media.posterUrl,
      };
    })
  );

  return {
    items,
    sources: [{ title: 'Netflix Tudum', url: 'https://www.netflix.com/tudum/top10' }],
    generatedAtISO: new Date().toISOString(),
  };
}

const newsArticleCache = new Map<string, DeepNewsArticle>();

function titleFromSlug(slug: string): string {
  const stripped = slug
    .replace(
      /_(releases-?this-?week|releases-?next-?week|weekly-?top10|yearly-?top10|news-?feed|rec|rel|news|movie|series)(?:_[a-z0-9_]+)?$/i,
      ''
    )
    .replace(/_(2020|2021|2022|2023|2024|2025|2026)_(movie|series)_\d+$/i, '')
    .replace(/_(movie|series)_rel_\d+$/i, '')
    .replace(/_(movie|series)_\d+$/i, '')
    .replace(/_\d+$/, '');
  return stripped
    .split(/[_-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .trim();
}

function findCachedTitleByIdOrName(idOrSlug: string, fallbackTitle?: string): TitleEntry | null {
  const targetSlug = idOrSlug.toLowerCase().trim();
  const targetTitle = (fallbackTitle || '').toLowerCase().trim();

  for (const snapshot of catalogCache.values()) {
    if (snapshot.section === 'news-feed') continue;
    for (const item of snapshot.items as TitleEntry[]) {
      if (targetSlug && item.id.toLowerCase() === targetSlug) return item;
      if (targetTitle && item.title.toLowerCase().trim() === targetTitle) return item;
    }
  }
  return null;
}

async function buildDeepTitleArticle(
  seedInput: Partial<TitleEntry> & { id?: string; title?: string; mediaType?: MediaType }
): Promise<DeepTitleArticle> {
  const idRaw = (seedInput.id || '').trim();
  const cachedMatch = idRaw ? findCachedTitleByIdOrName(idRaw, seedInput.title) : null;

  const titleText =
    (seedInput.title && seedInput.title.trim()) ||
    cachedMatch?.title ||
    (idRaw ? titleFromSlug(idRaw) : '') ||
    'Netflix Feature';

  const mediaType: MediaType =
    seedInput.mediaType || cachedMatch?.mediaType || 'movie';

  const cacheKey = `${mediaType}:${slugifyId(titleText)}`;
  const cachedArticle = articleCache.get(cacheKey);
  if (
    cachedArticle &&
    Date.now() - Date.parse(cachedArticle.generatedAtISO) < 6 * 3600_000
  ) {
    return cachedArticle;
  }

  const cleanName = titleText.replace(/: Season \d+|: Limited Series/i, '').trim();
  const [media, pressItems, tudumData] = await Promise.all([
    resolveMediaForTitle(cleanName, mediaType),
    fetchGoogleNewsRss(`${cleanName} Netflix review story`, 4),
    fetchTudumGlobalTsv().catch(() => ({
      rows: [] as TudumGlobalRow[],
      latestWeek: new Date().toISOString().slice(0, 10),
    })),
  ]);

  const baseEntry: TitleEntry = {
    id: idRaw || cachedMatch?.id || slugifyId(titleText),
    title: titleText,
    mediaType,
    rank: seedInput.rank ?? cachedMatch?.rank,
    year: seedInput.year ?? cachedMatch?.year,
    country: seedInput.country ?? cachedMatch?.country ?? 'Global',
    releaseDateISO:
      seedInput.releaseDateISO ||
      cachedMatch?.releaseDateISO ||
      media.premiered ||
      tudumData.latestWeek,
    releaseLabel:
      seedInput.releaseLabel ||
      cachedMatch?.releaseLabel ||
      (media.premiered ? `Premiered ${media.premiered}` : 'Streaming on Netflix'),
    runtimeLabel:
      seedInput.runtimeLabel ||
      cachedMatch?.runtimeLabel ||
      (media.runtimeMinutes ? `${media.runtimeMinutes}m` : mediaType === 'series' ? 'Full Season' : 'Feature Film'),
    runtimeMinutes:
      seedInput.runtimeMinutes ?? cachedMatch?.runtimeMinutes ?? media.runtimeMinutes,
    rating:
      seedInput.rating && seedInput.rating !== 'Netflix Top 10'
        ? seedInput.rating
        : media.rating || cachedMatch?.rating || 'Featured Selection',
    maturityRating:
      seedInput.maturityRating ||
      cachedMatch?.maturityRating ||
      (mediaType === 'series' ? 'TV-MA' : 'PG-13'),
    logline:
      seedInput.logline ||
      cachedMatch?.logline ||
      media.summary?.slice(0, 220) ||
      `Explore the full editorial story, trailer, cast profile, and viewer guide for ${titleText}.`,
    fullStory:
      seedInput.fullStory ||
      cachedMatch?.fullStory ||
      media.summary ||
      `${titleText} is featured in our weekly streaming edition.`,
    editorialNote: seedInput.editorialNote || cachedMatch?.editorialNote,
    cast:
      seedInput.cast && seedInput.cast.length > 0
        ? seedInput.cast
        : cachedMatch?.cast || [],
    directorOrCreator: seedInput.directorOrCreator || cachedMatch?.directorOrCreator,
    genres:
      seedInput.genres && seedInput.genres.length > 0
        ? seedInput.genres
        : media.genres || cachedMatch?.genres || ['Drama'],
    youtubeTrailerId:
      seedInput.youtubeTrailerId || cachedMatch?.youtubeTrailerId || media.youtubeTrailerId,
    youtubeSearchQuery:
      seedInput.youtubeSearchQuery ||
      cachedMatch?.youtubeSearchQuery ||
      `${cleanName} Netflix official trailer`,
    thumbnailUrl:
      seedInput.thumbnailUrl || cachedMatch?.thumbnailUrl || media.thumbnailUrl,
    posterUrl:
      seedInput.posterUrl || cachedMatch?.posterUrl || media.posterUrl,
    viewsMetric: seedInput.viewsMetric ?? cachedMatch?.viewsMetric,
    weeksInTop10: seedInput.weeksInTop10 ?? cachedMatch?.weeksInTop10,
  };

  const pressSummary = pressItems
    .map((p) => `- ${p.title} (${p.source}, ${p.pubDate})`)
    .join('\n');

  const aiDeep = await generateEditorialJson<{
    rating?: string;
    maturityRating?: string;
    releaseDateISO?: string;
    releaseLabel?: string;
    runtimeLabel?: string;
    directorOrCreator?: string;
    cast?: string[];
    genres?: string[];
    logline?: string;
    storyOverview?: string;
    critiqueAndCraft?: string;
    audienceAndViewingGuide?: string;
    productionNotes?: string;
    keyTakeaways?: string[];
    similarTitles?: Array<{
      title: string;
      mediaType: 'movie' | 'series';
      releaseDateISO?: string;
      releaseLabel?: string;
      runtimeLabel?: string;
      rating?: string;
      maturityRating?: string;
      logline: string;
      genres?: string[];
      matchReason?: string;
    }>;
  }>(
    `Write a rich, authoritative, publication-grade editorial article and viewing guide for "${titleText}" (${mediaType}) on Netflix.
Known summary/facts:
- Genres: ${baseEntry.genres.join(', ')}
- Runtime: ${baseEntry.runtimeLabel}
- Release: ${baseEntry.releaseLabel} (${baseEntry.releaseDateISO})
- Synopsis snippet: ${baseEntry.fullStory}
${pressSummary ? `Recent press signals:\n${pressSummary}` : ''}

Return strictly valid JSON:
{
  "rating": "e.g. 7.8 / 10 IMDb",
  "maturityRating": "TV-MA or PG-13 or R",
  "releaseDateISO": "YYYY-MM-DD",
  "releaseLabel": "Released MMM DD, YYYY",
  "runtimeLabel": "${baseEntry.runtimeLabel}",
  "directorOrCreator": "Name",
  "cast": ["Actor 1", "Actor 2", "Actor 3", "Actor 4"],
  "genres": ["Genre 1", "Genre 2", "Genre 3"],
  "logline": "1 crisp editorial hook sentence",
  "storyOverview": "3 rich spoiler-free paragraphs detailing the premise, setting, central conflict, and character arcs (4-5 sentences per paragraph, separated by double newlines).",
  "critiqueAndCraft": "2 thoughtful paragraphs analyzing pacing, direction or showrunning, visual style, cinematography, and standout performances.",
  "audienceAndViewingGuide": "2 helpful paragraphs explaining who will enjoy this most, what mood it fits, watch-time commitment, and spoiler-free content advisory context.",
  "productionNotes": "1-2 paragraphs covering production background, streaming release reception, and cultural context.",
  "keyTakeaways": ["4 concise editorial bullet takeaways about tone, pace, performances, and rewatch value"],
  "similarTitles": [
    {
      "title": "Real movie or series streaming on Netflix",
      "mediaType": "movie" | "series",
      "releaseDateISO": "YYYY-MM-DD",
      "releaseLabel": "Released YYYY",
      "runtimeLabel": "e.g. 1h 52m or 8 Episodes",
      "rating": "e.g. 7.9 / 10 IMDb",
      "maturityRating": "TV-MA or PG-13",
      "logline": "1 sentence explaining its story and why fans of ${titleText} should watch it next",
      "genres": ["Genre 1", "Genre 2"],
      "matchReason": "1 crisp sentence connecting its tone or theme to ${titleText}"
    }
  ]
}
Include exactly 6 real similarTitles streaming on Netflix.`,
    'You are a senior film and television critic writing long-form editorial guides for a streaming magazine. Output strictly valid JSON with rich, readable prose.'
  );

  const enrichedEntry: TitleEntry = {
    ...baseEntry,
    rating:
      media.rating ||
      aiDeep?.rating ||
      (baseEntry.rating !== 'Featured Selection' ? baseEntry.rating : '8.0 / 10 Critic Pick'),
    maturityRating: aiDeep?.maturityRating || baseEntry.maturityRating,
    releaseDateISO: media.premiered || aiDeep?.releaseDateISO || baseEntry.releaseDateISO,
    releaseLabel: aiDeep?.releaseLabel || baseEntry.releaseLabel,
    runtimeLabel: aiDeep?.runtimeLabel || baseEntry.runtimeLabel,
    directorOrCreator: aiDeep?.directorOrCreator || baseEntry.directorOrCreator,
    cast:
      Array.isArray(aiDeep?.cast) && aiDeep.cast.length > 0
        ? aiDeep.cast.slice(0, 6)
        : baseEntry.cast,
    genres:
      Array.isArray(aiDeep?.genres) && aiDeep.genres.length > 0
        ? aiDeep.genres.slice(0, 4)
        : baseEntry.genres,
    logline: aiDeep?.logline || baseEntry.logline,
    fullStory: aiDeep?.storyOverview || baseEntry.fullStory,
  };

  const pressHeadlineNote =
    pressItems.length > 0
      ? `Recent entertainment coverage—including dispatches such as "${pressItems[0].title}" (${pressItems[0].source})—has spotlighted how ${titleText} connects with international streaming audiences across both weekend debuts and word-of-mouth discovery.`
      : `Across social film circles and weekly chart tracking, ${titleText} has emerged as a prominent talking point in Netflix's current rotation thanks to its distinctive blend of atmosphere and accessible storytelling.`;

  const castNote =
    enrichedEntry.cast && enrichedEntry.cast.length > 0
      ? ` Anchored by performances from ${enrichedEntry.cast.slice(0, 4).join(', ')}, the ensemble brings grounded emotional stakes to every key confrontation.`
      : ` Anchored by a committed ensemble cast, the character work gives weight to every quiet turn and high-pressure exchange.`;

  // Rich long-form prose fallback & minimum-depth guarantee (~750-900 words)
  const fallbackStoryOverview = [
    baseEntry.fullStory,
    `${titleText} anchors its narrative around high-stakes character decisions and atmospheric world-building, establishing clear emotional momentum from the opening sequence. Across its ${enrichedEntry.runtimeLabel} run, the storytelling balances intimate character moments with broader plot turns designed specifically for engaged home-theater viewing.${castNote}`,
    `Without giving away crucial late-act twists, the central conflict escalates as competing loyalties, hidden motives, and external pressures collide. Viewers tuning in on Netflix will find an accessible opening hook paired with layered subplots that unfold steadily rather than relying on manufactured shock value, rewarding close attention across either a focused evening screening or an uninterrupted weekend binge.`,
  ].join('\n\n');

  const fallbackCritique = [
    `Visually and structurally, ${titleText} leans into deliberate pacing and tactile production design that hold up impressively across both living-room 4K televisions and mobile screens. Scenes are framed and edited with clear spatial geography and sharp dialogue rhythms, allowing the central performers room to carry emotional beats rather than rushing mechanically from one plot point to the next.`,
    `Rather than over-explaining every character motivation through exposition, the filmmaking trusts visual cues, environmental framing, and score dynamics to signal shifting allegiances and rising tension within its ${enrichedEntry.genres.slice(0, 2).join(' and ')} framework. Lighting contrast, location texture, and sound mixing work together to sustain immersion well into the final act, giving ${titleText} a cohesive editorial voice that stands apart from disposable algorithmic filler.`,
  ].join('\n\n');

  const fallbackGuide = [
    `This ${mediaType === 'series' ? 'Netflix television series' : 'featured Netflix film'} is best suited for viewers seeking ${enrichedEntry.genres.join(', ').toLowerCase()} storytelling driven by memorable character arcs and steady narrative escalation. Carrying a ${enrichedEntry.maturityRating || 'TV-MA'} classification and a ${enrichedEntry.runtimeLabel} runtime commitment, it pairs strongest with an uninterrupted evening session where subtle foreshadowing and early thematic setups can pay off naturally.`,
    `Fans who appreciate character-first tension, grounded stakes, and distinct tonal identity will find ${titleText} fits seamlessly alongside Netflix's strongest ${mediaType === 'series' ? 'serialized dramas and binge-worthy thrillers' : 'original features and weekend crowd-pleasers'}. Before pressing play, consider queuing the official trailer above to gauge the tonal rhythm, and use the Watchlist control to track your progress or compare notes with fellow viewers in the CinePulse Weekly community forums.`,
  ].join('\n\n');

  const fallbackProduction = [
    `${titleText} (${enrichedEntry.releaseLabel}) arrives on Netflix with strong momentum across global and regional viewing slates${enrichedEntry.viewsMetric ? ` (${enrichedEntry.viewsMetric})` : ''}. ${pressHeadlineNote}`,
    `As streaming audiences increasingly gravitate toward stories that balance immediate entertainment value with replayable craft, ${titleText} demonstrates why curated editorial context—combining verified trailers, release schedules, cast dossiers, and curated follow-up recommendations—remains essential for navigating each week's crowded release calendar.`,
  ].join('\n\n');

  const pickRichSection = (aiText: string | undefined, fallbackText: string, minChars = 320): string => {
    const trimmed = (aiText || '').trim();
    if (trimmed.length >= minChars) return trimmed;
    if (trimmed.length > 40) return `${trimmed}\n\n${fallbackText}`;
    return fallbackText;
  };

  // Build 6 related titles (AI picks or live Tudum catalog fallback)
  const candidateSimilar =
    aiDeep?.similarTitles && aiDeep.similarTitles.length > 0
      ? aiDeep.similarTitles.slice(0, 6)
      : tudumData.rows
          .filter(
            (r) =>
              r.week === tudumData.latestWeek &&
              (r.seasonTitle || r.showTitle).toLowerCase() !== titleText.toLowerCase()
          )
          .slice(0, 6)
          .map((r) => ({
            title: r.seasonTitle || r.showTitle,
            mediaType: (r.category.startsWith('Films') ? 'movie' : 'series') as MediaType,
            releaseDateISO: tudumData.latestWeek,
            releaseLabel: `Charted ${tudumData.latestWeek}`,
            runtimeLabel: formatRuntimeHours(
              r.runtimeHours,
              r.category.startsWith('Films') ? 'movie' : 'series'
            ),
            rating: `#${r.weeklyRank} Global`,
            maturityRating: r.category.startsWith('Films') ? 'PG-13' : 'TV-MA',
            logline: `Trending on Netflix Global Top 10 (${formatViewsMetric(
              r.weeklyViews,
              r.weeklyRank,
              'Global'
            )}).`,
            genres: enrichedEntry.genres.slice(0, 2),
            matchReason: `Trending alongside ${titleText} on this week's Netflix Global slate.`,
          }));

  const relatedTitles: TitleEntry[] = await Promise.all(
    candidateSimilar.map(async (sim, idx) => {
      const simClean = sim.title.replace(/: Season \d+|: Limited Series/i, '').trim();
      const simMedia = await resolveMediaForTitle(simClean, sim.mediaType);
      return {
        id: slugifyId(sim.title, `${sim.mediaType}_rel_${idx + 1}`),
        title: sim.title,
        mediaType: sim.mediaType,
        country: enrichedEntry.country,
        releaseDateISO: simMedia.premiered || sim.releaseDateISO || tudumData.latestWeek,
        releaseLabel:
          sim.releaseLabel ||
          (simMedia.premiered ? `Premiered ${simMedia.premiered}` : 'Streaming on Netflix'),
        runtimeLabel: sim.runtimeLabel || (sim.mediaType === 'series' ? 'Full Season' : 'Feature'),
        runtimeMinutes: simMedia.runtimeMinutes,
        rating: simMedia.rating || sim.rating || 'Recommended',
        maturityRating: sim.maturityRating || (sim.mediaType === 'series' ? 'TV-MA' : 'PG-13'),
        logline: sim.logline || simMedia.summary?.slice(0, 180) || `Recommended next watch after ${titleText}.`,
        fullStory: simMedia.summary || sim.logline || `Recommended follow-up to ${titleText}.`,
        matchReason: sim.matchReason,
        cast: [],
        genres: simMedia.genres || sim.genres || ['Drama'],
        youtubeTrailerId: simMedia.youtubeTrailerId,
        youtubeSearchQuery: `${simClean} Netflix official trailer`,
        thumbnailUrl: simMedia.thumbnailUrl,
        posterUrl: simMedia.posterUrl,
      };
    })
  );

  const sources: GroundingSource[] = [
    { title: 'Netflix Tudum Charts', url: 'https://www.netflix.com/tudum/top10' },
    ...pressItems.slice(0, 3).map((p) => ({ title: p.source, url: p.link })),
  ];

  const article: DeepTitleArticle = {
    titleId: enrichedEntry.id,
    entry: enrichedEntry,
    storyOverview: pickRichSection(aiDeep?.storyOverview, fallbackStoryOverview, 380),
    critiqueAndCraft: pickRichSection(aiDeep?.critiqueAndCraft, fallbackCritique, 320),
    audienceAndViewingGuide: pickRichSection(aiDeep?.audienceAndViewingGuide, fallbackGuide, 320),
    productionNotes: pickRichSection(aiDeep?.productionNotes, fallbackProduction, 240),
    keyTakeaways:
      Array.isArray(aiDeep?.keyTakeaways) && aiDeep.keyTakeaways.length > 0
        ? aiDeep.keyTakeaways.slice(0, 5)
        : [
            `Format & Pacing: ${enrichedEntry.runtimeLabel} (${enrichedEntry.mediaType === 'series' ? 'TV Series' : 'Feature Film'})`,
            `Genres: ${enrichedEntry.genres.join(' · ')}`,
            `Rating & Release: ${enrichedEntry.rating || 'Featured'} · ${enrichedEntry.releaseLabel}`,
            `Best watched with: Viewers seeking ${enrichedEntry.genres[0]?.toLowerCase() || 'character-driven'} streaming stories`,
          ],
    relatedTitles,
    sources,
    generatedAtISO: new Date().toISOString(),
  };

  articleCache.set(cacheKey, article);
  return article;
}

function findCachedNewsArticleById(idOrSlug: string): NewsArticle | null {
  const target = idOrSlug.toLowerCase().trim();
  const newsSnap = catalogCache.get(makeSnapshotId('news-feed', 'Global'));
  if (!newsSnap) return null;
  for (const item of newsSnap.items as NewsArticle[]) {
    if (item.id.toLowerCase() === target) return item;
  }
  return null;
}

async function buildDeepNewsArticle(
  seedInput: Partial<NewsArticle> & { id?: string; headline?: string }
): Promise<DeepNewsArticle> {
  const idRaw = (seedInput.id || '').trim();
  let cachedNewsSnap = catalogCache.get(makeSnapshotId('news-feed', 'Global'));
  if (!cachedNewsSnap) {
    cachedNewsSnap = await syncSectionFromInternet('news-feed', 'Global').catch(() => undefined);
  }

  const cachedMatch = idRaw ? findCachedNewsArticleById(idRaw) : null;
  const headline =
    (seedInput.headline && seedInput.headline.trim()) ||
    cachedMatch?.headline ||
    (idRaw ? titleFromSlug(idRaw) : 'Netflix Streaming Dispatch');

  const cacheKey = slugifyId(headline, idRaw || 'news');
  const existing = newsArticleCache.get(cacheKey);
  if (existing && Date.now() - Date.parse(existing.generatedAtISO) < 3 * 3600_000) {
    return existing;
  }

  const subjectTitle = extractSubjectTitle(
    seedInput.relatedTitle || cachedMatch?.relatedTitle || headline
  );
  const mediaType: MediaType =
    seedInput.mediaType || cachedMatch?.mediaType || inferNewsMediaType(headline);

  const [media, relatedRss] = await Promise.all([
    resolveMediaForTitle(subjectTitle, mediaType),
    fetchGoogleNewsRss(`${subjectTitle} Netflix`, 4),
  ]);

  const baseArticle: NewsArticle = {
    id: idRaw || cachedMatch?.id || slugifyId(headline, 'news_1'),
    headline,
    kicker: seedInput.kicker || cachedMatch?.kicker || 'Netflix Dispatch',
    summary:
      seedInput.summary ||
      cachedMatch?.summary ||
      media.summary?.slice(0, 240) ||
      `Full editorial breakdown and context for ${headline}.`,
    body: seedInput.body || cachedMatch?.body || '',
    publishedAt:
      seedInput.publishedAt ||
      cachedMatch?.publishedAt ||
      new Date().toISOString().slice(0, 10),
    sourceName: seedInput.sourceName || cachedMatch?.sourceName || 'Entertainment Press',
    sourceUrl:
      sanitizeHttpUrl(seedInput.sourceUrl) ||
      cachedMatch?.sourceUrl ||
      relatedRss[0]?.link ||
      'https://www.netflix.com/tudum',
    relatedTitle: subjectTitle,
    mediaType,
    youtubeTrailerId:
      seedInput.youtubeTrailerId || cachedMatch?.youtubeTrailerId || media.youtubeTrailerId,
    thumbnailUrl:
      seedInput.thumbnailUrl ||
      cachedMatch?.thumbnailUrl ||
      media.thumbnailUrl ||
      media.posterUrl,
    posterUrl: seedInput.posterUrl || cachedMatch?.posterUrl || media.posterUrl,
    readTimeMinutes: seedInput.readTimeMinutes || cachedMatch?.readTimeMinutes || 4,
  };

  const pressSignals = relatedRss
    .map((p) => `- ${p.title} (${p.source}, ${p.pubDate})`)
    .join('\n');

  const aiDeep = await generateEditorialJson<{
    storyLead?: string;
    detailedReport?: string;
    backgroundAndContext?: string;
    whatToExpectNext?: string;
    keyTakeaways?: string[];
    cast?: string[];
    genres?: string[];
    releaseLabel?: string;
    runtimeLabel?: string;
    rating?: string;
  }>(
    `Write a thorough, informative, publication-grade entertainment news article about this headline:
Headline: "${baseArticle.headline}"
Featured Title: "${subjectTitle}" (${mediaType})
Source: ${baseArticle.sourceName} (${baseArticle.publishedAt})
Known Show/Movie Synopsis: ${media.summary || baseArticle.summary}
Known Genres: ${(media.genres || ['Drama']).join(', ')}
${pressSignals ? `Related Press Context:\n${pressSignals}` : ''}

Return strictly valid JSON:
{
  "storyLead": "2-3 crisp sentences summarizing the announcement and why it matters to Netflix viewers.",
  "detailedReport": "3 full editorial paragraphs (4-5 sentences each, separated by \\n\\n) breaking down the news, what was announced or reported, and how it connects to ${subjectTitle}.",
  "backgroundAndContext": "2 detailed paragraphs explaining the story, characters, tone, critical reception, and premise of ${subjectTitle} for both returning fans and new viewers.",
  "whatToExpectNext": "2 paragraphs outlining production expectations, potential release window context, and how viewers can track updates or watch similar titles.",
  "keyTakeaways": ["4 crisp bullet highlights about the announcement and the title"],
  "cast": ["Actor 1", "Actor 2", "Actor 3"],
  "genres": ["Genre 1", "Genre 2"],
  "releaseLabel": "e.g. Renewed / Upcoming or Released YYYY",
  "runtimeLabel": "e.g. Multi-Season Series or Feature Film",
  "rating": "e.g. 7.8 / 10 IMDb or Featured Series"
}`,
    'You are a senior streaming entertainment journalist writing long-form newsroom articles. Output strictly valid JSON.'
  );

  const fallbackRich = buildRichNewsFallback({
    headline: baseArticle.headline,
    subjectTitle,
    kicker: baseArticle.kicker,
    sourceName: baseArticle.sourceName,
    pubDate: baseArticle.publishedAt,
    mediaType,
    media,
  });

  const fallbackDetailed = [
    fallbackRich.body,
    relatedRss.length > 0
      ? `Press Coverage Context: Multiple outlets—including ${relatedRss
          .slice(0, 2)
          .map((p) => `${p.source} ("${p.title}")`)
          .join(' and ')}—have tracked developments around ${subjectTitle}. This steady coverage underscores strong audience appetite for the project as Netflix continues balancing original series renewals with fresh weekly film premieres.`
      : `Audience & Platform Momentum: With Netflix's global release slate rotating weekly across more than 190 territories, announcements tied to ${subjectTitle} consistently spark renewed interest in both existing episodes and comparable genre favorites.`,
  ].join('\n\n');

  const fallbackBackground = [
    `Understanding ${subjectTitle}: ${
      media.summary ||
      `${subjectTitle} centers on high-stakes character dynamics and layered dramatic tension tailored for binge-watching audiences on Netflix.`
    } Spanning ${
      (media.genres && media.genres.length > 0 ? media.genres : ['Drama', 'Thriller']).join(', ')
    }, the project pairs grounded character writing with crisp pacing that appeals to viewers looking for substantive evening entertainment.`,
    `For newcomers discovering ${subjectTitle} through today's headline, starting from the beginning offers clear entry hooks, standout ensemble performances, and a strong sense of atmosphere right from the opening chapter.${
      media.premiered ? ` Originally debuting ${media.premiered}, it remains a talking point in weekly streaming guides.` : ''
    }`,
  ].join('\n\n');

  const fallbackExpectNext = [
    `Looking ahead, followers of ${subjectTitle} can expect official casting notes, production milestones, and teaser trailers to roll out progressively via Netflix's press channels and live entertainment feeds. As filming and post-production timelines solidify, verified trailer embeds and release-day countdown clocks will automatically update inside CinePulse Weekly.`,
    `In the meantime, readers can explore the full ${subjectTitle} title guide linked below to watch available trailers, inspect genre and runtime details, save the title to a personal Watchlist, or start a spoiler-protected discussion thread in the Community Forums.`,
  ].join('\n\n');

  const pickSection = (aiVal: string | undefined, fallbackVal: string, minLen = 280) => {
    const t = (aiVal || '').trim();
    if (t.length >= minLen) return t;
    if (t.length > 40) return `${t}\n\n${fallbackVal}`;
    return fallbackVal;
  };

  const storyLead =
    (aiDeep?.storyLead || '').trim().length >= 80
      ? aiDeep!.storyLead!.trim()
      : fallbackRich.summary;
  const detailedReport = pickSection(aiDeep?.detailedReport, fallbackDetailed, 380);
  const backgroundAndContext = pickSection(aiDeep?.backgroundAndContext, fallbackBackground, 320);
  const whatToExpectNext = pickSection(aiDeep?.whatToExpectNext, fallbackExpectNext, 260);

  const combinedWords = [storyLead, detailedReport, backgroundAndContext, whatToExpectNext]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;

  const enrichedArticle: NewsArticle = {
    ...baseArticle,
    summary: storyLead.slice(0, 320),
    body: [detailedReport, backgroundAndContext, whatToExpectNext].join('\n\n'),
    readTimeMinutes: Math.max(3, Math.ceil(combinedWords / 180)),
  };

  const featuredEntry: TitleEntry = {
    id: slugifyId(subjectTitle, mediaType),
    title: subjectTitle,
    mediaType,
    country: 'Global',
    releaseDateISO: media.premiered || new Date().toISOString().slice(0, 10),
    releaseLabel:
      aiDeep?.releaseLabel ||
      (media.premiered ? `Premiered ${media.premiered}` : 'Featured on Netflix'),
    runtimeLabel:
      aiDeep?.runtimeLabel ||
      (media.runtimeMinutes
        ? `${media.runtimeMinutes}m`
        : mediaType === 'series'
          ? 'TV Series'
          : 'Feature Film'),
    runtimeMinutes: media.runtimeMinutes,
    rating: media.rating || aiDeep?.rating || 'Featured Selection',
    maturityRating: mediaType === 'series' ? 'TV-MA' : 'PG-13',
    logline: storyLead.slice(0, 200),
    fullStory: backgroundAndContext,
    cast: Array.isArray(aiDeep?.cast) ? aiDeep.cast.slice(0, 5) : [],
    genres:
      Array.isArray(aiDeep?.genres) && aiDeep.genres.length > 0
        ? aiDeep.genres
        : media.genres || ['Drama'],
    youtubeTrailerId: enrichedArticle.youtubeTrailerId,
    youtubeSearchQuery: `${subjectTitle} Netflix official trailer`,
    thumbnailUrl: enrichedArticle.thumbnailUrl,
    posterUrl: enrichedArticle.posterUrl || media.posterUrl,
  };

  const moreArticles = ((cachedNewsSnap?.items || []) as NewsArticle[])
    .filter((item) => item.id !== enrichedArticle.id)
    .slice(0, 4);

  const deepNews: DeepNewsArticle = {
    articleId: enrichedArticle.id,
    article: enrichedArticle,
    featuredEntry,
    storyLead,
    detailedReport,
    backgroundAndContext,
    whatToExpectNext,
    keyTakeaways:
      Array.isArray(aiDeep?.keyTakeaways) && aiDeep.keyTakeaways.length > 0
        ? aiDeep.keyTakeaways.slice(0, 5)
        : [
            `Headline Focus: ${subjectTitle} (${mediaType === 'series' ? 'TV Series' : 'Feature Film'})`,
            `Source & Date: ${enrichedArticle.sourceName} · ${enrichedArticle.publishedAt}`,
            `Genres & Format: ${featuredEntry.genres.join(' · ')} · ${featuredEntry.runtimeLabel}`,
            `Read Time: ${enrichedArticle.readTimeMinutes} min editorial dispatch`,
          ],
    moreArticles,
    sources: [
      { title: enrichedArticle.sourceName, url: enrichedArticle.sourceUrl },
      ...relatedRss.slice(0, 3).map((p) => ({ title: p.source, url: p.link })),
    ],
    generatedAtISO: new Date().toISOString(),
  };

  newsArticleCache.set(cacheKey, deepNews);
  return deepNews;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/ads.txt', (_req: Request, res: Response) => {
    const pubId = process.env.ADSENSE_PUBLISHER_ID || process.env.VITE_ADSENSE_CLIENT_ID || '';
    res.type('text/plain');
    if (pubId && /^ca-pub-\d+$/.test(pubId.trim())) {
      const cleanId = pubId.trim().replace(/^ca-/, '');
      res.send(`google.com, ${cleanId}, DIRECT, f08c47fec0942fa0\n`);
    } else {
      res.send(
        '# AdSense publisher ID not configured yet. Set ADSENSE_PUBLISHER_ID=ca-pub-XXXXXXXXXXXXXXXX once approved.\n'
      );
    }
  });

  app.get('/robots.txt', (req: Request, res: Response) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    res.type('text/plain');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: Mediapartners-Google',
        'Allow: /',
        '',
        `Sitemap: ${baseUrl}/sitemap.xml`,
        '',
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const staticPaths = ['/', '/about', '/privacy', '/terms', '/contact'];
    const dynamicPaths = new Set<string>();

    for (const snap of catalogCache.values()) {
      for (const item of snap.items) {
        if ('headline' in item) {
          dynamicPaths.add(`/news/${encodeURIComponent(item.id)}`);
        } else if ('title' in item) {
          dynamicPaths.add(`/title/${encodeURIComponent(item.id)}`);
        }
      }
    }

    const escapeXml = (str: string) =>
      str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const allUrls = [...staticPaths, ...Array.from(dynamicPaths)];
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...allUrls.map(
        (p) => `  <url><loc>${escapeXml(`${baseUrl}${p}`)}</loc><changefreq>daily</changefreq></url>`
      ),
      '</urlset>',
    ].join('\n');

    res.type('application/xml');
    res.send(xml);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, cachedSections: catalogCache.size });
  });

  app.get('/api/title-article', async (req: Request, res: Response) => {
    const id = typeof req.query.id === 'string' ? req.query.id.slice(0, 140) : '';
    const title = typeof req.query.title === 'string' ? req.query.title.slice(0, 160) : '';
    const mediaType = req.query.mediaType === 'series' ? 'series' : req.query.mediaType === 'movie' ? 'movie' : undefined;
    if (!id && !title) {
      res.status(400).json({ error: 'Missing title or id parameter.' });
      return;
    }
    try {
      const article = await buildDeepTitleArticle({ id, title, mediaType });
      res.json(article);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load title dossier.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/title-article', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Partial<TitleEntry>;
    if (!body.title && !body.id) {
      res.status(400).json({ error: 'Missing title payload.' });
      return;
    }
    try {
      const article = await buildDeepTitleArticle(body);
      res.json(article);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load title dossier.';
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/news-article', async (req: Request, res: Response) => {
    const id = typeof req.query.id === 'string' ? req.query.id.slice(0, 140) : '';
    const headline = typeof req.query.headline === 'string' ? req.query.headline.slice(0, 180) : '';
    if (!id && !headline) {
      res.status(400).json({ error: 'Missing article id or headline parameter.' });
      return;
    }
    try {
      const article = await buildDeepNewsArticle({ id, headline });
      res.json(article);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load news article.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/news-article', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Partial<NewsArticle>;
    if (!body.headline && !body.id) {
      res.status(400).json({ error: 'Missing news article payload.' });
      return;
    }
    try {
      const article = await buildDeepNewsArticle(body);
      res.json(article);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load news article.';
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/catalog/:section', async (req: Request, res: Response) => {
    const section = req.params.section as SyncSection;
    if (!ALLOWED_SECTIONS.has(section)) {
      res.status(400).json({ error: 'Invalid catalog section requested.' });
      return;
    }
    const scope = sanitizeScope(req.query.scope, section === 'yearly-top10' ? '2026' : 'Global');
    const snapshotId = makeSnapshotId(section, scope);
    const cached = catalogCache.get(snapshotId);

    if (cached && Date.now() < Date.parse(cached.nextRefreshAtISO)) {
      res.json({ ...cached, fromCache: true });
      return;
    }

    try {
      const fresh = await syncSectionFromInternet(section, scope);
      res.json(fresh);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to sync catalog from internet.';
      if (cached) {
        res.json({ ...cached, fromCache: true });
        return;
      }
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/sync/:section', async (req: Request, res: Response) => {
    const section = req.params.section as SyncSection;
    if (!ALLOWED_SECTIONS.has(section)) {
      res.status(400).json({ error: 'Invalid catalog section requested.' });
      return;
    }
    const scope = sanitizeScope(
      req.body?.scope ?? req.query.scope,
      section === 'yearly-top10' ? '2026' : 'Global'
    );

    try {
      const fresh = await syncSectionFromInternet(section, scope);
      res.json(fresh);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to refresh section from internet.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/recommend', async (req: Request, res: Response) => {
    const body = req.body as Partial<RecommendationRequest>;
    if (!body || typeof body.mood !== 'string' || body.mood.trim().length === 0) {
      res.status(400).json({ error: 'Please select a mood for personalized recommendations.' });
      return;
    }

    try {
      const result = await generateRecommendations({
        mood: body.mood,
        maxRuntime: body.maxRuntime === 'short' || body.maxRuntime === 'feature' ? body.maxRuntime : 'binge',
        format: body.format === 'movie' || body.format === 'series' ? body.format : 'any',
        country: sanitizeScope(body.country, 'Global'),
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate recommendations.';
      res.status(502).json({ error: message });
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  setInterval(() => {
    const now = Date.now();
    let refreshedCount = 0;
    for (const [, snapshot] of catalogCache.entries()) {
      if (refreshedCount >= 2) break;
      if (now >= Date.parse(snapshot.nextRefreshAtISO)) {
        refreshedCount += 1;
        syncSectionFromInternet(snapshot.section, snapshot.scope).catch(() => {});
      }
    }
  }, 15 * 60_000);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CinePulse Weekly server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
