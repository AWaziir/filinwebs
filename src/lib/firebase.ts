import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  CatalogResponse,
  ForumCategory,
  ForumReply,
  ForumThread,
  SyncSection,
  TitleEntry,
  WatchlistItem,
  WatchlistStatus,
} from '../types/netflix';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '');
  return (cleaned || 'item').slice(0, 128);
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  await ensureUserProfile(user, 'Global');
  return user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function ensureUserProfile(user: User, preferredCountry: string): Promise<void> {
  const uid = sanitizeFirestoreId(user.uid);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    const snap = await getDoc(ref);
    const displayName = (user.displayName || 'Cinema Member').trim().slice(0, 80) || 'Cinema Member';
    const photoUrl = (user.photoURL || '').trim().slice(0, 500);
    const country = preferredCountry.trim().slice(0, 64) || 'Global';

    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName,
        photoUrl,
        preferredCountry: country,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        photoUrl,
        preferredCountry: country,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updatePreferredCountry(uidRaw: string, country: string): Promise<void> {
  const uid = sanitizeFirestoreId(uidRaw);
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredCountry: country.trim().slice(0, 64) || 'Global',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Profile might not exist yet if first interaction
  }
}

export async function readCatalogSnapshotFromCloud(
  section: SyncSection,
  scope: string
): Promise<CatalogResponse | null> {
  const safeScope = scope.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Global';
  const snapshotId = sanitizeFirestoreId(`${section}-${safeScope}`);
  const path = `catalogSnapshots/${snapshotId}`;

  try {
    const snap = await getDoc(doc(db, 'catalogSnapshots', snapshotId));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      section: SyncSection;
      scope: string;
      items: CatalogResponse['items'];
      sources: CatalogResponse['sources'];
      ttlMinutes: number;
      updatedAt?: { toDate?: () => Date };
    };
    const updatedDate = data.updatedAt?.toDate ? data.updatedAt.toDate() : new Date(0);
    const ttlMinutes = typeof data.ttlMinutes === 'number' ? data.ttlMinutes : 60;
    const nextRefresh = new Date(updatedDate.getTime() + ttlMinutes * 60_000);

    return {
      snapshotId,
      section: data.section,
      scope: data.scope,
      items: data.items || [],
      sources: data.sources || [],
      updatedAtISO: updatedDate.toISOString(),
      nextRefreshAtISO: nextRefresh.toISOString(),
      ttlMinutes,
      fromCache: true,
    };
  } catch {
    return null;
  }
}

export async function saveCatalogSnapshotToCloud(
  snapshot: CatalogResponse
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const snapshotId = sanitizeFirestoreId(snapshot.snapshotId);
  const path = `catalogSnapshots/${snapshotId}`;
  const uid = sanitizeFirestoreId(user.uid);

  const boundedItems = snapshot.items.slice(0, 25).map((item) => ({ ...item }));
  const boundedSources = snapshot.sources.slice(0, 20).map((src) => ({ ...src }));

  try {
    await setDoc(doc(db, 'catalogSnapshots', snapshotId), {
      section: snapshot.section,
      scope: snapshot.scope.slice(0, 64),
      items: boundedItems,
      sources: boundedSources,
      updatedByUid: uid,
      ttlMinutes: Math.max(5, Math.min(1440, Math.round(snapshot.ttlMinutes || 60))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserWatchlist(uidRaw: string): Promise<WatchlistItem[]> {
  const uid = sanitizeFirestoreId(uidRaw);
  const path = `users/${uid}/watchlist`;

  try {
    const q = query(
      collection(db, path),
      where('ownerUid', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as WatchlistItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertWatchlistItem(
  uidRaw: string,
  entry: TitleEntry,
  status: WatchlistStatus = 'want_to_watch'
): Promise<void> {
  const uid = sanitizeFirestoreId(uidRaw);
  const itemId = sanitizeFirestoreId(entry.id);
  const path = `users/${uid}/watchlist/${itemId}`;
  const ref = doc(db, `users/${uid}/watchlist`, itemId);

  const safeGenres = (entry.genres || ['Drama'])
    .filter((g) => typeof g === 'string' && g.trim().length > 0)
    .slice(0, 6)
    .map((g) => g.trim().slice(0, 40));

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ownerUid: uid,
        titleId: itemId,
        title: entry.title.trim().slice(0, 160),
        mediaType: entry.mediaType === 'series' ? 'series' : 'movie',
        status,
        releaseDateISO: (entry.releaseDateISO || '').slice(0, 40),
        runtimeLabel: (entry.runtimeLabel || '').slice(0, 40),
        youtubeTrailerId: (entry.youtubeTrailerId || '').slice(0, 20),
        thumbnailUrl: (entry.thumbnailUrl || '').slice(0, 500),
        genres: safeGenres,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        status,
        releaseDateISO: (entry.releaseDateISO || '').slice(0, 40),
        runtimeLabel: (entry.runtimeLabel || '').slice(0, 40),
        youtubeTrailerId: (entry.youtubeTrailerId || '').slice(0, 20),
        thumbnailUrl: (entry.thumbnailUrl || '').slice(0, 500),
        genres: safeGenres,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeWatchlistItem(uidRaw: string, titleIdRaw: string): Promise<void> {
  const uid = sanitizeFirestoreId(uidRaw);
  const itemId = sanitizeFirestoreId(titleIdRaw);
  const path = `users/${uid}/watchlist/${itemId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/watchlist`, itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchForumThreads(): Promise<ForumThread[]> {
  const path = 'forumThreads';
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ForumThread, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createForumThread(input: {
  title: string;
  body: string;
  category: ForumCategory;
  relatedMediaTitle: string;
  containsSpoilers: boolean;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in with Google to start a discussion.');

  const threadId = sanitizeFirestoreId(`thread_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `forumThreads/${threadId}`;

  try {
    await setDoc(doc(db, 'forumThreads', threadId), {
      authorUid: sanitizeFirestoreId(user.uid),
      authorName: (user.displayName || 'Cinema Member').trim().slice(0, 80) || 'Cinema Member',
      title: input.title.trim().slice(0, 140),
      body: input.body.trim().slice(0, 2000),
      category: input.category,
      relatedMediaTitle: input.relatedMediaTitle.trim().slice(0, 140),
      containsSpoilers: Boolean(input.containsSpoilers),
      visibility: 'public',
      upvotes: 0,
      replyCount: 0,
      lastReplyId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return threadId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteForumThread(threadIdRaw: string): Promise<void> {
  const threadId = sanitizeFirestoreId(threadIdRaw);
  const path = `forumThreads/${threadId}`;
  try {
    await deleteDoc(doc(db, 'forumThreads', threadId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchThreadReplies(threadIdRaw: string): Promise<ForumReply[]> {
  const threadId = sanitizeFirestoreId(threadIdRaw);
  const path = `forumThreads/${threadId}/replies`;
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      orderBy('createdAt', 'asc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ForumReply, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addThreadReply(
  threadIdRaw: string,
  body: string,
  containsSpoilers: boolean
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in with Google to post a reply.');

  const threadId = sanitizeFirestoreId(threadIdRaw);
  const replyId = sanitizeFirestoreId(`reply_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `forumThreads/${threadId}/replies/${replyId}`;

  try {
    const batch = writeBatch(db);
    const replyRef = doc(db, `forumThreads/${threadId}/replies`, replyId);
    const threadRef = doc(db, 'forumThreads', threadId);

    batch.set(replyRef, {
      authorUid: sanitizeFirestoreId(user.uid),
      authorName: (user.displayName || 'Cinema Member').trim().slice(0, 80) || 'Cinema Member',
      body: body.trim().slice(0, 1200),
      containsSpoilers: Boolean(containsSpoilers),
      visibility: 'public',
      createdAt: serverTimestamp(),
    });

    batch.update(threadRef, {
      replyCount: increment(1),
      lastReplyId: replyId,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function hasUserUpvotedThread(threadIdRaw: string, uidRaw: string): Promise<boolean> {
  const threadId = sanitizeFirestoreId(threadIdRaw);
  const uid = sanitizeFirestoreId(uidRaw);
  const path = `forumThreads/${threadId}/votes/${uid}`;
  try {
    const snap = await getDoc(doc(db, `forumThreads/${threadId}/votes`, uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function toggleThreadUpvote(threadIdRaw: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in with Google to vote on discussions.');

  const threadId = sanitizeFirestoreId(threadIdRaw);
  const uid = sanitizeFirestoreId(user.uid);
  const votePath = `forumThreads/${threadId}/votes/${uid}`;
  const voteRef = doc(db, `forumThreads/${threadId}/votes`, uid);
  const threadRef = doc(db, 'forumThreads', threadId);

  try {
    const existingVote = await getDoc(voteRef);
    const batch = writeBatch(db);
    if (existingVote.exists()) {
      batch.delete(voteRef);
      batch.update(threadRef, {
        upvotes: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return false;
    } else {
      batch.set(voteRef, {
        voterUid: uid,
        createdAt: serverTimestamp(),
      });
      batch.update(threadRef, {
        upvotes: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, votePath);
  }
}
