import { ExternalLink, RefreshCw } from 'lucide-react';
import type { CatalogResponse, NewsArticle } from '../types/netflix';
import { MediaPoster } from './MediaPoster';

interface NewsSectionProps {
  snapshot: CatalogResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenArticle: (article: NewsArticle) => void;
}

export function NewsSection({
  snapshot,
  loading,
  error,
  onRefresh,
  onOpenArticle,
}: NewsSectionProps) {
  const articles = (snapshot?.items || []) as NewsArticle[];

  const leadArticle = articles[0];
  const secondaryArticles = articles.slice(1, 3);
  const briefArticles = articles.slice(3, 7);

  return (
    <section id="news" className="py-14 border-t border-[#f4f1ea]/10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-2">
            Editorial Newsroom
          </p>
          <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#f4f1ea] text-balance">
            Netflix News & Production Dispatches
          </h2>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-[#121216] border border-[#f4f1ea]/15 hover:border-[#f4f1ea]/40 text-xs font-medium text-[#f4f1ea] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Updating News...' : 'Refresh Dispatches'}
        </button>
      </div>

      {error ? (
        <div className="p-6 border border-[#e50914]/40 bg-[#18181d] rounded-lg flex flex-wrap items-center justify-between gap-4 mb-6">
          <p className="text-sm text-[#f4f1ea]">{error}</p>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-[#121216] border border-[#f4f1ea]/20 text-[#f4f1ea] text-xs font-medium rounded-md whitespace-nowrap hover:border-[#f4f1ea]/50"
            >
              Reload Preview
            </button>
            <button
              type="button"
              onClick={onRefresh}
              className="px-4 py-2 bg-[#e50914] text-white text-xs font-medium rounded-md whitespace-nowrap"
            >
              Retry
            </button>
          </div>
        </div>
      ) : null}

      {loading && articles.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-96 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg animate-pulse" />
          <div className="lg:col-span-5 h-96 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg animate-pulse" />
        </div>
      ) : null}

      {leadArticle ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Tier 1: Lead Story */}
          <article className="lg:col-span-7 group bg-[#121216] border border-[#f4f1ea]/10 rounded-lg overflow-hidden flex flex-col">
            <button
              type="button"
              onClick={() => onOpenArticle(leadArticle)}
              className="aspect-video w-full overflow-hidden text-left"
            >
              <MediaPoster
                src={leadArticle.thumbnailUrl}
                secondarySrc={leadArticle.posterUrl}
                fallbackAsset="/src/assets/images/section_newsroom_dispatch_1796630294686.jpg"
                title={leadArticle.headline}
                mediaType={leadArticle.mediaType}
                className="w-full h-full"
              />
            </button>
            <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between space-y-4">
              <div>
                <p className="text-xs font-mono-tabular text-[#a19d94] mb-2">
                  {leadArticle.kicker} · {leadArticle.sourceName} · {leadArticle.publishedAt} ·{' '}
                  {leadArticle.readTimeMinutes} min read
                </p>
                <button
                  type="button"
                  onClick={() => onOpenArticle(leadArticle)}
                  className="text-left"
                >
                  <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea] group-hover:text-[#e50914] transition-colors leading-tight text-balance mb-3">
                    {leadArticle.headline}
                  </h3>
                </button>
                <p className="text-sm sm:text-[15px] text-[#a19d94] leading-relaxed">
                  {leadArticle.summary}
                </p>
              </div>
              <div className="pt-4 border-t border-[#f4f1ea]/10 flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => onOpenArticle(leadArticle)}
                  className="text-xs font-medium text-[#f4f1ea] hover:text-[#e50914] transition-colors"
                >
                  Read Full Dispatch
                </button>
                <a
                  href={leadArticle.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[#a19d94] hover:text-[#f4f1ea]"
                >
                  Source <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </article>

          {/* Tier 2 & 3: Secondary Features + Department Briefs */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              {secondaryArticles.map((article) => (
                <article
                  key={article.id}
                  className="p-4 sm:p-5 bg-[#121216] border border-[#f4f1ea]/10 hover:border-[#f4f1ea]/25 rounded-lg transition-colors flex gap-4 items-start"
                >
                  <button
                    type="button"
                    onClick={() => onOpenArticle(article)}
                    className="w-24 sm:w-28 aspect-video shrink-0 rounded overflow-hidden border border-[#f4f1ea]/10"
                  >
                    <MediaPoster
                      src={article.thumbnailUrl}
                      secondarySrc={article.posterUrl}
                      fallbackAsset="/src/assets/images/section_newsroom_dispatch_1796630294686.jpg"
                      title={article.headline}
                      mediaType={article.mediaType}
                      className="w-full h-full"
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-mono-tabular text-[#a19d94] mb-1">
                      {article.kicker} · {article.publishedAt}
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenArticle(article)}
                      className="text-left"
                    >
                      <h3 className="font-editorial text-lg font-medium text-[#f4f1ea] hover:text-[#e50914] transition-colors leading-snug mb-1.5 line-clamp-2">
                        {article.headline}
                      </h3>
                    </button>
                    <p className="text-xs text-[#a19d94] line-clamp-2 leading-relaxed">
                      {article.summary}
                    </p>
                  </div>
                </article>
              ))}
            </div>

            {briefArticles.length > 0 ? (
              <div className="border-t border-[#f4f1ea]/10 pt-4">
                <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-3">
                  Quick Briefs
                </p>
                <div className="divide-y divide-[#f4f1ea]/10">
                  {briefArticles.map((brief) => (
                    <div key={brief.id} className="py-3.5 first:pt-0 last:pb-0">
                      <button
                        type="button"
                        onClick={() => onOpenArticle(brief)}
                        className="text-left w-full group space-y-1"
                      >
                        <p className="text-[11px] font-mono-tabular text-[#a19d94]">
                          {brief.kicker} · {brief.sourceName} · {brief.readTimeMinutes} min read
                        </p>
                        <p className="text-sm font-medium text-[#f4f1ea] group-hover:text-[#e50914] transition-colors leading-snug">
                          {brief.headline}
                        </p>
                        <p className="text-xs text-[#a19d94] line-clamp-2 leading-relaxed">
                          {brief.summary}
                        </p>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
