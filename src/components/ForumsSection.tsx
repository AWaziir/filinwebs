import type { User } from 'firebase/auth';
import {
  Eye,
  EyeOff,
  LogIn,
  MessageSquare,
  Plus,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import {
  addThreadReply,
  createForumThread,
  deleteForumThread,
  fetchForumThreads,
  fetchThreadReplies,
  hasUserUpvotedThread,
  toggleThreadUpvote,
} from '../lib/firebase';
import type { ForumCategory, ForumReply, ForumThread } from '../types/netflix';

interface ForumsSectionProps {
  user: User | null;
  onSignIn: () => Promise<void>;
  prefillMediaTitle?: string;
  onClearPrefill?: () => void;
}

const CATEGORIES: Array<'All' | ForumCategory> = [
  'All',
  'This Week',
  'Top 10 Debate',
  'Upcoming Hype',
  'Recommendations',
  'General',
];

export function ForumsSection({
  user,
  onSignIn,
  prefillMediaTitle,
  onClearPrefill,
}: ForumsSectionProps) {
  const [threads, setThreads] = useState<ForumThread[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<'All' | ForumCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newCategory, setNewCategory] = useState<ForumCategory>('This Week');
  const [newRelatedMedia, setNewRelatedMedia] = useState('');
  const [newSpoilers, setNewSpoilers] = useState(false);
  const [submittingThread, setSubmittingThread] = useState(false);

  // Expanded thread & replies
  const [expandedThreadId, setExpandedThreadId] = useState<string | null>(null);
  const [repliesByThread, setRepliesByThread] = useState<Record<string, ForumReply[]>>({});
  const [loadingRepliesId, setLoadingRepliesId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replySpoilers, setReplySpoilers] = useState(false);
  const [submittingReply, setSubmittingReply] = useState(false);

  // Upvote & spoiler reveal state
  const [upvotedIds, setUpvotedIds] = useState<Set<string>>(new Set());
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<string>>(new Set());

  async function loadThreads() {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchForumThreads();
      setThreads(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load community discussions.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadThreads();
  }, []);

  useEffect(() => {
    if (prefillMediaTitle) {
      setComposerOpen(true);
      setNewRelatedMedia(prefillMediaTitle);
      setNewTitle(`Thoughts on ${prefillMediaTitle}`);
      onClearPrefill?.();
    }
  }, [prefillMediaTitle, onClearPrefill]);

  useEffect(() => {
    if (!user || threads.length === 0) {
      setUpvotedIds(new Set());
      return;
    }
    let cancelled = false;
    (async () => {
      const checked = await Promise.all(
        threads.slice(0, 20).map(async (t) => ({
          id: t.id,
          voted: await hasUserUpvotedThread(t.id, user.uid).catch(() => false),
        }))
      );
      if (!cancelled) {
        setUpvotedIds(new Set(checked.filter((c) => c.voted).map((c) => c.id)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, threads]);

  async function handleCreateThread(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      await onSignIn();
      return;
    }
    if (newTitle.trim().length < 3 || newBody.trim().length < 5) {
      setError('Please enter a title (at least 3 characters) and message (at least 5 characters).');
      return;
    }
    setSubmittingThread(true);
    setError(null);
    try {
      await createForumThread({
        title: newTitle,
        body: newBody,
        category: newCategory,
        relatedMediaTitle: newRelatedMedia,
        containsSpoilers: newSpoilers,
      });
      setNewTitle('');
      setNewBody('');
      setNewRelatedMedia('');
      setNewSpoilers(false);
      setComposerOpen(false);
      await loadThreads();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish discussion.');
    } finally {
      setSubmittingThread(false);
    }
  }

  async function handleToggleExpand(threadId: string) {
    if (expandedThreadId === threadId) {
      setExpandedThreadId(null);
      return;
    }
    setExpandedThreadId(threadId);
    setLoadingRepliesId(threadId);
    try {
      const list = await fetchThreadReplies(threadId);
      setRepliesByThread((prev) => ({ ...prev, [threadId]: list }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load replies.');
    } finally {
      setLoadingRepliesId(null);
    }
  }

  async function handleAddReply(e: FormEvent, threadId: string) {
    e.preventDefault();
    if (!user) {
      await onSignIn();
      return;
    }
    if (replyDraft.trim().length < 2) return;
    setSubmittingReply(true);
    setError(null);
    try {
      await addThreadReply(threadId, replyDraft, replySpoilers);
      setReplyDraft('');
      setReplySpoilers(false);
      const [updatedReplies, updatedThreads] = await Promise.all([
        fetchThreadReplies(threadId),
        fetchForumThreads(),
      ]);
      setRepliesByThread((prev) => ({ ...prev, [threadId]: updatedReplies }));
      setThreads(updatedThreads);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post reply.');
    } finally {
      setSubmittingReply(false);
    }
  }

  async function handleVote(threadId: string) {
    if (!user) {
      await onSignIn();
      return;
    }
    try {
      const nowUpvoted = await toggleThreadUpvote(threadId);
      setUpvotedIds((prev) => {
        const next = new Set(prev);
        if (nowUpvoted) next.add(threadId);
        else next.delete(threadId);
        return next;
      });
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? { ...t, upvotes: Math.max(0, t.upvotes + (nowUpvoted ? 1 : -1)) }
            : t
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update vote.');
    }
  }

  async function handleDelete(threadId: string) {
    try {
      await deleteForumThread(threadId);
      setThreads((prev) => prev.filter((t) => t.id !== threadId));
      if (expandedThreadId === threadId) setExpandedThreadId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete thread.');
    }
  }

  const visibleThreads = threads.filter((t) => {
    const matchesCategory = selectedCategory === 'All' || t.category === selectedCategory;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.body.toLowerCase().includes(q) ||
      t.relatedMediaTitle.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  return (
    <section id="forums" className="py-14 border-t border-[#f4f1ea]/10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Editorial Left Sidebar */}
        <div className="lg:col-span-4 space-y-6">
          <div>
            <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-2">
              Screening Room Lounge
            </p>
            <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-[#f4f1ea] text-balance mb-3">
              Community Forums
            </h2>
            <p className="text-sm text-[#a19d94] leading-relaxed">
              Debate this week&apos;s Top 10 surprises, share spoiler-protected episode theories, and ask fellow viewers what to stream tonight.
            </p>
          </div>

          <div className="aspect-video w-full rounded-lg overflow-hidden border border-[#f4f1ea]/10">
            <img
              src="/src/assets/images/section_forum_lounge_1796630295144.jpg"
              alt="Screening lounge for community discussions"
              className="w-full h-full object-cover"
            />
          </div>

          {user ? (
            <button
              type="button"
              onClick={() => setComposerOpen((v) => !v)}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#e50914] hover:bg-[#c81e1e] text-white text-sm font-medium rounded-md transition-colors"
            >
              <Plus className="w-4 h-4" />
              {composerOpen ? 'Close Composer' : 'Start New Discussion'}
            </button>
          ) : (
            <div className="p-5 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg space-y-3">
              <p className="text-xs text-[#a19d94] leading-relaxed">
                Sign in with Google to start discussions, upvote threads, and save titles to your personal watchlist across devices.
              </p>
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#f4f1ea] text-[#0a0a0c] text-xs font-semibold rounded-md hover:bg-white transition-colors"
              >
                <LogIn className="w-4 h-4" />
                Sign In with Google
              </button>
            </div>
          )}
        </div>

        {/* Right Feed & Composer */}
        <div className="lg:col-span-8 space-y-6">
          {/* Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#f4f1ea]/10">
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedCategory === cat
                      ? 'bg-[#f4f1ea] text-[#0a0a0c]'
                      : 'bg-[#121216] text-[#a19d94] hover:text-[#f4f1ea] border border-[#f4f1ea]/10'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search titles or topics..."
              aria-label="Search forum discussions"
              className="px-3.5 py-2 bg-[#121216] border border-[#f4f1ea]/15 rounded-md text-xs text-[#f4f1ea] placeholder:text-[#a19d94]/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e50914] sm:w-56"
            />
          </div>

          {error ? (
            <div className="p-4 border border-[#e50914]/40 bg-[#18181d] rounded-md text-xs text-[#f4f1ea]">
              {error}
            </div>
          ) : null}

          {/* New Discussion Composer */}
          {composerOpen ? (
            <form
              onSubmit={handleCreateThread}
              className="p-6 bg-[#121216] border border-[#f4f1ea]/20 rounded-lg space-y-4"
            >
              <h3 className="font-editorial text-xl font-medium text-[#f4f1ea]">
                New Community Thread
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#a19d94] mb-1.5">Category</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as ForumCategory)}
                    className="w-full px-3 py-2 bg-[#18181d] border border-[#f4f1ea]/15 rounded-md text-xs text-[#f4f1ea]"
                  >
                    <option value="This Week">This Week</option>
                    <option value="Top 10 Debate">Top 10 Debate</option>
                    <option value="Upcoming Hype">Upcoming Hype</option>
                    <option value="Recommendations">Recommendations</option>
                    <option value="General">General</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#a19d94] mb-1.5">
                    Movie or Series Title (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={newRelatedMedia}
                    onChange={(e) => setNewRelatedMedia(e.target.value)}
                    placeholder="e.g. Black Doves"
                    className="w-full px-3 py-2 bg-[#18181d] border border-[#f4f1ea]/15 rounded-md text-xs text-[#f4f1ea]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#a19d94] mb-1.5">Thread Headline</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={140}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Share your take or question..."
                  className="w-full px-3 py-2 bg-[#18181d] border border-[#f4f1ea]/15 rounded-md text-sm text-[#f4f1ea]"
                />
              </div>

              <div>
                <label className="block text-xs text-[#a19d94] mb-1.5">Discussion</label>
                <textarea
                  required
                  minLength={5}
                  maxLength={2000}
                  rows={4}
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  placeholder="Write your thoughts..."
                  className="w-full px-3 py-2 bg-[#18181d] border border-[#f4f1ea]/15 rounded-md text-sm text-[#f4f1ea]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-[#a19d94] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newSpoilers}
                    onChange={(e) => setNewSpoilers(e.target.checked)}
                    className="rounded border-[#f4f1ea]/20 accent-[#e50914]"
                  />
                  Contains plot spoilers (blur until clicked)
                </label>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setComposerOpen(false)}
                    className="px-4 py-2 text-xs text-[#a19d94] hover:text-[#f4f1ea]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingThread}
                    className="px-5 py-2 bg-[#e50914] hover:bg-[#c81e1e] text-white text-xs font-medium rounded-md disabled:opacity-50"
                  >
                    {submittingThread ? 'Publishing...' : 'Publish Thread'}
                  </button>
                </div>
              </div>
            </form>
          ) : null}

          {/* Thread List */}
          {loading ? (
            <div className="space-y-4">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-28 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg animate-pulse"
                />
              ))}
            </div>
          ) : visibleThreads.length === 0 ? (
            <div className="p-8 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg text-center space-y-3">
              <p className="font-editorial text-xl text-[#f4f1ea]">
                No discussions in this topic yet
              </p>
              <p className="text-sm text-[#a19d94]">
                Start the first conversation about this week&apos;s Netflix releases or Top 10 rankings.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {visibleThreads.map((thread) => {
                const isExpanded = expandedThreadId === thread.id;
                const spoilerHidden =
                  thread.containsSpoilers && !revealedSpoilers.has(thread.id);
                const isAuthor = user?.uid === thread.authorUid;
                const upvoted = upvotedIds.has(thread.id);
                const threadReplies = repliesByThread[thread.id] || [];

                return (
                  <article
                    key={thread.id}
                    className="p-5 sm:p-6 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg space-y-3"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-xs font-mono-tabular text-[#a19d94] mb-1">
                          {thread.category}
                          {thread.relatedMediaTitle ? ` · ${thread.relatedMediaTitle}` : ''} · by{' '}
                          {thread.authorName}
                          {thread.containsSpoilers ? ' · Spoiler Tagged' : ''}
                        </p>
                        <h3 className="font-editorial text-xl font-medium text-[#f4f1ea] leading-snug">
                          {thread.title}
                        </h3>
                      </div>

                      {isAuthor ? (
                        <button
                          type="button"
                          onClick={() => void handleDelete(thread.id)}
                          aria-label="Delete your thread"
                          className="p-1.5 text-[#a19d94] hover:text-[#e50914] transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : null}
                    </div>

                    {spoilerHidden ? (
                      <div className="p-4 bg-[#18181d] border border-[#f4f1ea]/10 rounded-md flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs text-[#a19d94]">
                          This discussion includes plot spoilers.
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedSpoilers((prev) => new Set([...prev, thread.id]))
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#121216] border border-[#f4f1ea]/15 text-xs text-[#f4f1ea] rounded hover:border-[#f4f1ea]/40"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Reveal Spoilers
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-sm text-[#a19d94] leading-relaxed whitespace-pre-line">
                          {thread.body}
                        </p>
                        {thread.containsSpoilers ? (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedSpoilers((prev) => {
                                const next = new Set(prev);
                                next.delete(thread.id);
                                return next;
                              })
                            }
                            className="inline-flex items-center gap-1 text-[11px] text-[#a19d94] hover:text-[#f4f1ea]"
                          >
                            <EyeOff className="w-3 h-3" />
                            Hide Spoilers
                          </button>
                        ) : null}
                      </div>
                    )}

                    <div className="pt-3 border-t border-[#f4f1ea]/10 flex items-center gap-5 text-xs">
                      <button
                        type="button"
                        onClick={() => void handleVote(thread.id)}
                        className={`inline-flex items-center gap-1.5 font-mono-tabular transition-colors ${
                          upvoted
                            ? 'text-[#e50914] font-semibold'
                            : 'text-[#a19d94] hover:text-[#f4f1ea]'
                        }`}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                        {thread.upvotes}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleExpand(thread.id)}
                        className="inline-flex items-center gap-1.5 text-[#a19d94] hover:text-[#f4f1ea] font-mono-tabular"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        {thread.replyCount} {thread.replyCount === 1 ? 'Reply' : 'Replies'}
                      </button>
                    </div>

                    {/* Expanded Replies Panel */}
                    {isExpanded ? (
                      <div className="pt-4 mt-3 border-t border-[#f4f1ea]/10 space-y-4">
                        {loadingRepliesId === thread.id ? (
                          <p className="text-xs text-[#a19d94]">Loading replies...</p>
                        ) : threadReplies.length === 0 ? (
                          <p className="text-xs text-[#a19d94]">
                            No replies yet. Be the first to respond.
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {threadReplies.map((reply) => (
                              <div
                                key={reply.id}
                                className="p-3.5 bg-[#18181d] border border-[#f4f1ea]/10 rounded-md"
                              >
                                <p className="text-[11px] font-mono-tabular text-[#a19d94] mb-1">
                                  {reply.authorName}
                                  {reply.containsSpoilers ? ' · Spoiler Warning' : ''}
                                </p>
                                <p className="text-xs sm:text-sm text-[#f4f1ea]/90 leading-relaxed whitespace-pre-line">
                                  {reply.body}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}

                        <form
                          onSubmit={(e) => void handleAddReply(e, thread.id)}
                          className="space-y-2.5"
                        >
                          <textarea
                            rows={2}
                            maxLength={1200}
                            value={replyDraft}
                            onChange={(e) => setReplyDraft(e.target.value)}
                            placeholder={
                              user ? 'Write a reply...' : 'Sign in with Google to post a reply...'
                            }
                            className="w-full px-3 py-2 bg-[#18181d] border border-[#f4f1ea]/15 rounded-md text-xs text-[#f4f1ea]"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <label className="inline-flex items-center gap-1.5 text-xs text-[#a19d94]">
                              <input
                                type="checkbox"
                                checked={replySpoilers}
                                onChange={(e) => setReplySpoilers(e.target.checked)}
                                className="accent-[#e50914]"
                              />
                              Contains spoilers
                            </label>
                            <button
                              type="submit"
                              disabled={submittingReply}
                              className="px-4 py-1.5 bg-[#e50914] hover:bg-[#c81e1e] text-white text-xs font-medium rounded-md disabled:opacity-50"
                            >
                              {user
                                ? submittingReply
                                  ? 'Posting...'
                                  : 'Post Reply'
                                : 'Sign In & Reply'}
                            </button>
                          </div>
                        </form>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
