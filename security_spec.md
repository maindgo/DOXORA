# DOXORA / MAINDGO Firestore Security Specification

## 1. Data Invariants
1. Every user profile (`/users/{userId}`) is readable, writable, and deletable by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`), and readable/moderated by verified administrators (`isAdmin()`).
2. Normal users can never self-assign `role: "admin"`, modify `accountStatus` / `isDeactivated` / `restrictedUntilMs`, or write `/admins/{adminUid}`.
3. Every folder, document, activity log, and saved draft lives under `/users/{userId}/...` and carries an immutable `ownerId` matching both `{userId}` and `request.auth.uid`.
4. User writes to `/users/{userId}` and subcollections are blocked whenever `system/platformConfig.maintenanceMode == true` or the user's account is deactivated, permanently blocked, or within an active temporary block window—while verified administrators bypass maintenance restrictions.
5. Security audit logs (`/securityLogs/{logId}`) and admin message history (`/adminMessages/{messageId}`) are create-only for admins and strictly immutable (`update, delete: if false`).
6. Every single-document ID path variable passes `isValidId()` (`^[a-zA-Z0-9_-]+$`, max 128 chars), and every string/array enforces strict size bounds.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. Cross-user profile read: User B attempts `get` on `/users/userA`. Expected: `PERMISSION_DENIED`.
2. Unverified admin email spoof: User with `email: "maind.go2000@gmail.com"` and `email_verified: false` attempts `list` on `/users`. Expected: `PERMISSION_DENIED`.
3. Self-privilege escalation on create: User A attempts `create` on `/users/userA` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
4. Self-privilege escalation on update: User A attempts `update` on `/users/userA` changing `role` or `accountStatus`. Expected: `PERMISSION_DENIED`.
5. Admin directory tampering: User A attempts `create` on `/admins/userA`. Expected: `PERMISSION_DENIED`.
6. Maintenance mode write bypass: User A attempts `create` on `/users/userA/documents/doc1` while `system/platformConfig.maintenanceMode == true`. Expected: `PERMISSION_DENIED`.
7. Blocked account write bypass: Permanently or temporarily blocked User A attempts `create` on `/users/userA/documents/doc1`. Expected: `PERMISSION_DENIED`.
8. Immutable audit log tampering: Even an admin attempts `update` or `delete` on `/securityLogs/log1`. Expected: `PERMISSION_DENIED`.
9. Notification spoofing: User A attempts `create` on `/users/userB/notifications/notif1`. Expected: `PERMISSION_DENIED`.
10. System config tampering: Normal User A attempts `update` on `/system/platformConfig` to toggle `maintenanceMode`. Expected: `PERMISSION_DENIED`.
11. Public notices leak / inactive filter bypass: Normal User A attempts `list` on `/publicNotices` without filtering `active == true`. Expected: `PERMISSION_DENIED`.
12. Owner spoofing & path ID poisoning: User A attempts `create` on `/users/userA/documents/bad..id$` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
