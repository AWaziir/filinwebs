import {
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  Newspaper,
  Play,
  Star,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { safeFetchJson } from '../lib/api';
import { applyPageSeo } from '../lib/seo';
import type { DeepNewsArticle, NewsArticle, TitleEntry } from '../types/netflix';
import { AdPlacement } from './AdPlacement';
import { MediaPoster } from './MediaPoster';

interface NewsArticlePageProps {
  slug: string;
  initialArticle: NewsArticle | null;
  relatedTitles: TitleEntry[];
  onNavigateHome: () => void;
  onOpenTitle: (entry: TitleEntry) => void;
  onOpenArticle: (article: NewsArticle) => void;
}

export function NewsArticlePage({
  slug,
  initialArticle,
  relatedTitles,
  onNavigateHome,
  onOpenTitle,
  onOpenArticle,
}: NewsArticlePageProps) {
  const [deepArticle, setDeepArticle] = useState<DeepNewsArticle | null>(null);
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
        const data = initialArticle
          ? await safeFetchJson<DeepNewsArticle>('/api/news-article', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(initialArticle),
            })
          : await safeFetchJson<DeepNewsArticle>(
              `/api/news-article?id=${encodeURIComponent(slug)}`
            );

        if (!cancelled) {
          setDeepArticle(data);
          setLoading(false);
          applyPageSeo({
            title: `${data.article.headline} | CinePulse Weekly Newsroom`,
            description: data.storyLead || data.article.summary,
            path: `/news/${encodeURIComponent(data.article.id)}`,
            type: 'article',
            jsonLd: {
              '@context': 'https://schema.org',
              '@type': 'NewsArticle',
              headline: data.article.headline,
              description: data.storyLead || data.article.summary,
              datePublished: data.article.publishedAt,
              publisher: {
                '@type': 'Organization',
                name: 'CinePulse Weekly',
              },
              image: data.article.thumbnailUrl,
            },
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Unable to load full news dispatch.'
          );
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [slug, initialArticle]);

  const article = deepArticle?.article || initialArticle;

  if (!article && loading) {
    return (
      <div className="py-10 space-y-6">
        <div className="h-5 w-44 bg-[#121216] rounded animate-pulse" />
        <div className="h-12 w-3/4 bg-[#121216] rounded animate-pulse" />
        <div className="aspect-video max-w-4xl bg-[#121216] rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!article) {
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
        <div className="p-8 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg space-y-4">
          <h1 className="font-editorial text-2xl font-semibold text-[#f4f1ea]">
            Newsroom Dispatch Unavailable
          </h1>
          <p className="text-sm text-[#a19d94]">
            {error ||
              'Return to the Newsroom to browse the latest live Netflix announcements and stories.'}
          </p>
          <button
            type="button"
            onClick={onNavigateHome}
            className="px-4 py-2 bg-[#e50914] text-white text-xs font-medium rounded-md"
          >
            Go to Newsroom
          </button>
        </div>
      </div>
    );
  }

  const featuredEntry = deepArticle?.featuredEntry;
  const hasValidYoutube = /^[a-zA-Z0-9_-]{11}$/.test(article.youtubeTrailerId);

  return (
    <article className="py-8 sm:py-10">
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
            Newsroom
          </button>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          <span className="text-[#f4f1ea] truncate">{article.kicker}</span>
        </div>
        <span className="font-mono-tabular text-[#a19d94]">
          {article.publishedAt} · {article.readTimeMinutes} min read
        </span>
      </nav>

      <AdPlacement variant="leaderboard" className="mt-0 mb-8" />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-8 space-y-8">
          <header className="space-y-4">
            <p className="text-xs font-mono-tabular uppercase tracking-widest text-[#a19d94]">
              {article.kicker} · {article.sourceName} · {article.publishedAt}
            </p>
            <h1 className="font-editorial text-3xl sm:text-5xl font-semibold text-[#f4f1ea] leading-[1.1] text-balance">
              {article.headline}
            </h1>
            <p className="text-base sm:text-lg text-[#f4f1ea]/90 leading-relaxed font-medium">
              {deepArticle?.storyLead || article.summary}
            </p>
          </header>

          {/* Editorial Key Takeaways */}
          {deepArticle?.keyTakeaways && deepArticle.keyTakeaways.length > 0 ? (
            <div className="bg-[#121216] border border-[#f4f1ea]/10 rounded-lg p-5">
              <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-3">
                Dispatch Highlights
              </p>
              <ul className="space-y-2 text-sm text-[#f4f1ea]/90">
                {deepArticle.keyTakeaways.map((point, idx) => (
                  <li key={idx} className="leading-relaxed">
                    · {point}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Lead Image / Trailer Preview */}
          <div className="relative aspect-video w-full rounded-lg overflow-hidden border border-[#f4f1ea]/15 bg-black">
            {showPlayer && hasValidYoutube ? (
              <iframe
                title={`${article.relatedTitle} Trailer`}
                src={`https://www.youtube-nocookie.com/embed/${article.youtubeTrailerId}?autoplay=1&rel=0`}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            ) : (
              <div className="relative w-full h-full">
                <MediaPoster
                  src={article.thumbnailUrl}
                  secondarySrc={article.posterUrl}
                  fallbackAsset="/src/assets/images/section_newsroom_dispatch_1796630294686.jpg"
                  title={article.headline}
                  mediaType={article.mediaType}
                  className="w-full h-full"
                />
                {hasValidYoutube ? (
                  <button
                    type="button"
                    onClick={() => setShowPlayer(true)}
                    aria-label={`Play trailer for ${article.relatedTitle}`}
                    className="absolute bottom-4 left-4 inline-flex items-center gap-2 px-4 py-2 bg-[#e50914] hover:bg-[#c81e1e] text-white text-xs font-medium rounded-md shadow-xl transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Watch {article.relatedTitle} Trailer
                  </button>
                ) : null}
              </div>
            )}
          </div>

          <AdPlacement variant="in-article" />

          {loading ? (
            <div className="space-y-4">
              <div className="h-6 w-56 bg-[#121216] rounded animate-pulse" />
              <div className="h-32 w-full bg-[#121216] rounded animate-pulse" />
              <div className="h-32 w-full bg-[#121216] rounded animate-pulse" />
            </div>
          ) : null}

          {/* Section 1: Detailed Report */}
          <section className="space-y-4">
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea]">
              Full Story & Announcement Breakdown
            </h2>
            <div className="text-[15px] sm:text-base text-[#a19d94] leading-[1.8] whitespace-pre-line max-w-[70ch]">
              {deepArticle?.detailedReport || article.body}
            </div>
          </section>

          {/* Section 2: Featured Title Story & Background */}
          {deepArticle?.backgroundAndContext ? (
            <section className="space-y-4 pt-6 border-t border-[#f4f1ea]/10">
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea]">
                About {article.relatedTitle}: Story & Context
              </h2>
              <div className="text-[15px] sm:text-base text-[#a19d94] leading-[1.8] whitespace-pre-line max-w-[70ch]">
                {deepArticle.backgroundAndContext}
              </div>
            </section>
          ) : null}

          {/* Section 3: What to Expect Next */}
          {deepArticle?.whatToExpectNext ? (
            <section className="space-y-4 pt-6 border-t border-[#f4f1ea]/10">
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea]">
                What to Expect Next & Viewing Outlook
              </h2>
              <div className="text-[15px] sm:text-base text-[#a19d94] leading-[1.8] whitespace-pre-line max-w-[70ch]">
                {deepArticle.whatToExpectNext}
              </div>
            </section>
          ) : null}

          {/* Featured Title Guide Callout */}
          {featuredEntry ? (
            <div className="p-5 sm:p-6 bg-[#121216] border border-[#f4f1ea]/15 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs uppercase tracking-widest text-[#a19d94]">
                  Featured Title Guide
                </p>
                <h3 className="font-editorial text-xl font-semibold text-[#f4f1ea]">
                  {featuredEntry.title}
                </h3>
                <p className="text-xs text-[#a19d94] font-mono-tabular">
                  {featuredEntry.mediaType === 'series' ? 'TV Series' : 'Feature Film'} ·{' '}
                  {featuredEntry.runtimeLabel} · {featuredEntry.genres.slice(0, 3).join(' / ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenTitle(featuredEntry)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#e50914] hover:bg-[#c81e1e] text-white text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Open Full Title Page
              </button>
            </div>
          ) : null}

          <div className="pt-6 border-t border-[#f4f1ea]/10 flex flex-wrap items-center justify-between gap-4 text-xs">
            <span className="text-[#a19d94]">
              Featured Title:{' '}
              <strong className="text-[#f4f1ea]">{article.relatedTitle}</strong>
            </span>
            <a
              href={article.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[#f4f1ea] hover:text-[#e50914] underline decoration-[#f4f1ea]/25"
            >
              Read Original Source Report <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-24">
          {featuredEntry ? (
            <div className="bg-[#121216] border border-[#f4f1ea]/10 rounded-lg p-5 space-y-4">
              <div className="flex gap-4 items-start">
                <button
                  type="button"
                  onClick={() => onOpenTitle(featuredEntry)}
                  className="w-20 aspect-[2/3] rounded overflow-hidden border border-[#f4f1ea]/15 shrink-0"
                >
                  <MediaPoster
                    src={featuredEntry.posterUrl || featuredEntry.thumbnailUrl}
                    secondarySrc={featuredEntry.thumbnailUrl}
                    title={featuredEntry.title}
                    mediaType={featuredEntry.mediaType}
                    className="w-full h-full"
                  />
                </button>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-[11px] uppercase tracking-wider text-[#a19d94]">
                    In This Story
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenTitle(featuredEntry)}
                    className="text-left"
                  >
                    <h2 className="font-editorial text-lg font-semibold text-[#f4f1ea] hover:text-[#e50914] leading-snug">
                      {featuredEntry.title}
                    </h2>
                  </button>
                  {featuredEntry.rating ? (
                    <p className="text-xs font-mono-tabular text-[#f4f1ea] inline-flex items-center gap-1">
                      <Star className="w-3 h-3 text-[#e50914] fill-current" />
                      {featuredEntry.rating}
                    </p>
                  ) : null}
                  <p className="text-xs text-[#a19d94] font-mono-tabular">
                    {featuredEntry.releaseLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenTitle(featuredEntry)}
                className="w-full py-2 px-3 bg-[#18181d] border border-[#f4f1ea]/15 hover:border-[#f4f1ea]/40 text-xs font-medium text-[#f4f1ea] rounded-md transition-colors"
              >
                View Cast, Trailer & Similar Titles
              </button>
            </div>
          ) : null}

          <div className="bg-[#121216] border border-[#f4f1ea]/10 rounded-lg p-6 space-y-4">
            <h2 className="font-editorial text-xl font-semibold text-[#f4f1ea]">
              Explore Trending Titles
            </h2>
            <div className="divide-y divide-[#f4f1ea]/10">
              {relatedTitles.slice(0, 4).map((title) => (
                <div key={title.id} className="py-3 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => onOpenTitle(title)}
                    className="w-full text-left group flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#f4f1ea] group-hover:text-[#e50914] truncate">
                        {title.title}
                      </p>
                      <p className="text-xs font-mono-tabular text-[#a19d94]">
                        {title.mediaType === 'series' ? 'Series' : 'Film'} ·{' '}
                        {title.releaseLabel}
                      </p>
                    </div>
                    <Play className="w-3.5 h-3.5 text-[#a19d94] group-hover:text-[#e50914] shrink-0" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <AdPlacement variant="sidebar" className="my-0" />
        </aside>
      </div>

      {/* Bottom More News Dispatches */}
      {deepArticle?.moreArticles && deepArticle.moreArticles.length > 0 ? (
        <section className="mt-12 pt-10 border-t border-[#f4f1ea]/10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-1.5">
                Keep Reading
              </p>
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea]">
                More Netflix News & Production Dispatches
              </h2>
            </div>
            <button
              type="button"
              onClick={onNavigateHome}
              className="text-xs font-medium text-[#f4f1ea] hover:text-[#e50914] underline decoration-[#f4f1ea]/20 self-start sm:self-auto"
            >
              View All Newsroom Stories
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {deepArticle.moreArticles.map((more) => (
              <article
                key={more.id}
                className="p-5 bg-[#121216] border border-[#f4f1ea]/10 hover:border-[#f4f1ea]/25 rounded-lg flex gap-4 items-start transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onOpenArticle(more)}
                  className="w-24 sm:w-28 aspect-video rounded overflow-hidden border border-[#f4f1ea]/10 shrink-0"
                >
                  <MediaPoster
                    src={more.thumbnailUrl}
                    secondarySrc={more.posterUrl}
                    fallbackAsset="/src/assets/images/section_newsroom_dispatch_1796630294686.jpg"
                    title={more.headline}
                    className="w-full h-full"
                  />
                </button>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-[11px] font-mono-tabular text-[#a19d94]">
                    {more.kicker} · {more.publishedAt}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenArticle(more)}
                    className="text-left"
                  >
                    <h3 className="font-editorial text-lg font-medium text-[#f4f1ea] hover:text-[#e50914] leading-snug line-clamp-2">
                      {more.headline}
                    </h3>
                  </button>
                  <p className="text-xs text-[#a19d94] line-clamp-2 leading-relaxed">
                    {more.summary}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenArticle(more)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f4f1ea] hover:text-[#e50914] pt-1"
                  >
                    <Newspaper className="w-3.5 h-3.5" />
                    Read Full Dispatch
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </article>
  );
}
