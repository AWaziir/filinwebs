import { Bookmark, BookmarkCheck, Globe, Play, RefreshCw, Star } from 'lucide-react';
import { useState } from 'react';
import {
  ARCHIVE_YEARS,
  CatalogResponse,
  SUPPORTED_COUNTRIES,
  TitleEntry,
} from '../types/netflix';
import { MediaPoster } from './MediaPoster';

interface Top10ChartsSectionProps {
  chartMode: 'weekly' | 'yearly';
  onChartModeChange: (mode: 'weekly' | 'yearly') => void;
  selectedCountry: string;
  onCountryChange: (country: string) => void;
  selectedYear: string;
  onYearChange: (year: string) => void;
  weeklySnapshot: CatalogResponse | null;
  yearlySnapshot: CatalogResponse | null;
  loadingWeekly: boolean;
  loadingYearly: boolean;
  errorWeekly: string | null;
  errorYearly: string | null;
  onRefreshWeekly: () => void;
  onRefreshYearly: () => void;
  onOpenTitle: (entry: TitleEntry) => void;
  watchlistIds: Set<string>;
  onToggleWatchlist: (entry: TitleEntry) => void;
}

export function Top10ChartsSection({
  chartMode,
  onChartModeChange,
  selectedCountry,
  onCountryChange,
  selectedYear,
  onYearChange,
  weeklySnapshot,
  yearlySnapshot,
  loadingWeekly,
  loadingYearly,
  errorWeekly,
  errorYearly,
  onRefreshWeekly,
  onRefreshYearly,
  onOpenTitle,
  watchlistIds,
  onToggleWatchlist,
}: Top10ChartsSectionProps) {
  const [mediaFilter, setMediaFilter] = useState<'movie' | 'series'>('movie');

  const activeSnapshot = chartMode === 'weekly' ? weeklySnapshot : yearlySnapshot;
  const isLoading = chartMode === 'weekly' ? loadingWeekly : loadingYearly;
  const errorMessage = chartMode === 'weekly' ? errorWeekly : errorYearly;
  const onRefresh = chartMode === 'weekly' ? onRefreshWeekly : onRefreshYearly;

  const allEntries = (activeSnapshot?.items || []) as TitleEntry[];
  const filteredEntries = allEntries
    .filter((item) => item.mediaType === mediaFilter)
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
    .slice(0, 10);

  return (
    <section id="top-10" className="py-14 border-t border-[#f4f1ea]/10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-2">
            Global & Yearly Rankings
          </p>
          <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#f4f1ea] text-balance">
            {chartMode === 'weekly'
              ? `Top 10 on Netflix This Week — ${selectedCountry}`
              : `Top 10 Landmark Hits of ${selectedYear}`}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Weekly vs Yearly Mode Switcher */}
          <div className="inline-flex p-1 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg">
            <button
              type="button"
              onClick={() => onChartModeChange('weekly')}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'weekly'
                  ? 'bg-[#f4f1ea] text-[#0a0a0c]'
                  : 'text-[#a19d94] hover:text-[#f4f1ea]'
              }`}
            >
              This Week
            </button>
            <button
              type="button"
              onClick={() => onChartModeChange('yearly')}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'yearly'
                  ? 'bg-[#f4f1ea] text-[#0a0a0c]'
                  : 'text-[#a19d94] hover:text-[#f4f1ea]'
              }`}
            >
              Archive by Year
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-[#121216] border border-[#f4f1ea]/15 hover:border-[#f4f1ea]/40 text-xs font-medium text-[#f4f1ea] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            {isLoading ? 'Updating from Web...' : 'Refresh Chart'}
          </button>
        </div>
      </div>

      {/* Filter Toolbar: Movies vs Series + Country or Year Selector */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 mb-6 border-b border-[#f4f1ea]/10">
        <div className="inline-flex p-1 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setMediaFilter('movie')}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mediaFilter === 'movie'
                ? 'bg-[#e50914] text-white'
                : 'text-[#a19d94] hover:text-[#f4f1ea]'
            }`}
          >
            Top 10 Movies
          </button>
          <button
            type="button"
            onClick={() => setMediaFilter('series')}
            className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mediaFilter === 'series'
                ? 'bg-[#e50914] text-white'
                : 'text-[#a19d94] hover:text-[#f4f1ea]'
            }`}
          >
            Top 10 TV Series
          </button>
        </div>

        {chartMode === 'weekly' ? (
          <div className="flex items-center gap-3">
            <label
              htmlFor="country-chart-select"
              className="inline-flex items-center gap-1.5 text-xs text-[#a19d94] whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              Region:
            </label>
            <select
              id="country-chart-select"
              value={selectedCountry}
              onChange={(e) => onCountryChange(e.target.value)}
              className="px-3.5 py-2 bg-[#121216] border border-[#f4f1ea]/15 text-xs text-[#f4f1ea] rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e50914]"
            >
              {SUPPORTED_COUNTRIES.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {ARCHIVE_YEARS.map((year) => (
              <button
                key={year}
                type="button"
                onClick={() => onYearChange(year)}
                className={`px-3 py-1.5 font-mono-tabular text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  selectedYear === year
                    ? 'bg-[#f4f1ea] text-[#0a0a0c] border-[#f4f1ea] font-semibold'
                    : 'bg-[#121216] text-[#a19d94] border-[#f4f1ea]/10 hover:text-[#f4f1ea]'
                }`}
              >
                {year}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Error State */}
      {errorMessage ? (
        <div className="p-6 border border-[#e50914]/40 bg-[#18181d] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <p className="text-sm text-[#f4f1ea]">{errorMessage}</p>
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
              Retry Live Sync
            </button>
          </div>
        </div>
      ) : null}

      {/* Loading Skeleton */}
      {isLoading && filteredEntries.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-36 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg animate-pulse"
            />
          ))}
        </div>
      ) : null}

      {/* Ranked Chart Grid */}
      {filteredEntries.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredEntries.map((entry, idx) => {
            const displayRank = entry.rank ?? idx + 1;
            const isSaved = watchlistIds.has(entry.id);
            return (
              <article
                key={entry.id}
                className="group flex items-stretch gap-3 sm:gap-4 p-3 sm:p-4 bg-[#121216] border border-[#f4f1ea]/10 hover:border-[#f4f1ea]/25 rounded-lg transition-colors"
              >
                <div className="flex items-center justify-center w-7 sm:w-9 shrink-0">
                  <span
                    className={`font-mono-tabular text-xl sm:text-2xl font-semibold ${
                      displayRank <= 3 ? 'text-[#e50914]' : 'text-[#a19d94]'
                    }`}
                  >
                    {String(displayRank).padStart(2, '0')}
                  </span>
                </div>

                {/* Official Portrait Movie/Series Poster */}
                <button
                  type="button"
                  onClick={() => onOpenTitle(entry)}
                  className="w-20 sm:w-28 aspect-[2/3] shrink-0 rounded overflow-hidden text-left border border-[#f4f1ea]/10"
                >
                  <MediaPoster
                    src={entry.posterUrl || entry.thumbnailUrl}
                    secondarySrc={entry.thumbnailUrl}
                    fallbackAsset="/src/assets/images/section_world_charts_1796630294470.jpg"
                    title={entry.title}
                    mediaType={entry.mediaType}
                    className="w-full h-full"
                  />
                </button>

                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenTitle(entry)}
                        className="text-left group-hover:text-[#e50914] transition-colors"
                      >
                        <h3 className="font-editorial text-lg font-medium text-[#f4f1ea] leading-snug line-clamp-1">
                          {entry.title}
                        </h3>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleWatchlist(entry)}
                        aria-label={isSaved ? `Remove ${entry.title} from watchlist` : `Save ${entry.title} to watchlist`}
                        className="p-1.5 text-[#a19d94] hover:text-[#f4f1ea] shrink-0"
                      >
                        {isSaved ? (
                          <BookmarkCheck className="w-4 h-4 text-[#e50914]" />
                        ) : (
                          <Bookmark className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    <p className="text-xs text-[#f4f1ea]/85 font-mono-tabular mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      {entry.rating ? (
                        <span className="inline-flex items-center gap-1 text-[#f4f1ea]">
                          <Star className="w-3 h-3 text-[#e50914] fill-current" />
                          {entry.rating}
                        </span>
                      ) : null}
                      {entry.maturityRating ? <span>· {entry.maturityRating}</span> : null}
                      <span>· {entry.runtimeLabel}</span>
                    </p>

                    <p className="text-xs text-[#a19d94] font-mono-tabular mt-0.5 truncate">
                      {entry.genres.slice(0, 2).join(' / ')}
                      {entry.viewsMetric ? ` · ${entry.viewsMetric}` : ''}
                    </p>

                    <p className="text-xs text-[#a19d94] mt-2 line-clamp-2 leading-relaxed">
                      {entry.logline}
                    </p>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {entry.thumbnailUrl && entry.thumbnailUrl !== entry.posterUrl ? (
                        <button
                          type="button"
                          onClick={() => onOpenTitle(entry)}
                          aria-label={`Play trailer for ${entry.title}`}
                          className="w-12 h-7 rounded overflow-hidden border border-[#f4f1ea]/15 shrink-0 relative"
                        >
                          <img
                            src={entry.thumbnailUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onOpenTitle(entry)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f4f1ea] hover:text-[#e50914] transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        Trailer & Story
                      </button>
                    </div>
                    <span className="text-xs text-[#a19d94] font-mono-tabular truncate">
                      {entry.releaseLabel}
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : !isLoading && !errorMessage ? (
        <div className="p-8 border border-[#f4f1ea]/10 bg-[#121216] rounded-lg text-center">
          <p className="text-sm text-[#a19d94] mb-3">
            No {mediaFilter === 'movie' ? 'movies' : 'series'} found for this chart yet.
          </p>
          <button
            type="button"
            onClick={onRefresh}
            className="px-4 py-2 bg-[#e50914] text-white text-xs font-medium rounded-md"
          >
            Fetch Live Chart
          </button>
        </div>
      ) : null}

      {/* Grounding Attribution Footer */}
      {activeSnapshot ? (
        <div className="mt-6 pt-4 border-t border-[#f4f1ea]/10 flex flex-wrap items-center justify-between gap-4 text-xs text-[#a19d94]">
          <span className="font-mono-tabular">
            Synced {new Date(activeSnapshot.updatedAtISO).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · Auto-refreshes every {activeSnapshot.ttlMinutes}m
          </span>
          {activeSnapshot.sources.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              <span>Sources:</span>
              {activeSnapshot.sources.slice(0, 3).map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline decoration-[#f4f1ea]/20 hover:text-[#f4f1ea] truncate max-w-[180px]"
                >
                  {src.title}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
