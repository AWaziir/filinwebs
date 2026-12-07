import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Calendar,
  ChevronRight,
  Clock,
  ExternalLink,
  MessageSquare,
  Play,
  Star,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { safeFetchJson } from '../lib/api';
import { applyPageSeo } from '../lib/seo';
import type {
  DeepTitleArticle,
  TitleEntry,
  WatchlistStatus,
} from '../types/netflix';
import { AdPlacement } from './AdPlacement';
import { CountdownClock } from './CountdownClock';
import { MediaPoster } from './MediaPoster';

interface TitleDetailPageProps {
  slug: string;
  initialEntry: TitleEntry | null;
  watchlistIds: Set<string>;
  getWatchlistStatus: (id: string) => WatchlistStatus | undefined;
  onToggleWatchlist: (entry: TitleEntry, status?: WatchlistStatus) => void;
  onNavigateHome: () => void;
  onOpenTitle: (entry: TitleEntry) => void;
  onDiscussInForum: (title: string) => void;
}

function formatReleaseDateDisplay(iso: string, fallbackLabel: string): string {
  if (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)) {
    const parsed = new Date(iso);
    if (Number.isFinite(parsed.getTime())) {
      const formatted = parsed.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      return fallbackLabel && !fallbackLabel.includes(formatted)
        ? `${formatted} · ${fallbackLabel}`
        : formatted;
    }
  }
  return fallbackLabel || 'Streaming Now';
}

export function TitleDetailPage({
  slug,
  initialEntry,
  watchlistIds,
  getWatchlistStatus,
  onToggleWatchlist,
  onNavigateHome,
  onOpenTitle,
  onDiscussInForum,
}: TitleDetailPageProps) {
  const [article, setArticle] = useState<DeepTitleArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showPlayer, setShowPlayer] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setShowPlayer(false);
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const data = initialEntry
          ? await safeFetchJson<DeepTitleArticle>('/api/title-article', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(initialEntry),
            })
          : await safeFetchJson<DeepTitleArticle>(
              `/api/title-article?id=${encodeURIComponent(slug)}`
            );
        if (!cancelled) {
          setArticle(data);
          setLoading(false);
          applyPageSeo({
            title: `${data.entry.title} — Story, Trailer & Watch Guide | CinePulse Weekly`,
            description: data.entry.logline || data.storyOverview.slice(0, 155),
            path: `/title/${encodeURIComponent(data.entry.id)}`,
            type: 'article',
            jsonLd: {
              '@context': 'https://schema.org',
              '@type': data.entry.mediaType === 'series' ? 'TVSeries' : 'Movie',
              name: data.entry.title,
              description: data.entry.logline,
              datePublished: data.entry.releaseDateISO,
              genre: data.entry.genres,
              image: data.entry.posterUrl || data.entry.thumbnailUrl,
              actor: data.entry.cast.map((name) => ({ '@type': 'Person', name })),
            },
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load full editorial guide.'
          );
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [slug, initialEntry]);

  const entry = article?.entry || initialEntry;

  if (!entry && loading) {
    return (
      <div className="py-10 space-y-8">
        <div className="h-6 w-56 bg-[#121216] rounded animate-pulse" />
        <div className="aspect-video max-h-[520px] w-full bg-[#121216] border border-[#f4f1ea]/10 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 space-y-4">
            <div className="h-10 w-3/4 bg-[#121216] rounded animate-pulse" />
            <div className="h-40 w-full bg-[#121216] rounded animate-pulse" />
          </div>
          <div className="lg:col-span-4 h-72 bg-[#121216] rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (!entry && error) {
    return (
      <div className="py-16">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#a19d94] hover:text-[#f4f1ea] mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to CinePulse Weekly
        </button>
        <div className="p-8 bg-[#121216] border border-[#e50914]/40 rounded-lg space-y-4">
          <h1 className="font-editorial text-2xl font-semibold text-[#f4f1ea]">
            Could Not Load Title Page
          </h1>
          <p className="text-sm text-[#a19d94]">{error}</p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-[#e50914] text-white text-xs font-medium rounded-md"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={onNavigateHome}
              className="px-4 py-2 bg-[#18181d] border border-[#f4f1ea]/15 text-[#f4f1ea] text-xs font-medium rounded-md"
            >
              Return Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!entry) return null;

  const watchlistStatus = getWatchlistStatus(entry.id);
  const isFutureRelease = Number.isFinite(Date.parse(entry.releaseDateISO))
    ? Date.parse(entry.releaseDateISO) > Date.now()
    : false;
  const hasValidYoutube = /^[a-zA-Z0-9_-]{11}$/.test(entry.youtubeTrailerId);
  const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    entry.youtubeSearchQuery || `${entry.title} Netflix official trailer`
  )}`;
  const youtubeWatchUrl = hasValidYoutube
    ? `https://www.youtube.com/watch?v=${entry.youtubeTrailerId}`
    : youtubeSearchUrl;
  const releaseDisplay = formatReleaseDateDisplay(
    entry.releaseDateISO,
    entry.releaseLabel
  );

  return (
    <article className="py-8 sm:py-10">
      {/* Breadcrumb Navigation */}
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#f4f1ea]/10 mb-8 text-xs"
      >
        <div className="flex items-center gap-2 text-[#a19d94] min-w-0">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1.5 text-[#f4f1ea] hover:text-[#e50914] transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All Releases
          </button>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          <span className="whitespace-nowrap shrink-0">
            {entry.mediaType === 'series' ? 'TV Series' : 'Movies'}
          </span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          <span className="text-[#f4f1ea] truncate">{entry.title}</span>
        </div>

        <span className="font-mono-tabular text-[#a19d94] whitespace-nowrap">
          Editorial Streaming Guide
        </span>
      </nav>

      {/* Top Leaderboard Ad Slot (renders only when AdSense is configured) */}
      <AdPlacement variant="leaderboard" className="mt-0 mb-8" />

      {/* Dedicated Editorial Title Header (clean across mobile, tablet, desktop) */}
      <header className="mb-8 space-y-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#a19d94] font-mono-tabular">
            <span className="text-[#f4f1ea]">
              {entry.mediaType === 'series' ? 'Netflix TV Series' : 'Feature Film'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{entry.runtimeLabel}</span>
            {entry.rating ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[#f4f1ea]">
                  <Star className="w-3.5 h-3.5 text-[#e50914] fill-current" />
                  {entry.rating}
                </span>
              </>
            ) : null}
            {entry.maturityRating ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{entry.maturityRating}</span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>{entry.releaseLabel}</span>
          </div>

          <h1 className="font-editorial text-3xl sm:text-5xl lg:text-[54px] font-semibold text-[#f4f1ea] leading-[1.08] text-balance">
            {entry.title}
          </h1>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {hasValidYoutube ? (
              <button
                type="button"
                onClick={() => setShowPlayer(true)}
                className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 bg-[#e50914] hover:bg-[#c81e1e] text-white text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                {showPlayer ? 'Playing Official Trailer' : 'Watch Official Trailer'}
              </button>
            ) : null}
            <a
              href={youtubeWatchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#121216] hover:bg-[#18181d] border border-[#f4f1ea]/20 text-[#f4f1ea] text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" />
              {hasValidYoutube ? 'Open on YouTube' : 'Search Trailer on YouTube'}
            </a>
          </div>
        </div>

        {/* Title Trailer & Poster Showcase */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
          <div className="lg:col-span-8">
            <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-black border border-[#f4f1ea]/15">
              {showPlayer && hasValidYoutube ? (
                <iframe
                  title={`${entry.title} Official Trailer`}
                  src={`https://www.youtube-nocookie.com/embed/${entry.youtubeTrailerId}?autoplay=1&rel=0`}
                  className="w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <button
                  type="button"
                  onClick={() => (hasValidYoutube ? setShowPlayer(true) : window.open(youtubeWatchUrl, '_blank', 'noopener,noreferrer'))}
                  aria-label={`Play trailer for ${entry.title}`}
                  className="relative w-full h-full group text-left"
                >
                  <MediaPoster
                    src={entry.thumbnailUrl}
                    secondarySrc={entry.posterUrl}
                    fallbackAsset="/src/assets/images/hero_editorial_cinema_1796630293685.jpg"
                    title={entry.title}
                    mediaType={entry.mediaType}
                    className="w-full h-full"
                  />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#e50914] group-hover:bg-[#c81e1e] text-white flex items-center justify-center shadow-2xl transition-transform group-hover:scale-105">
                      <Play className="w-6 h-6 fill-current ml-0.5" />
                    </span>
                  </div>
                </button>
              )}
            </div>
          </div>

        {/* Official Vertical Poster & Action Summary */}
        <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col gap-6 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg p-5 sm:p-6">
          <div className="w-36 sm:w-40 lg:w-44 aspect-[2/3] mx-auto sm:mx-0 lg:mx-auto rounded-md overflow-hidden border border-[#f4f1ea]/15 shrink-0">
            <MediaPoster
              src={entry.posterUrl || entry.thumbnailUrl}
              secondarySrc={entry.thumbnailUrl}
              fallbackAsset="/src/assets/images/hero_editorial_cinema_1796630293685.jpg"
              title={`${entry.title} Official Poster`}
              mediaType={entry.mediaType}
              className="w-full h-full"
            />
          </div>

          <div className="flex-1 flex flex-col justify-between space-y-4">
            <div className="space-y-2 text-xs font-mono-tabular">
              <div className="flex items-center justify-between gap-2 py-1.5 border-b border-[#f4f1ea]/10">
                <span className="text-[#a19d94]">Rating</span>
                <span className="text-[#f4f1ea] inline-flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 text-[#e50914] fill-current" />
                  {entry.rating || 'Featured'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 py-1.5 border-b border-[#f4f1ea]/10">
                <span className="text-[#a19d94]">Release Date</span>
                <span className="text-[#f4f1ea] text-right">{entry.releaseLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-2 py-1.5 border-b border-[#f4f1ea]/10">
                <span className="text-[#a19d94]">Runtime</span>
                <span className="text-[#f4f1ea]">{entry.runtimeLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-2 py-1.5">
                <span className="text-[#a19d94]">Classification</span>
                <span className="text-[#f4f1ea]">{entry.maturityRating || 'TV-MA'}</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => onToggleWatchlist(entry)}
                className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-md border transition-colors whitespace-nowrap ${
                  watchlistStatus
                    ? 'bg-[#f4f1ea] text-[#0a0a0c] border-[#f4f1ea]'
                    : 'bg-[#e50914] hover:bg-[#c81e1e] text-white border-[#e50914]'
                }`}
              >
                {watchlistStatus ? (
                  <BookmarkCheck className="w-4 h-4 text-[#e50914]" />
                ) : (
                  <Bookmark className="w-4 h-4" />
                )}
                {watchlistStatus ? 'Saved in Watchlist' : 'Add to Watchlist'}
              </button>

              {watchlistStatus ? (
                <select
                  aria-label="Watchlist status"
                  value={watchlistStatus}
                  onChange={(e) =>
                    onToggleWatchlist(entry, e.target.value as WatchlistStatus)
                  }
                  className="w-full px-3 py-2 bg-[#18181d] border border-[#f4f1ea]/15 text-xs text-[#f4f1ea] rounded-md"
                >
                  <option value="want_to_watch">Status: Want to Watch</option>
                  <option value="watching">Status: Watching</option>
                  <option value="completed">Status: Completed</option>
                </select>
              ) : null}

              <button
                type="button"
                onClick={() => onDiscussInForum(entry.title)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#18181d] border border-[#f4f1ea]/15 hover:border-[#f4f1ea]/40 text-xs font-medium text-[#f4f1ea] rounded-md transition-colors whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Discuss in Community Forums
              </button>
            </div>
          </div>
        </div>
        </div>
      </header>

      {/* Live Countdown Bar for Upcoming Premieres */}
      {isFutureRelease ? (
        <div className="mb-10 p-5 sm:p-6 bg-[#121216] border border-[#f4f1ea]/15 rounded-lg flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-1">
              Upcoming Netflix Premiere
            </p>
            <p className="font-editorial text-xl text-[#f4f1ea]">
              {releaseDisplay}
            </p>
          </div>
          <CountdownClock targetISO={entry.releaseDateISO} />
        </div>
      ) : null}

      {/* Main Two-Column Long-Form Editorial Body + Sticky Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-8 space-y-8">
          {/* Editorial Lead Deck */}
          <div className="pb-6 border-b border-[#f4f1ea]/10">
            <p className="text-lg sm:text-xl text-[#f4f1ea] font-medium leading-relaxed mb-4">
              {entry.logline}
            </p>
            {article?.keyTakeaways && article.keyTakeaways.length > 0 ? (
              <div className="bg-[#121216] border border-[#f4f1ea]/10 rounded-lg p-5">
                <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-3">
                  Editorial Highlights
                </p>
                <ul className="space-y-2 text-sm text-[#f4f1ea]/90">
                  {article.keyTakeaways.map((point, idx) => (
                    <li key={idx} className="leading-relaxed">
                      · {point}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {loading ? (
            <div className="space-y-4">
              <div className="h-6 w-48 bg-[#121216] rounded animate-pulse" />
              <div className="h-32 w-full bg-[#121216] rounded animate-pulse" />
              <div className="h-32 w-full bg-[#121216] rounded animate-pulse" />
            </div>
          ) : null}

          {error && !article ? (
            <div className="p-5 bg-[#18181d] border border-[#e50914]/40 rounded-lg text-sm text-[#f4f1ea]">
              {error}
            </div>
          ) : null}

          {/* Section 1: Full Story & Premise */}
          <section className="space-y-4">
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea]">
              Full Story & Plot Overview
            </h2>
            <div className="text-[15px] sm:text-base text-[#a19d94] leading-[1.75] whitespace-pre-line max-w-[70ch]">
              {article?.storyOverview || entry.fullStory}
            </div>
          </section>

          {/* Mid-Article Display Ad Unit */}
          <AdPlacement variant="in-article" />

          {/* Section 2: Direction, Craft & Performances */}
          {article?.critiqueAndCraft ? (
            <section className="space-y-4 pt-4 border-t border-[#f4f1ea]/10">
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea]">
                Direction, Pacing & Performances
              </h2>
              <div className="text-[15px] sm:text-base text-[#a19d94] leading-[1.75] whitespace-pre-line max-w-[70ch]">
                {article.critiqueAndCraft}
              </div>
            </section>
          ) : null}

          {/* Section 3: Who Should Watch & Viewing Guide */}
          {article?.audienceAndViewingGuide ? (
            <section className="space-y-4 pt-4 border-t border-[#f4f1ea]/10">
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea]">
                Who Should Watch & Viewing Guide
              </h2>
              <div className="text-[15px] sm:text-base text-[#a19d94] leading-[1.75] whitespace-pre-line max-w-[70ch]">
                {article.audienceAndViewingGuide}
              </div>
            </section>
          ) : null}

          {/* Section 4: Production & Release Context */}
          {article?.productionNotes ? (
            <section className="space-y-4 pt-4 border-t border-[#f4f1ea]/10">
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea]">
                Release Context & Production Notes
              </h2>
              <div className="text-[15px] sm:text-base text-[#a19d94] leading-[1.75] whitespace-pre-line max-w-[70ch]">
                {article.productionNotes}
              </div>
            </section>
          ) : null}


        </div>

        {/* Right Sticky Specification Sidebar + Sidebar Ad */}
        <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-24">
          <div className="bg-[#121216] border border-[#f4f1ea]/10 rounded-lg p-6">
            <h3 className="font-editorial text-xl font-semibold text-[#f4f1ea] pb-4 mb-4 border-b border-[#f4f1ea]/10">
              Title Specifications
            </h3>
            <dl className="space-y-4 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wider text-[#a19d94] mb-1">
                  Release Date
                </dt>
                <dd className="text-[#f4f1ea] font-mono-tabular flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-[#a19d94] shrink-0" />
                  <span>{releaseDisplay}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-[#a19d94] mb-1">
                  Rating & Classification
                </dt>
                <dd className="text-[#f4f1ea] font-mono-tabular flex items-center gap-2">
                  <Star className="w-3.5 h-3.5 text-[#e50914] fill-current shrink-0" />
                  <span>
                    {entry.rating || 'Featured Selection'}
                    {entry.maturityRating ? ` · ${entry.maturityRating}` : ''}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-[#a19d94] mb-1">
                  Runtime & Format
                </dt>
                <dd className="text-[#f4f1ea] font-mono-tabular flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-[#a19d94] shrink-0" />
                  <span>{entry.runtimeLabel}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-[#a19d94] mb-1">
                  Genres
                </dt>
                <dd className="text-[#f4f1ea]">{entry.genres.join(' · ')}</dd>
              </div>
              {entry.directorOrCreator ? (
                <div>
                  <dt className="text-xs uppercase tracking-wider text-[#a19d94] mb-1">
                    {entry.mediaType === 'series' ? 'Creator' : 'Director'}
                  </dt>
                  <dd className="text-[#f4f1ea]">{entry.directorOrCreator}</dd>
                </div>
              ) : null}
              {entry.cast && entry.cast.length > 0 ? (
                <div>
                  <dt className="text-xs uppercase tracking-wider text-[#a19d94] mb-1">
                    Starring Cast
                  </dt>
                  <dd className="text-[#f4f1ea] leading-relaxed">
                    {entry.cast.join(', ')}
                  </dd>
                </div>
              ) : null}
              {entry.viewsMetric ? (
                <div>
                  <dt className="text-xs uppercase tracking-wider text-[#a19d94] mb-1">
                    Chart Performance
                  </dt>
                  <dd className="text-[#f4f1ea] font-mono-tabular">
                    {entry.viewsMetric}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          <AdPlacement variant="sidebar" className="my-0" />
        </aside>
      </div>

      {/* Bottom Leaderboard Ad */}
      <AdPlacement variant="leaderboard" className="my-10" />

      {/* More Movies & Series Like This */}
      <section className="pt-10 border-t border-[#f4f1ea]/10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-2">
              Keep Watching
            </p>
            <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#f4f1ea] text-balance">
              More Movies & TV Series Like {entry.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onNavigateHome}
            className="text-xs font-medium text-[#f4f1ea] hover:text-[#e50914] underline decoration-[#f4f1ea]/20 self-start sm:self-auto"
          >
            Browse Full Weekly Edition
          </button>
        </div>

        {loading && (!article?.relatedTitles || article.relatedTitles.length === 0) ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-72 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {(article?.relatedTitles || []).map((rel) => {
              const isSaved = watchlistIds.has(rel.id);
              return (
                <article
                  key={rel.id}
                  className="group bg-[#121216] border border-[#f4f1ea]/10 hover:border-[#f4f1ea]/25 rounded-lg overflow-hidden flex flex-col justify-between transition-colors"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenTitle(rel)}
                      className="relative aspect-video w-full overflow-hidden text-left"
                    >
                      <MediaPoster
                        src={rel.thumbnailUrl}
                        secondarySrc={rel.posterUrl}
                        fallbackAsset="/src/assets/images/hero_editorial_cinema_1796630293685.jpg"
                        title={rel.title}
                        mediaType={rel.mediaType}
                        className="w-full h-full"
                      />
                      <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2">
                        <span className="text-[11px] font-mono-tabular text-[#f4f1ea] bg-black/80 px-2 py-0.5 rounded border border-[#f4f1ea]/15">
                          {rel.releaseLabel}
                        </span>
                        {rel.posterUrl && rel.posterUrl !== rel.thumbnailUrl ? (
                          <span className="w-11 aspect-[2/3] rounded overflow-hidden border border-[#f4f1ea]/25 shadow-lg shrink-0">
                            <MediaPoster
                              src={rel.posterUrl}
                              secondarySrc={rel.thumbnailUrl}
                              title={rel.title}
                              mediaType={rel.mediaType}
                              className="w-full h-full"
                            />
                          </span>
                        ) : null}
                      </div>
                    </button>

                    <div className="p-5">
                      <p className="text-xs font-mono-tabular text-[#a19d94] mb-1.5 flex flex-wrap items-center gap-x-2">
                        <span>{rel.mediaType === 'series' ? 'TV Series' : 'Film'}</span>
                        <span>· {rel.runtimeLabel}</span>
                        {rel.rating ? (
                          <span className="inline-flex items-center gap-1 text-[#f4f1ea]">
                            · <Star className="w-3 h-3 text-[#e50914] fill-current" />{' '}
                            {rel.rating}
                          </span>
                        ) : null}
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenTitle(rel)}
                        className="text-left"
                      >
                        <h3 className="font-editorial text-xl font-medium text-[#f4f1ea] group-hover:text-[#e50914] transition-colors leading-snug mb-2">
                          {rel.title}
                        </h3>
                      </button>
                      <p className="text-sm text-[#a19d94] line-clamp-2 leading-relaxed">
                        {rel.matchReason || rel.logline}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 border-t border-[#f4f1ea]/10 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => onOpenTitle(rel)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f4f1ea] hover:text-[#e50914]"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Read Full Guide & Trailer
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleWatchlist(rel)}
                      className="inline-flex items-center gap-1.5 text-xs text-[#a19d94] hover:text-[#f4f1ea]"
                    >
                      {isSaved ? (
                        <BookmarkCheck className="w-4 h-4 text-[#e50914]" />
                      ) : (
                        <Bookmark className="w-4 h-4" />
                      )}
                      {isSaved ? 'Saved' : 'Watchlist'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </article>
  );
}
