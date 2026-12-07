import type { User } from 'firebase/auth';
import { LogIn, LogOut, Play, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WatchlistItem, WatchlistStatus } from '../types/netflix';
import { MediaPoster } from './MediaPoster';

interface WatchlistDrawerProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  items: WatchlistItem[];
  onUpdateStatus: (item: WatchlistItem, status: WatchlistStatus) => Promise<void>;
  onRemoveItem: (titleId: string) => Promise<void>;
  onOpenWatchlistTitle: (item: WatchlistItem) => void;
}

export function WatchlistDrawer({
  open,
  onClose,
  user,
  onSignIn,
  onSignOut,
  items,
  onUpdateStatus,
  onRemoveItem,
  onOpenWatchlistTitle,
}: WatchlistDrawerProps) {
  const [filter, setFilter] = useState<'all' | WatchlistStatus>('all');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const filtered = items.filter((item) => (filter === 'all' ? true : item.status === filter));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Personal Watchlist and Account"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#121216] border-l border-[#f4f1ea]/15 h-full flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-6 border-b border-[#f4f1ea]/10 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-widest text-[#a19d94]">
              Personal Queue
            </p>
            <h2 className="font-editorial text-2xl font-semibold text-[#f4f1ea]">
              Your Watchlist
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close watchlist"
            className="w-9 h-9 rounded-full bg-[#18181d] border border-[#f4f1ea]/15 text-[#f4f1ea] flex items-center justify-center hover:bg-[#e50914] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Account Strip */}
        <div className="px-6 py-4 bg-[#18181d] border-b border-[#f4f1ea]/10 flex items-center justify-between gap-3">
          {user ? (
            <>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#f4f1ea] truncate">
                  {user.displayName || 'Cinema Member'}
                </p>
                <p className="text-xs text-[#a19d94] font-mono-tabular">
                  {items.length} saved {items.length === 1 ? 'title' : 'titles'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#f4f1ea]/15 rounded text-xs text-[#a19d94] hover:text-[#f4f1ea] whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </>
          ) : (
            <div className="w-full flex items-center justify-between gap-3">
              <span className="text-xs text-[#a19d94]">
                Sign in to sync your watchlist in the cloud.
              </span>
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#f4f1ea] text-[#0a0a0c] text-xs font-semibold rounded hover:bg-white whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            </div>
          )}
        </div>

        {/* Filter Tabs */}
        {user ? (
          <div className="px-6 py-3 border-b border-[#f4f1ea]/10 flex items-center gap-1.5 overflow-x-auto">
            {[
              { id: 'all', label: 'All' },
              { id: 'want_to_watch', label: 'Want to Watch' },
              { id: 'watching', label: 'Watching' },
              { id: 'completed', label: 'Finished' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id as 'all' | WatchlistStatus)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-[#e50914] text-white'
                    : 'text-[#a19d94] hover:text-[#f4f1ea]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : null}

        {/* Watchlist Items */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {!user ? (
            <div className="text-center py-12 space-y-3">
              <p className="font-editorial text-lg text-[#f4f1ea]">
                Your cloud watchlist awaits
              </p>
              <p className="text-xs text-[#a19d94] leading-relaxed max-w-xs mx-auto">
                Bookmark upcoming Netflix premieres, track weekly Top 10 picks, and organize what you are watching.
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12 space-y-2">
              <p className="font-editorial text-lg text-[#f4f1ea]">Nothing saved here yet</p>
              <p className="text-xs text-[#a19d94]">
                Click the bookmark icon on any movie, series, or upcoming countdown to save it here.
              </p>
            </div>
          ) : (
            filtered.map((item) => (
              <div
                key={item.titleId}
                className="flex gap-3.5 p-3 bg-[#18181d] border border-[#f4f1ea]/10 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => {
                    onOpenWatchlistTitle(item);
                    onClose();
                  }}
                  className="w-24 aspect-video rounded overflow-hidden shrink-0"
                >
                  <MediaPoster
                    src={item.thumbnailUrl}
                    fallbackAsset="/src/assets/images/hero_editorial_cinema_1796630293685.jpg"
                    title={item.title}
                    mediaType={item.mediaType}
                    className="w-full h-full"
                  />
                </button>

                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenWatchlistTitle(item);
                        onClose();
                      }}
                      className="text-left min-w-0"
                    >
                      <h3 className="font-editorial text-base font-medium text-[#f4f1ea] truncate hover:text-[#e50914]">
                        {item.title}
                      </h3>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onRemoveItem(item.titleId)}
                      aria-label={`Remove ${item.title}`}
                      className="text-[#a19d94] hover:text-[#e50914] p-1 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p className="text-[11px] font-mono-tabular text-[#a19d94] truncate">
                    {item.mediaType === 'series' ? 'Series' : 'Film'} · {item.runtimeLabel}
                  </p>

                  <div className="flex items-center justify-between gap-2 mt-2">
                    <select
                      aria-label={`Status for ${item.title}`}
                      value={item.status}
                      onChange={(e) =>
                        void onUpdateStatus(item, e.target.value as WatchlistStatus)
                      }
                      className="px-2 py-1 bg-[#121216] border border-[#f4f1ea]/15 text-[11px] text-[#f4f1ea] rounded"
                    >
                      <option value="want_to_watch">Want to Watch</option>
                      <option value="watching">Watching</option>
                      <option value="completed">Finished</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        onOpenWatchlistTitle(item);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-[#f4f1ea] hover:text-[#e50914]"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      Trailer
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
