# Security Specification — CinePulse Weekly

## 1. Data Invariants
1. **Strict Ownership**: Users can only read, create, update, or delete `/users/{userId}` and `/users/{userId}/watchlist/{itemId}` when `request.auth.uid == userId` and email is verified.
2. **No PII Exposure**: Email addresses and auth metadata are never persisted into public profiles or forum threads.
3. **Author Integrity**: Forum threads and replies must strictly match `authorUid == request.auth.uid` on create and keep `authorUid` and `createdAt` immutable on update.
4. **Master Gate & Atomic Counters**: Forum replies and votes require the parent `forumThreads/{threadId}` document to exist. Thread `upvotes` and `replyCount` can only increment/decrement by `1` atomically alongside a matching `votes/{uid}` or `replies/{lastReplyId}` write (`existsAfter`/`!existsAfter`).
5. **Temporal & Size Bounds**: Every string, array, and document ID is strictly size-bounded and regex-checked; timestamps must equal `request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Shadow Field Injection on Thread**: Creating a `forumThread` with an extra `{ "isModerator": true }` key.
2. **Identity Spoofing on Watchlist**: Writing to `/users/victim_uid/watchlist/title1` while signed in as `attacker_uid`.
3. **Author Spoofing on Forum Reply**: Creating a reply with `authorUid: "someone_else"`.
4. **Unverified Email Bypass**: Attempting any write with `request.auth.token.email_verified == false`.
5. **Timestamp Forgery**: Creating a `forumThread` with backdated `createdAt` instead of `request.time`.
6. **ID Poisoning**: Creating a document with a 500-char ID or invalid characters (`../bad`).
7. **Counter Inflation**: Updating `forumThread.upvotes` directly from `1` to `9999` without a `votes/{uid}` batch write.
8. **Immutable Field Mutation**: Updating `forumThread.authorUid` or `createdAt` on an existing thread.
9. **Oversized Body DoS**: Submitting a `forumThread.body` with 5,000 characters (max 2,000).
10. **Orphaned Reply**: Creating a reply under a non-existent `forumThreads/nonexistent_id`.
11. **Non-Public Visibility Injection**: Creating a `forumThread` with `visibility: "hidden"` to bypass public query invariants.
12. **Unbounded Watchlist Genres Array**: Writing 50 items into `WatchlistItem.genres` (max 6).
