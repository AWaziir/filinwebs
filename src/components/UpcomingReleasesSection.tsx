import { Bookmark, BookmarkCheck, Play, RefreshCw, Star } from 'lucide-react';
import { useState } from 'react';
import type { CatalogResponse, TitleEntry } from '../types/netflix';
import { CountdownClock } from './CountdownClock';
import { MediaPoster } from './MediaPoster';

interface UpcomingReleasesSectionProps {
  snapshot: CatalogResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenTitle: (entry: TitleEntry) => void;
  watchlistIds: Set<string>;
  onToggleWatchlist: (entry: TitleEntry) => void;
}

export function UpcomingReleasesSection({
  snapshot,
  loading,
  error,
  onRefresh,
  onOpenTitle,
  watchlistIds,
  onToggleWatchlist,
}: UpcomingReleasesSectionProps) {
  const [filterType, setFilterType] = useState<'all' | 'movie' | 'series'>('all');

  const entries = ((snapshot?.items || []) as TitleEntry[]).filter((item) =>
    filterType === 'all' ? true : item.mediaType === filterType
  );

  return (
    <section id="upcoming" className="py-14 border-t border-[#f4f1ea]/10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-2">
            Next Week & Upcoming Premieres
          </p>
          <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#f4f1ea] text-balance">
            Live Premiere Countdowns
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex p-1 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg">
            {(['all', 'movie', 'series'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterType(tab)}
                className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filterType === tab
                    ? 'bg-[#f4f1ea] text-[#0a0a0c]'
                    : 'text-[#a19d94] hover:text-[#f4f1ea]'
                }`}
              >
                {tab === 'all' ? 'All Premieres' : tab === 'movie' ? 'Movies' : 'TV Series'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-[#121216] border border-[#f4f1ea]/15 hover:border-[#f4f1ea]/40 text-xs font-medium text-[#f4f1ea] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Syncing Schedule...' : 'Refresh Schedule'}
          </button>
        </div>
      </div>

      {error ? (
        <div className="p-6 border border-[#e50914]/40 bg-[#18181d] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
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
              Retry Schedule Sync
            </button>
          </div>
        </div>
      ) : null}

      {loading && entries.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-80 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg animate-pulse"
            />
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {entries.map((entry) => {
          const isSaved = watchlistIds.has(entry.id);
          return (
            <article
              key={entry.id}
              className="group flex flex-col bg-[#121216] border border-[#f4f1ea]/10 hover:border-[#f4f1ea]/25 rounded-lg overflow-hidden transition-colors"
            >
              <button
                type="button"
                onClick={() => onOpenTitle(entry)}
                className="relative aspect-video w-full overflow-hidden text-left"
              >
                <MediaPoster
                  src={entry.thumbnailUrl}
                  secondarySrc={entry.posterUrl}
                  fallbackAsset="/src/assets/images/section_upcoming_premiere_1796630294495.jpg"
                  title={entry.title}
                  mediaType={entry.mediaType}
                  className="w-full h-full"
                />
                <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2">
                  <span className="text-xs font-mono-tabular text-[#f4f1ea] bg-black/80 px-2.5 py-1 rounded border border-[#f4f1ea]/15">
                    {entry.releaseLabel}
                  </span>
                  {entry.posterUrl && entry.posterUrl !== entry.thumbnailUrl ? (
                    <span className="w-11 aspect-[2/3] rounded overflow-hidden border border-[#f4f1ea]/25 shadow-lg shrink-0">
                      <MediaPoster
                        src={entry.posterUrl}
                        secondarySrc={entry.thumbnailUrl}
                        title={entry.title}
                        mediaType={entry.mediaType}
                        className="w-full h-full"
                      />
                    </span>
                  ) : null}
                </div>
              </button>

              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div>
                  <p className="text-xs text-[#a19d94] font-mono-tabular mb-1.5 flex flex-wrap items-center gap-x-2">
                    <span>{entry.mediaType === 'series' ? 'TV Series' : 'Film'}</span>
                    <span>· {entry.runtimeLabel}</span>
                    {entry.rating ? (
                      <span className="inline-flex items-center gap-1 text-[#f4f1ea]">
                        · <Star className="w-3 h-3 text-[#e50914] fill-current" /> {entry.rating}
                      </span>
                    ) : null}
                    {entry.maturityRating ? <span>· {entry.maturityRating}</span> : null}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenTitle(entry)}
                    className="text-left"
                  >
                    <h3 className="font-editorial text-xl font-medium text-[#f4f1ea] group-hover:text-[#e50914] transition-colors leading-snug mb-2">
                      {entry.title}
                    </h3>
                  </button>
                  <p className="text-sm text-[#a19d94] line-clamp-2 leading-relaxed">
                    {entry.logline}
                  </p>
                </div>

                <div className="pt-4 border-t border-[#f4f1ea]/10 space-y-4">
                  <div className="flex items-center justify-between">
                    <CountdownClock targetISO={entry.releaseDateISO} />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenTitle(entry)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f4f1ea] hover:text-[#e50914] transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Trailer & Full Story
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleWatchlist(entry)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                        isSaved
                          ? 'bg-[#f4f1ea] text-[#0a0a0c] border-[#f4f1ea]'
                          : 'bg-[#18181d] text-[#f4f1ea] border-[#f4f1ea]/15 hover:border-[#f4f1ea]/40'
                      }`}
                    >
                      {isSaved ? (
                        <BookmarkCheck className="w-3.5 h-3.5 text-[#e50914]" />
                      ) : (
                        <Bookmark className="w-3.5 h-3.5" />
                      )}
                      {isSaved ? 'Saved' : 'Remind Me'}
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
