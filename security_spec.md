# DOXORA AI Firestore Security Specification

## 1. Data Invariants
1. Every user profile (`/users/{userId}`) is strictly readable, writable, and deletable only by the verified authenticated owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. Every folder, document, activity log, and saved draft lives under `/users/{userId}/...` and carries an immutable `ownerId` matching both `{userId}` and `request.auth.uid`.
3. Every single-document ID path variable (`userId`, `folderId`, `docId`, `activityId`, `draftId`) must pass `isValidId()` (`^[a-zA-Z0-9_-]+$`, max 128 chars).
4. Timestamps (`createdAt`, `updatedAt`) must equal `request.time` on create, `createdAt` is immutable on update, and `updatedAt` must equal `request.time` on update.
5. Every string and array enforces explicit `.size()` boundaries to prevent oversized payload writes.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. Cross-user profile read: User B attempts `get` on `/users/userA`. Expected: `PERMISSION_DENIED`.
2. Unverified email write: User with `email_verified: false` attempts `create` on `/users/userA/documents/doc1`. Expected: `PERMISSION_DENIED`.
3. Owner spoofing: User A attempts `create` on `/users/userA/documents/doc1` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
4. Shadow field injection: User A attempts `create` on `/users/userA` with extra field `isAdmin: true`. Expected: `PERMISSION_DENIED`.
5. Blank list query bypass: User A attempts `list` on `/users/userB/documents`. Expected: `PERMISSION_DENIED`.
6. Timestamp forgery: User A attempts `create` on `/users/userA/documents/doc1` with backdated `createdAt`. Expected: `PERMISSION_DENIED`.
7. Immutable field mutation: User A attempts `update` on `/users/userA/documents/doc1` changing `ownerId` or `createdAt`. Expected: `PERMISSION_DENIED`.
8. Path ID poisoning: User A attempts `create` on `/users/userA/documents/bad..id$`. Expected: `PERMISSION_DENIED`.
9. Oversized string exhaustion: User A attempts `create` on `/users/userA/documents/doc1` with `name` > 255 chars. Expected: `PERMISSION_DENIED`.
10. Unbounded tags array: User A attempts `update` on `/users/userA/documents/doc1` with 25 tags (> 10 max). Expected: `PERMISSION_DENIED`.
11. Invalid plan value: User A attempts `update` on `/users/userA` with `plan: "enterprise_unlimited"`. Expected: `PERMISSION_DENIED`.
12. Activity log mutation: User A attempts `update` on `/users/userA/activities/act1` (activities are append-only/deletable, never mutated). Expected: `PERMISSION_DENIED`.
