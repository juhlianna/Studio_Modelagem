# Juhlianna Modelagem Digital — Security Specification

## 1. Data Invariants

1. Every user profile (`/users/{userId}`) belongs strictly to the authenticated user whose `request.auth.uid == userId`, with verified email (`request.auth.token.email_verified == true`).
2. A user can only read, list, create, update, or delete projects (`/projects/{projectId}`) where `ownerId == request.auth.uid`.
3. Project version snapshots (`/projects/{projectId}/versions/{versionId}`) require the parent project to exist and belong to `request.auth.uid` (Master Gate).
4. Measurement tables (`/measurementTables/{tableId}`) are strictly isolated per `ownerId == request.auth.uid`.
5. `ownerId`, `uid`, `projectId`, and `createdAt` are immutable after creation; timestamps (`createdAt`, `updatedAt`) are validated against `request.time`.
6. All string lengths, array sizes, enum values, and document IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars) are strictly bounded to prevent resource exhaustion and shadow-field injection.

## 2. Adversarial Test Payloads ("Dirty Dozen")

1. **Unauthenticated read of `/projects/p1`**: Missing `request.auth` -> `PERMISSION_DENIED`.
2. **Cross-user project get**: User B attempts `get` on `/projects/userA_project` -> `PERMISSION_DENIED`.
3. **Unscoped list query**: Client sends `list` on `/projects` without `where('ownerId', '==', uid)` -> `PERMISSION_DENIED`.
4. **Owner spoofing on create**: User A creates `/projects/p2` with `ownerId: "userB"` -> `PERMISSION_DENIED`.
5. **Shadow / ghost field injection**: User A creates `/projects/p3` including extra field `isAdmin: true` -> `PERMISSION_DENIED`.
6. **Unverified email write**: User with `email_verified: false` attempts to write `/users/u1` -> `PERMISSION_DENIED`.
7. **ID poisoning**: User A creates `/projects/` with a 200-char ID or invalid characters (`$bad/id`) -> `PERMISSION_DENIED`.
8. **Client-forged timestamp**: Create project with `createdAt` set to a client date != `request.time` -> `PERMISSION_DENIED`.
9. **Immutable ownerId reassignment**: Update `/projects/p1` changing `ownerId` -> `PERMISSION_DENIED`.
10. **PII cross-user profile read**: User B attempts `get` on `/users/userA` -> `PERMISSION_DENIED`.
11. **Oversized payload / string**: Update `/projects/p1` with `notes` > 1500 chars or `pieces.size() > 40` -> `PERMISSION_DENIED`.
12. **Orphaned version creation**: User A creates `/projects/nonexistent/versions/v1` or under User B's project -> `PERMISSION_DENIED`.
