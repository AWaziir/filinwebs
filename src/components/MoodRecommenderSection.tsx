import { Bookmark, BookmarkCheck, Compass, Play, Star } from 'lucide-react';
import { useState } from 'react';
import { safeFetchJson } from '../lib/api';
import type { RecommendationRequest, TitleEntry } from '../types/netflix';
import { MediaPoster } from './MediaPoster';

interface MoodRecommenderSectionProps {
  selectedCountry: string;
  onOpenTitle: (entry: TitleEntry) => void;
  watchlistIds: Set<string>;
  onToggleWatchlist: (entry: TitleEntry) => void;
}

const MOOD_PRESETS = [
  'Edge-of-Seat Thriller',
  'Cozy Weekend Watch',
  'Mind-Bending Sci-Fi',
  'Prestige Drama',
  'True Crime Deep Dive',
  'Smart Comedy',
];

export function MoodRecommenderSection({
  selectedCountry,
  onOpenTitle,
  watchlistIds,
  onToggleWatchlist,
}: MoodRecommenderSectionProps) {
  const [mood, setMood] = useState(MOOD_PRESETS[0]);
  const [maxRuntime, setMaxRuntime] = useState<RecommendationRequest['maxRuntime']>('feature');
  const [format, setFormat] = useState<RecommendationRequest['format']>('any');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<TitleEntry[]>([]);

  async function handleRecommend() {
    setLoading(true);
    setError(null);
    try {
      const data = await safeFetchJson<{ items?: TitleEntry[] }>('/api/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mood,
          maxRuntime,
          format,
          country: selectedCountry,
        } satisfies RecommendationRequest),
      });
      setResults(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recommendation request failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section id="recommender" className="py-14 border-t border-[#f4f1ea]/10">
      <div className="bg-[#121216] border border-[#f4f1ea]/10 rounded-lg p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[#f4f1ea]/10">
          <div className="max-w-2xl">
            <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-2">
              Personalized Concierge
            </p>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-[#f4f1ea] text-balance mb-2">
              Mood & Runtime Recommender
            </h2>
            <p className="text-sm text-[#a19d94] leading-relaxed">
              Match what is currently streaming on Netflix in {selectedCountry} to your exact mood and available watch window.
            </p>
          </div>

          <button
            type="button"
            onClick={handleRecommend}
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-3 bg-[#e50914] hover:bg-[#c81e1e] text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 self-start lg:self-auto"
          >
            <Compass className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Finding Matches...' : 'Find What to Watch'}
          </button>
        </div>

        {/* Criteria Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-6">
          <div className="lg:col-span-6">
            <p className="text-xs uppercase tracking-wider text-[#a19d94] mb-3">
              Select Mood
            </p>
            <div className="flex flex-wrap gap-2">
              {MOOD_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMood(preset)}
                  className={`px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    mood === preset
                      ? 'bg-[#f4f1ea] text-[#0a0a0c] border-[#f4f1ea]'
                      : 'bg-[#18181d] text-[#a19d94] border-[#f4f1ea]/10 hover:text-[#f4f1ea]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3">
            <p className="text-xs uppercase tracking-wider text-[#a19d94] mb-3">
              Available Time
            </p>
            <div className="flex flex-col gap-2">
              {[
                { id: 'short', label: 'Quick Watch (Under 95 min)' },
                { id: 'feature', label: 'Feature Length (~2 hrs)' },
                { id: 'binge', label: 'Multi-Episode Binge' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMaxRuntime(opt.id as RecommendationRequest['maxRuntime'])}
                  className={`px-3.5 py-2 text-left text-xs font-medium rounded-md border transition-colors ${
                    maxRuntime === opt.id
                      ? 'bg-[#f4f1ea] text-[#0a0a0c] border-[#f4f1ea]'
                      : 'bg-[#18181d] text-[#a19d94] border-[#f4f1ea]/10 hover:text-[#f4f1ea]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3">
            <p className="text-xs uppercase tracking-wider text-[#a19d94] mb-3">
              Format
            </p>
            <div className="flex flex-col gap-2">
              {[
                { id: 'any', label: 'Movies & TV Series' },
                { id: 'movie', label: 'Movies Only' },
                { id: 'series', label: 'TV Series Only' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFormat(opt.id as RecommendationRequest['format'])}
                  className={`px-3.5 py-2 text-left text-xs font-medium rounded-md border transition-colors ${
                    format === opt.id
                      ? 'bg-[#f4f1ea] text-[#0a0a0c] border-[#f4f1ea]'
                      : 'bg-[#18181d] text-[#a19d94] border-[#f4f1ea]/10 hover:text-[#f4f1ea]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error ? (
          <div className="mt-6 p-4 border border-[#e50914]/40 bg-[#18181d] rounded-md flex flex-wrap items-center justify-between gap-3 text-sm text-[#f4f1ea]">
            <span>{error}</span>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3.5 py-1.5 bg-[#121216] border border-[#f4f1ea]/20 text-[#f4f1ea] text-xs font-medium rounded hover:border-[#f4f1ea]/50"
              >
                Reload Preview
              </button>
              <button
                type="button"
                onClick={handleRecommend}
                className="px-3.5 py-1.5 bg-[#e50914] text-white text-xs font-medium rounded"
              >
                Retry
              </button>
            </div>
          </div>
        ) : null}

        {loading ? (
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-64 bg-[#18181d] border border-[#f4f1ea]/10 rounded-lg animate-pulse"
              />
            ))}
          </div>
        ) : null}

        {!loading && results.length > 0 ? (
          <div className="mt-8 pt-6 border-t border-[#f4f1ea]/10 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
            {results.map((entry) => {
              const isSaved = watchlistIds.has(entry.id);
              return (
                <article
                  key={entry.id}
                  className="group bg-[#18181d] border border-[#f4f1ea]/10 hover:border-[#f4f1ea]/30 rounded-lg overflow-hidden flex flex-col justify-between transition-colors"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenTitle(entry)}
                      className="relative aspect-video w-full overflow-hidden text-left"
                    >
                      <MediaPoster
                        src={entry.thumbnailUrl}
                        secondarySrc={entry.posterUrl}
                        fallbackAsset="/src/assets/images/hero_editorial_cinema_1796630293685.jpg"
                        title={entry.title}
                        mediaType={entry.mediaType}
                        className="w-full h-full"
                      />
                      {entry.posterUrl && entry.posterUrl !== entry.thumbnailUrl ? (
                        <span className="absolute bottom-2 right-2 w-10 aspect-[2/3] rounded overflow-hidden border border-[#f4f1ea]/25 shadow-lg">
                          <MediaPoster
                            src={entry.posterUrl}
                            secondarySrc={entry.thumbnailUrl}
                            title={entry.title}
                            mediaType={entry.mediaType}
                            className="w-full h-full"
                          />
                        </span>
                      ) : null}
                    </button>
                    <div className="p-4">
                      <p className="text-[11px] font-mono-tabular text-[#a19d94] mb-1 flex flex-wrap items-center gap-x-1.5">
                        <span>{entry.mediaType === 'series' ? 'Series' : 'Film'}</span>
                        <span>· {entry.runtimeLabel}</span>
                        {entry.rating ? (
                          <span className="inline-flex items-center gap-0.5 text-[#f4f1ea]">
                            · <Star className="w-3 h-3 text-[#e50914] fill-current" /> {entry.rating}
                          </span>
                        ) : null}
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenTitle(entry)}
                        className="text-left"
                      >
                        <h3 className="font-editorial text-lg font-medium text-[#f4f1ea] group-hover:text-[#e50914] transition-colors leading-snug mb-1">
                          {entry.title}
                        </h3>
                      </button>
                      <p className="text-[11px] font-mono-tabular text-[#a19d94] mb-2">
                        {entry.releaseLabel}
                        {entry.maturityRating ? ` · ${entry.maturityRating}` : ''}
                      </p>
                      <p className="text-xs text-[#a19d94] leading-relaxed line-clamp-3">
                        {entry.matchReason || entry.logline}
                      </p>
                    </div>
                  </div>

                  <div className="px-4 py-3 border-t border-[#f4f1ea]/10 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => onOpenTitle(entry)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f4f1ea] hover:text-[#e50914]"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      Trailer & Story
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleWatchlist(entry)}
                      className="inline-flex items-center gap-1 text-xs text-[#a19d94] hover:text-[#f4f1ea]"
                    >
                      {isSaved ? (
                        <BookmarkCheck className="w-4 h-4 text-[#e50914]" />
                      ) : (
                        <Bookmark className="w-4 h-4" />
                      )}
                      {isSaved ? 'Saved' : 'Save'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : null}
      </div>
    </section>
  );
}
