import type { User } from 'firebase/auth';
import {
  Bookmark,
  BookmarkCheck,
  Globe,
  Play,
  RefreshCw,
  Star,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdPlacement, ensureAdSenseScript } from './components/AdPlacement';
import { EditorialInfoPage } from './components/EditorialInfoPage';
import { ForumsSection } from './components/ForumsSection';
import { MediaPoster } from './components/MediaPoster';
import { MoodRecommenderSection } from './components/MoodRecommenderSection';
import { NewsArticlePage } from './components/NewsArticlePage';
import { NewsSection } from './components/NewsSection';
import { TitleDetailPage } from './components/TitleDetailPage';
import { Top10ChartsSection } from './components/Top10ChartsSection';
import { UpcomingReleasesSection } from './components/UpcomingReleasesSection';
import { WatchlistDrawer } from './components/WatchlistDrawer';
import { safeFetchJson } from './lib/api';
import { applyPageSeo } from './lib/seo';
import {
  fetchUserWatchlist,
  readCatalogSnapshotFromCloud,
  removeWatchlistItem,
  saveCatalogSnapshotToCloud,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  updatePreferredCountry,
  upsertWatchlistItem,
} from './lib/firebase';
import {
  CatalogResponse,
  NewsArticle,
  SUPPORTED_COUNTRIES,
  StaticPageSlug,
  SyncSection,
  TitleEntry,
  WatchlistItem,
  WatchlistStatus,
} from './types/netflix';

type AppRoute =
  | { kind: 'home' }
  | { kind: 'title'; slug: string }
  | { kind: 'news'; slug: string }
  | { kind: 'static'; page: StaticPageSlug };

function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean.startsWith('/title/')) {
    const slug = decodeURIComponent(clean.slice('/title/'.length));
    if (slug) return { kind: 'title', slug };
  }
  if (clean.startsWith('/news/')) {
    const slug = decodeURIComponent(clean.slice('/news/'.length));
    if (slug) return { kind: 'news', slug };
  }
  if (
    clean === '/about' ||
    clean === '/privacy' ||
    clean === '/terms' ||
    clean === '/contact'
  ) {
    return { kind: 'static', page: clean.slice(1) as StaticPageSlug };
  }
  return { kind: 'home' };
}

interface SectionState {
  data: CatalogResponse | null;
  loading: boolean;
  error: string | null;
}

const INITIAL_SECTION_STATE: SectionState = {
  data: null,
  loading: true,
  error: null,
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<string>('Global');
  const [chartMode, setChartMode] = useState<'weekly' | 'yearly'>('weekly');
  const [selectedYear, setSelectedYear] = useState<string>('2026');
  const [thisWeekFilter, setThisWeekFilter] = useState<'all' | 'movie' | 'series'>('all');

  const [thisWeekState, setThisWeekState] = useState<SectionState>(INITIAL_SECTION_STATE);
  const [upcomingState, setUpcomingState] = useState<SectionState>(INITIAL_SECTION_STATE);
  const [weeklyTop10State, setWeeklyTop10State] = useState<SectionState>(INITIAL_SECTION_STATE);
  const [yearlyTop10State, setYearlyTop10State] = useState<SectionState>(INITIAL_SECTION_STATE);
  const [newsState, setNewsState] = useState<SectionState>(INITIAL_SECTION_STATE);

  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname));
  const [selectedTitleEntry, setSelectedTitleEntry] = useState<TitleEntry | null>(
    () => (window.history.state?.titleEntry as TitleEntry | undefined) || null
  );
  const [selectedNewsArticle, setSelectedNewsArticle] = useState<NewsArticle | null>(
    () => (window.history.state?.newsArticle as NewsArticle | undefined) || null
  );
  const [forumPrefillTitle, setForumPrefillTitle] = useState<string | undefined>(undefined);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      setRoute(parseRoute(window.location.pathname));
      setSelectedTitleEntry((event.state?.titleEntry as TitleEntry | undefined) || null);
      setSelectedNewsArticle((event.state?.newsArticle as NewsArticle | undefined) || null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const clientId = import.meta.env.VITE_ADSENSE_CLIENT_ID as string | undefined;
    if (clientId) {
      ensureAdSenseScript(clientId);
    }
  }, []);

  useEffect(() => {
    if (route.kind === 'home') {
      applyPageSeo({
        title: 'CinePulse Weekly — Netflix This Week, Top 10 & Upcoming Premieres',
        description:
          'Independent weekly Netflix streaming guide with live global and country Top 10 charts, upcoming premiere countdowns, verified trailers, news, and community forums.',
        path: '/',
        type: 'website',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: 'CinePulse Weekly',
          description:
            'Independent weekly Netflix streaming guide with live global and country Top 10 charts, upcoming premiere countdowns, verified trailers, news, and community forums.',
        },
      });
    }
  }, [route.kind]);

  // Watch auth state and load personal watchlist
  useEffect(() => {
    const unsub = subscribeAuth((nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        void fetchUserWatchlist(nextUser.uid)
          .then(setWatchlist)
          .catch(() => setWatchlist([]));
      } else {
        setWatchlist([]);
      }
    });
    return unsub;
  }, []);

  const loadSection = useCallback(
    async (
      section: SyncSection,
      scope: string,
      setter: React.Dispatch<React.SetStateAction<SectionState>>,
      forceRefresh = false
    ) => {
      setter((prev) => ({ ...prev, loading: true, error: null }));

      if (!forceRefresh) {
        const cloudSnap = await readCatalogSnapshotFromCloud(section, scope);
        if (cloudSnap && cloudSnap.items.length > 0) {
          setter({ data: cloudSnap, loading: false, error: null });
          const expired = Date.now() >= Date.parse(cloudSnap.nextRefreshAtISO);
          if (!expired) {
            return;
          }
          // Continue in background to refresh stale snapshot
          setter((prev) => ({ ...prev, loading: true }));
        }
      }

      try {
        const endpoint = forceRefresh
          ? `/api/sync/${section}`
          : `/api/catalog/${section}?scope=${encodeURIComponent(scope)}`;
        const snapshot = await safeFetchJson<CatalogResponse>(endpoint, {
          method: forceRefresh ? 'POST' : 'GET',
          headers: forceRefresh ? { 'Content-Type': 'application/json' } : undefined,
          body: forceRefresh ? JSON.stringify({ scope }) : undefined,
        });
        setter({ data: snapshot, loading: false, error: null });
        if (!snapshot.fromCache) {
          void saveCatalogSnapshotToCloud(snapshot).catch(() => {});
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach live catalog server.';
        setter((prev) => ({
          data: prev.data,
          loading: false,
          error: message,
        }));
      }
    },
    []
  );

  // Initial & regional sequential sync to avoid concurrent rate-limit spikes
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadSection('releases-this-week', selectedCountry, setThisWeekState);
      if (!cancelled) {
        await loadSection('weekly-top10', selectedCountry, setWeeklyTop10State);
      }
      if (!cancelled) {
        await loadSection('releases-next-week', 'Global', setUpcomingState);
      }
      if (!cancelled) {
        await loadSection('news-feed', 'Global', setNewsState);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedCountry, loadSection]);

  useEffect(() => {
    if (chartMode === 'yearly') {
      void loadSection('yearly-top10', selectedYear, setYearlyTop10State);
    }
  }, [chartMode, selectedYear, loadSection]);

  // Autonomous client-side periodic check every 15 minutes
  useEffect(() => {
    const interval = window.setInterval(() => {
      void loadSection('releases-this-week', selectedCountry, setThisWeekState);
      void loadSection('weekly-top10', selectedCountry, setWeeklyTop10State);
      void loadSection('releases-next-week', 'Global', setUpcomingState);
      void loadSection('news-feed', 'Global', setNewsState);
    }, 15 * 60_000);
    return () => window.clearInterval(interval);
  }, [selectedCountry, loadSection]);

  const handleRefreshAll = useCallback(() => {
    void loadSection('releases-this-week', selectedCountry, setThisWeekState, true);
    void loadSection('weekly-top10', selectedCountry, setWeeklyTop10State, true);
    void loadSection('releases-next-week', 'Global', setUpcomingState, true);
    void loadSection('news-feed', 'Global', setNewsState, true);
    if (chartMode === 'yearly') {
      void loadSection('yearly-top10', selectedYear, setYearlyTop10State, true);
    }
  }, [selectedCountry, selectedYear, chartMode, loadSection]);

  const handleCountryChange = (nextCountry: string) => {
    setSelectedCountry(nextCountry);
    if (user) {
      void updatePreferredCountry(user.uid, nextCountry);
    }
  };

  const handleSignIn = async () => {
    setAuthNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Google Sign-In was cancelled.');
    }
  };

  const watchlistMap = useMemo(() => {
    const map = new Map<string, WatchlistItem>();
    for (const item of watchlist) {
      map.set(item.titleId, item);
    }
    return map;
  }, [watchlist]);

  const watchlistIds = useMemo(() => new Set(watchlistMap.keys()), [watchlistMap]);

  const handleToggleWatchlist = async (entry: TitleEntry, explicitStatus?: WatchlistStatus) => {
    if (!user) {
      setWatchlistOpen(true);
      return;
    }
    const existing = watchlistMap.get(entry.id);
    if (existing && !explicitStatus) {
      await removeWatchlistItem(user.uid, entry.id);
      setWatchlist((prev) => prev.filter((item) => item.titleId !== entry.id));
    } else {
      const nextStatus = explicitStatus || existing?.status || 'want_to_watch';
      await upsertWatchlistItem(user.uid, entry, nextStatus);
      const updated = await fetchUserWatchlist(user.uid);
      setWatchlist(updated);
    }
  };

  const navigateToTitle = useCallback((entry: TitleEntry) => {
    const slug = encodeURIComponent(entry.id);
    setSelectedTitleEntry(entry);
    setRoute({ kind: 'title', slug: entry.id });
    window.history.pushState({ titleEntry: entry }, '', `/title/${slug}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToNews = useCallback((article: NewsArticle) => {
    const slug = encodeURIComponent(article.id);
    setSelectedNewsArticle(article);
    setRoute({ kind: 'news', slug: article.id });
    window.history.pushState({ newsArticle: article }, '', `/news/${slug}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToStatic = useCallback((page: StaticPageSlug) => {
    setRoute({ kind: 'static', page });
    window.history.pushState({}, '', `/${page}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateHomeAndScroll = useCallback(
    (sectionId?: string) => {
      const wasHome = route.kind === 'home';
      if (!wasHome) {
        setRoute({ kind: 'home' });
        window.history.pushState({}, '', '/');
      }
      if (sectionId) {
        window.setTimeout(
          () => {
            const el = document.getElementById(sectionId);
            el?.scrollIntoView({ behavior: 'smooth' });
          },
          wasHome ? 0 : 80
        );
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [route.kind]
  );

  const handleOpenWatchlistTitle = (item: WatchlistItem) => {
    setWatchlistOpen(false);
    navigateToTitle({
      id: item.titleId,
      title: item.title,
      mediaType: item.mediaType,
      releaseDateISO: item.releaseDateISO || new Date().toISOString(),
      releaseLabel: item.releaseDateISO ? item.releaseDateISO.slice(0, 10) : 'Streaming on Netflix',
      runtimeLabel: item.runtimeLabel || 'Feature',
      logline: 'Saved in your personal watchlist.',
      fullStory: 'Read the full editorial guide, watch the verified trailer, and explore similar titles.',
      cast: [],
      genres: item.genres || ['Drama'],
      youtubeTrailerId: item.youtubeTrailerId || '',
      youtubeSearchQuery: `${item.title} Netflix official trailer`,
      thumbnailUrl: item.thumbnailUrl || '',
    });
  };

  const handleDiscussInForum = (title: string) => {
    setForumPrefillTitle(title);
    navigateHomeAndScroll('forums');
  };

  const thisWeekEntries = (thisWeekState.data?.items || []) as TitleEntry[];
  const heroSpotlight = thisWeekEntries[0] || null;

  const resolvedTitleEntry = useMemo(() => {
    if (route.kind !== 'title') return null;
    if (selectedTitleEntry && selectedTitleEntry.id === route.slug) {
      return selectedTitleEntry;
    }
    const pools = [
      ...(thisWeekState.data?.items || []),
      ...(weeklyTop10State.data?.items || []),
      ...(yearlyTop10State.data?.items || []),
      ...(upcomingState.data?.items || []),
    ] as TitleEntry[];
    return pools.find((item) => item.id === route.slug) || null;
  }, [
    route,
    selectedTitleEntry,
    thisWeekState.data,
    weeklyTop10State.data,
    yearlyTop10State.data,
    upcomingState.data,
  ]);

  const resolvedNewsArticle = useMemo(() => {
    if (route.kind !== 'news') return null;
    if (selectedNewsArticle && selectedNewsArticle.id === route.slug) {
      return selectedNewsArticle;
    }
    const articles = (newsState.data?.items || []) as NewsArticle[];
    return articles.find((a) => a.id === route.slug) || null;
  }, [route, selectedNewsArticle, newsState.data]);
  const filteredThisWeek = thisWeekEntries
    .slice(1)
    .filter((item) => (thisWeekFilter === 'all' ? true : item.mediaType === thisWeekFilter));

  const anySyncing =
    thisWeekState.loading ||
    upcomingState.loading ||
    weeklyTop10State.loading ||
    newsState.loading;

  return (
    <div id="top" className="min-h-screen overflow-x-hidden bg-[#0a0a0c] text-[#f4f1ea]">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[#0a0a0c]/95 backdrop-blur-md border-b border-[#f4f1ea]/10">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark with Logo */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigateHomeAndScroll();
            }}
            className="flex items-center gap-2.5 font-editorial text-xl sm:text-2xl font-bold tracking-tight text-[#f4f1ea] whitespace-nowrap shrink-0 group"
          >
            <span className="w-8 h-8 rounded-md overflow-hidden bg-black border border-[#f4f1ea]/15 shrink-0 flex items-center justify-center">
              <img
                src="/assets/aistudio/logo_web_4a309f53.png"
                alt="NetflixThisWeek Logo"
                className="w-full h-full object-cover"
              />
            </span>
            <span>
              Netflix<span className="text-[#e50914]">ThisWeek</span>
            </span>
          </a>

          {/* Zone 2: 5 Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#a19d94]">
            <a
              href="/#this-week"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('this-week');
              }}
              className="hover:text-[#f4f1ea] transition-colors whitespace-nowrap shrink-0"
            >
              This Week
            </a>
            <a
              href="/#top-10"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('top-10');
              }}
              className="hover:text-[#f4f1ea] transition-colors whitespace-nowrap shrink-0"
            >
              Top 10
            </a>
            <a
              href="/#upcoming"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('upcoming');
              }}
              className="hover:text-[#f4f1ea] transition-colors whitespace-nowrap shrink-0"
            >
              Upcoming
            </a>
            <a
              href="/#news"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('news');
              }}
              className="hover:text-[#f4f1ea] transition-colors whitespace-nowrap shrink-0"
            >
              News
            </a>
            <a
              href="/#forums"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('forums');
              }}
              className="hover:text-[#f4f1ea] transition-colors whitespace-nowrap shrink-0"
            >
              Forums
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setWatchlistOpen(true)}
              className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 bg-[#e50914] hover:bg-[#c81e1e] text-white text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Bookmark className="w-3.5 h-3.5" />
              {user ? `Watchlist (${watchlist.length})` : 'Watchlist'}
            </button>
          </div>
        </div>

        {/* Mobile Quick Navigation Strip */}
        <nav
          aria-label="Mobile sections"
          className="md:hidden border-t border-[#f4f1ea]/10 px-4 py-2 flex items-center gap-5 overflow-x-auto text-xs font-medium text-[#a19d94]"
        >
          <a
            href="/#this-week"
            onClick={(e) => {
              e.preventDefault();
              navigateHomeAndScroll('this-week');
            }}
            className="hover:text-[#f4f1ea] whitespace-nowrap shrink-0 py-1"
          >
            This Week
          </a>
          <a
            href="/#top-10"
            onClick={(e) => {
              e.preventDefault();
              navigateHomeAndScroll('top-10');
            }}
            className="hover:text-[#f4f1ea] whitespace-nowrap shrink-0 py-1"
          >
            Top 10
          </a>
          <a
            href="/#upcoming"
            onClick={(e) => {
              e.preventDefault();
              navigateHomeAndScroll('upcoming');
            }}
            className="hover:text-[#f4f1ea] whitespace-nowrap shrink-0 py-1"
          >
            Upcoming
          </a>
          <a
            href="/#news"
            onClick={(e) => {
              e.preventDefault();
              navigateHomeAndScroll('news');
            }}
            className="hover:text-[#f4f1ea] whitespace-nowrap shrink-0 py-1"
          >
            News
          </a>
          <a
            href="/#forums"
            onClick={(e) => {
              e.preventDefault();
              navigateHomeAndScroll('forums');
            }}
            className="hover:text-[#f4f1ea] whitespace-nowrap shrink-0 py-1"
          >
            Forums
          </a>
        </nav>
      </header>

      <main className="max-w-[1320px] mx-auto px-4 sm:px-8">
        {authNotice ? (
          <div className="mt-4 p-3 bg-[#18181d] border border-[#e50914]/40 rounded-md text-xs text-[#f4f1ea] flex items-center justify-between">
            <span>{authNotice}</span>
            <button
              type="button"
              onClick={() => setAuthNotice(null)}
              className="text-[#a19d94] hover:text-[#f4f1ea]"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {route.kind === 'title' ? (
          <TitleDetailPage
            slug={route.slug}
            initialEntry={resolvedTitleEntry}
            watchlistIds={watchlistIds}
            getWatchlistStatus={(id) => watchlistMap.get(id)?.status}
            onToggleWatchlist={(entry, status) => void handleToggleWatchlist(entry, status)}
            onNavigateHome={() => navigateHomeAndScroll()}
            onOpenTitle={navigateToTitle}
            onDiscussInForum={handleDiscussInForum}
          />
        ) : route.kind === 'news' ? (
          <NewsArticlePage
            slug={route.slug}
            initialArticle={resolvedNewsArticle}
            relatedTitles={thisWeekEntries}
            onNavigateHome={() => navigateHomeAndScroll('news')}
            onOpenTitle={navigateToTitle}
            onOpenArticle={navigateToNews}
          />
        ) : route.kind === 'static' ? (
          <EditorialInfoPage
            page={route.page}
            onNavigateHome={() => navigateHomeAndScroll()}
          />
        ) : (
          <>

        {/* Editorial Workspace Toolbar */}
        <div className="py-4 border-b border-[#f4f1ea]/10 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-[#a19d94]">
            <div className="flex items-center gap-2">
              <Globe className="w-3.5 h-3.5 text-[#f4f1ea]" />
              <label htmlFor="global-region-select" className="whitespace-nowrap">
                Edition:
              </label>
              <select
                id="global-region-select"
                value={selectedCountry}
                onChange={(e) => handleCountryChange(e.target.value)}
                className="bg-[#121216] border border-[#f4f1ea]/15 text-[#f4f1ea] px-2.5 py-1.5 rounded text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e50914]"
              >
                {SUPPORTED_COUNTRIES.map((country) => (
                  <option key={country} value={country}>
                    {country}
                  </option>
                ))}
              </select>
            </div>


          </div>

          <div className="flex items-center gap-3">
            <a
              href="#recommender"
              className="px-3 py-1.5 bg-[#121216] border border-[#f4f1ea]/15 hover:border-[#f4f1ea]/40 text-[#f4f1ea] rounded text-xs whitespace-nowrap"
            >
              Mood Recommender
            </a>
            <button
              type="button"
              onClick={handleRefreshAll}
              disabled={anySyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#121216] border border-[#f4f1ea]/15 hover:border-[#f4f1ea]/40 text-[#f4f1ea] rounded text-xs whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${anySyncing ? 'animate-spin' : ''}`} />
              {anySyncing ? 'Refreshing Web Data...' : 'Refresh All'}
            </button>
          </div>
        </div>

        {/* Hero Cover & Lead Spotlight */}
        <section className="py-10 sm:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between space-y-6">
              <div>
                <p className="text-xs font-mono-tabular uppercase tracking-widest text-[#a19d94] mb-3">
                  Netflix This Week · {selectedCountry} Edition
                </p>
                <h1 className="font-editorial text-3xl sm:text-5xl lg:text-[56px] font-semibold text-[#f4f1ea] leading-[1.08] text-balance mb-5">
                  {heroSpotlight
                    ? heroSpotlight.title
                    : 'What Is Streaming on Netflix This Week'}
                </h1>
                <p className="text-base sm:text-lg text-[#a19d94] leading-relaxed max-w-2xl">
                  {heroSpotlight
                    ? heroSpotlight.logline
                    : 'Tracking live global Top 10 charts, upcoming premiere countdowns, verified trailers, and community discussions updated directly from the web.'}
                </p>
              </div>

              {heroSpotlight ? (
                <div className="space-y-5">
                  <p className="text-xs font-mono-tabular text-[#a19d94] flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{heroSpotlight.mediaType === 'series' ? 'TV Series' : 'Feature Film'}</span>
                    <span>· {heroSpotlight.runtimeLabel}</span>
                    {heroSpotlight.rating ? (
                      <span className="inline-flex items-center gap-1 text-[#f4f1ea]">
                        · <Star className="w-3.5 h-3.5 text-[#e50914] fill-current" />{' '}
                        {heroSpotlight.rating}
                      </span>
                    ) : null}
                    {heroSpotlight.maturityRating ? (
                      <span>· {heroSpotlight.maturityRating}</span>
                    ) : null}
                    <span>· {heroSpotlight.releaseLabel}</span>
                    <span>· {heroSpotlight.genres.slice(0, 3).join(' / ')}</span>
                  </p>
                  <p className="text-sm text-[#a19d94] leading-relaxed line-clamp-3 max-w-2xl">
                    {heroSpotlight.fullStory}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => navigateToTitle(heroSpotlight)}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-[#e50914] hover:bg-[#c81e1e] text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      Watch Trailer & Read Full Story
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleWatchlist(heroSpotlight)}
                      className="inline-flex items-center gap-2 px-4 py-3 bg-[#121216] border border-[#f4f1ea]/15 hover:border-[#f4f1ea]/40 text-sm font-medium text-[#f4f1ea] rounded-md transition-colors whitespace-nowrap"
                    >
                      {watchlistIds.has(heroSpotlight.id) ? (
                        <BookmarkCheck className="w-4 h-4 text-[#e50914]" />
                      ) : (
                        <Bookmark className="w-4 h-4" />
                      )}
                      {watchlistIds.has(heroSpotlight.id) ? 'Saved to Watchlist' : 'Save to Watchlist'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="h-32 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg animate-pulse" />
              )}
            </div>

            <div className="lg:col-span-5">
              <button
                type="button"
                onClick={() => heroSpotlight && navigateToTitle(heroSpotlight)}
                className="group relative w-full h-full min-h-[220px] sm:min-h-[280px] rounded-lg overflow-hidden border border-[#f4f1ea]/10 block text-left"
              >
                <MediaPoster
                  src={heroSpotlight?.thumbnailUrl}
                  secondarySrc={heroSpotlight?.posterUrl}
                  fallbackAsset="/src/assets/images/hero_editorial_cinema_1796630293685.jpg"
                  title={heroSpotlight?.title || 'CinePulse Weekly Spotlight'}
                  mediaType={heroSpotlight?.mediaType}
                  className="w-full h-full lg:h-full"
                />
                {heroSpotlight ? (
                  <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between gap-3">
                    <div className="flex items-end gap-3">
                      {heroSpotlight.posterUrl &&
                      heroSpotlight.posterUrl !== heroSpotlight.thumbnailUrl ? (
                        <span className="hidden sm:block w-16 aspect-[2/3] rounded overflow-hidden border border-[#f4f1ea]/25 shadow-2xl shrink-0">
                          <MediaPoster
                            src={heroSpotlight.posterUrl}
                            secondarySrc={heroSpotlight.thumbnailUrl}
                            title={`${heroSpotlight.title} Poster`}
                            mediaType={heroSpotlight.mediaType}
                            className="w-full h-full"
                          />
                        </span>
                      ) : null}
                      <span className="text-xs font-mono-tabular text-[#f4f1ea] bg-black/80 px-3 py-1.5 rounded border border-[#f4f1ea]/15">
                        {heroSpotlight.releaseLabel} · {heroSpotlight.runtimeLabel}
                      </span>
                    </div>
                    <span className="w-10 h-10 rounded-full bg-[#e50914] text-white flex items-center justify-center shrink-0">
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </span>
                  </div>
                ) : null}
              </button>
            </div>
          </div>
        </section>

        {/* This Week on Netflix Grid */}
        <section id="this-week" className="py-12 border-t border-[#f4f1ea]/10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-2">
                Weekly Guide
              </p>
              <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#f4f1ea] text-balance">
                New & Notable on Netflix This Week
              </h2>
            </div>

            <div className="flex items-center gap-3">
              <div className="inline-flex p-1 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg">
                {(['all', 'movie', 'series'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setThisWeekFilter(tab)}
                    className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      thisWeekFilter === tab
                        ? 'bg-[#f4f1ea] text-[#0a0a0c]'
                        : 'text-[#a19d94] hover:text-[#f4f1ea]'
                    }`}
                  >
                    {tab === 'all' ? 'All' : tab === 'movie' ? 'Movies' : 'TV Series'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {thisWeekState.error ? (
            <div className="p-6 border border-[#e50914]/40 bg-[#18181d] rounded-lg flex flex-wrap items-center justify-between gap-4 mb-6">
              <p className="text-sm text-[#f4f1ea]">{thisWeekState.error}</p>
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
                  onClick={() =>
                    void loadSection('releases-this-week', selectedCountry, setThisWeekState, true)
                  }
                  className="px-4 py-2 bg-[#e50914] text-white text-xs font-medium rounded-md whitespace-nowrap"
                >
                  Retry Sync
                </button>
              </div>
            </div>
          ) : null}

          {thisWeekState.loading && filteredThisWeek.length === 0 ? (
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
              {filteredThisWeek.map((entry) => {
                const isSaved = watchlistIds.has(entry.id);
                return (
                  <article
                    key={entry.id}
                    className="group bg-[#121216] border border-[#f4f1ea]/10 hover:border-[#f4f1ea]/25 rounded-lg overflow-hidden flex flex-col justify-between transition-colors"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => navigateToTitle(entry)}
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
                        <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2">
                          <span className="text-[11px] font-mono-tabular text-[#f4f1ea] bg-black/80 px-2 py-0.5 rounded border border-[#f4f1ea]/15">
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
                      <div className="p-5">
                        <p className="text-xs font-mono-tabular text-[#a19d94] mb-1.5 flex flex-wrap items-center gap-x-2">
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
                          onClick={() => navigateToTitle(entry)}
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
                    </div>

                    <div className="px-5 py-3.5 border-t border-[#f4f1ea]/10 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => navigateToTitle(entry)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f4f1ea] hover:text-[#e50914]"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Read Full Guide & Trailer
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleWatchlist(entry)}
                        className="inline-flex items-center gap-1.5 text-xs text-[#a19d94] hover:text-[#f4f1ea]"
                      >
                        {isSaved ? (
                          <BookmarkCheck className="w-4 h-4 text-[#e50914]" />
                        ) : (
                          <Bookmark className="w-4 h-4" />
                        )}
                        {isSaved ? 'In Watchlist' : 'Watchlist'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Top 10 Weekly (by Country) & Top 10 Archive (by Year) */}
        <Top10ChartsSection
          chartMode={chartMode}
          onChartModeChange={setChartMode}
          selectedCountry={selectedCountry}
          onCountryChange={handleCountryChange}
          selectedYear={selectedYear}
          onYearChange={setSelectedYear}
          weeklySnapshot={weeklyTop10State.data}
          yearlySnapshot={yearlyTop10State.data}
          loadingWeekly={weeklyTop10State.loading}
          loadingYearly={yearlyTop10State.loading}
          errorWeekly={weeklyTop10State.error}
          errorYearly={yearlyTop10State.error}
          onRefreshWeekly={() =>
            void loadSection('weekly-top10', selectedCountry, setWeeklyTop10State, true)
          }
          onRefreshYearly={() =>
            void loadSection('yearly-top10', selectedYear, setYearlyTop10State, true)
          }
          onOpenTitle={navigateToTitle}
          watchlistIds={watchlistIds}
          onToggleWatchlist={(entry) => void handleToggleWatchlist(entry)}
        />

        <AdPlacement variant="leaderboard" />

        {/* Upcoming Releases & Live Countdowns */}
        <UpcomingReleasesSection
          snapshot={upcomingState.data}
          loading={upcomingState.loading}
          error={upcomingState.error}
          onRefresh={() =>
            void loadSection('releases-next-week', 'Global', setUpcomingState, true)
          }
          onOpenTitle={navigateToTitle}
          watchlistIds={watchlistIds}
          onToggleWatchlist={(entry) => void handleToggleWatchlist(entry)}
        />

        {/* Mood & Runtime Personalized Recommender */}
        <MoodRecommenderSection
          selectedCountry={selectedCountry}
          onOpenTitle={navigateToTitle}
          watchlistIds={watchlistIds}
          onToggleWatchlist={(entry) => void handleToggleWatchlist(entry)}
        />

        <AdPlacement variant="leaderboard" />

        {/* Editorial Newsroom */}
        <NewsSection
          snapshot={newsState.data}
          loading={newsState.loading}
          error={newsState.error}
          onRefresh={() => void loadSection('news-feed', 'Global', setNewsState, true)}
          onOpenArticle={navigateToNews}
        />

        {/* Interactive Community Forums */}
        <ForumsSection
          user={user}
          onSignIn={handleSignIn}
          prefillMediaTitle={forumPrefillTitle}
          onClearPrefill={() => setForumPrefillTitle(undefined)}
        />
          </>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#f4f1ea]/10 mt-10 py-10">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 text-xs text-[#a19d94]">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded overflow-hidden bg-black border border-[#f4f1ea]/15 shrink-0 flex items-center justify-center">
                <img
                  src="/assets/aistudio/logo_web_4a309f53.png"
                  alt="NetflixThisWeek Logo"
                  className="w-full h-full object-cover"
                />
              </span>
              <span className="font-editorial text-lg font-semibold text-[#f4f1ea]">
                Netflix<span className="text-[#e50914]">ThisWeek</span>
              </span>
            </div>
            <p className="max-w-md">
              Independent weekly streaming guide · Auto-updated from live web sources with embedded YouTube trailers. Not affiliated with Netflix, Inc.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <a
              href="/#this-week"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('this-week');
              }}
              className="hover:text-[#f4f1ea]"
            >
              This Week
            </a>
            <a
              href="/#top-10"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('top-10');
              }}
              className="hover:text-[#f4f1ea]"
            >
              Top 10
            </a>
            <a
              href="/#upcoming"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('upcoming');
              }}
              className="hover:text-[#f4f1ea]"
            >
              Upcoming
            </a>
            <a
              href="/#news"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('news');
              }}
              className="hover:text-[#f4f1ea]"
            >
              News
            </a>
            <a
              href="/#forums"
              onClick={(e) => {
                e.preventDefault();
                navigateHomeAndScroll('forums');
              }}
              className="hover:text-[#f4f1ea]"
            >
              Forums
            </a>
            <span className="text-[#f4f1ea]/20" aria-hidden="true">
              |
            </span>
            <a
              href="/about"
              onClick={(e) => {
                e.preventDefault();
                navigateToStatic('about');
              }}
              className="hover:text-[#f4f1ea]"
            >
              About
            </a>
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                navigateToStatic('privacy');
              }}
              className="hover:text-[#f4f1ea]"
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                navigateToStatic('terms');
              }}
              className="hover:text-[#f4f1ea]"
            >
              Terms
            </a>
            <a
              href="/contact"
              onClick={(e) => {
                e.preventDefault();
                navigateToStatic('contact');
              }}
              className="hover:text-[#f4f1ea]"
            >
              Contact
            </a>
          </div>
        </div>
      </footer>

      {/* Personal Watchlist Drawer */}
      <WatchlistDrawer
        open={watchlistOpen}
        onClose={() => setWatchlistOpen(false)}
        user={user}
        onSignIn={handleSignIn}
        onSignOut={signOutUser}
        items={watchlist}
        onUpdateStatus={async (item, status) => {
          if (!user) return;
          await upsertWatchlistItem(
            user.uid,
            {
              id: item.titleId,
              title: item.title,
              mediaType: item.mediaType,
              releaseDateISO: item.releaseDateISO,
              releaseLabel: '',
              runtimeLabel: item.runtimeLabel,
              logline: '',
              fullStory: '',
              cast: [],
              genres: item.genres,
              youtubeTrailerId: item.youtubeTrailerId,
              youtubeSearchQuery: `${item.title} Netflix trailer`,
              thumbnailUrl: item.thumbnailUrl,
            },
            status
          );
          const updated = await fetchUserWatchlist(user.uid);
          setWatchlist(updated);
        }}
        onRemoveItem={async (titleId) => {
          if (!user) return;
          await removeWatchlistItem(user.uid, titleId);
          setWatchlist((prev) => prev.filter((i) => i.titleId !== titleId));
        }}
        onOpenWatchlistTitle={handleOpenWatchlistTitle}
      />
    </div>
  );
}
