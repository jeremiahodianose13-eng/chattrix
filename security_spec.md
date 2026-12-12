# Chattrix Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: User emails live exclusively in `userPrivate/{userId}` and can only be read or written by `request.auth.uid == userId`. `publicProfiles/{userId}` contains zero PII.
2. **Room Access Master Gate**: Messages under `rooms/{roomId}/messages/{messageId}` require parent room lookup via `get()`. Access is strictly granted only if the parent room has `type == 'public'` OR `request.auth.uid in room.data.memberIds`.
3. **Call Participant Isolation & Terminal Locking**: `calls/{callId}` and its ICE candidate subcollections can only be accessed by `callerId` or `calleeId`. Once `status` reaches `'ended'` or `'declined'`, all further updates are forbidden.
4. **Verified Identity & Temporal Integrity**: All write operations require `request.auth != null && request.auth.token.email_verified == true`. All `createdAt` and `updatedAt` timestamps must strictly equal `request.time`.
5. **Bounded Arrays & Strict Schemas**: Every string enforces `.size()`, every document enforces `hasAll` + `hasOnly` on create and `affectedKeys().hasOnly(...)` on update, and `memberIds` is strictly bounded (`<= 20`).

## 2. The Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. **PII Leak Attempt**: User B reads `/userPrivate/userA` -> DENIED.
2. **Shadow Field Injection on Profile**: User A creates `/publicProfiles/userA` with `{ ..., isAdmin: true }` -> DENIED (`hasOnly` blocks ghost field).
3. **Identity Spoofing on Message**: User A writes message to `/rooms/chattrix_lounge/messages/m1` with `senderId: "userB"` -> DENIED.
4. **Unauthorized DM Eavesdropping**: User C lists `/rooms/dm_a_b/messages` where `memberIds` is `["userA", "userB"]` -> DENIED (Master Gate).
5. **Backdated Timestamp Attack**: User A creates a status with `createdAt: Timestamp(2020-01-01)` instead of `request.time` -> DENIED.
6. **ID Poisoning Attack**: User A creates `/rooms/` + `"a".repeat(200)` -> DENIED (`isValidId` max 128 chars).
7. **Terminal Call Reopen**: User A updates `/calls/c1` where existing `status == 'ended'` back to `'active'` -> DENIED.
8. **Call Hijacking**: User C reads or updates `/calls/c1` between User A and User B -> DENIED.
9. **Status View Count Inflation**: User B updates `/statuses/s1` setting `viewCount: existing + 500` -> DENIED (must increment by exactly 1).
10. **Status Impersonation Edit**: User B edits `caption` on User A's `/statuses/s1` -> DENIED.
11. **Unverified Email Write**: Auth token with `email_verified: false` attempts to post a message -> DENIED.
12. **Blanket List Scraping**: Client queries `/publicProfiles` without `where('visibility', '==', 'public')` -> DENIED by `allow list` checking `resource.data.visibility == 'public'`.
