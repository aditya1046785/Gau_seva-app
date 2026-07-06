# Backend Ticket Log

Logs of completed backend tickets (brief entries).

## 2026-07-05 — TICKET-B001
- Scaffolded NestJS backend; added Prisma schema (adapted for local SQLite); ran initial migration; app boots on port 3000.

## 2026-07-05 — TICKET-B002
- Implemented Auth module: `/auth/signup`, `/auth/otp/request`, `/auth/otp/verify`, `/auth/login`; password hashing with `bcryptjs`; OTP storage and rate-limiting; MSG91 integration (no-op if key missing); JWT + refresh token issuance.

## 2026-07-05 — TICKET-B003
- Added `/auth/refresh` and `/auth/logout`; implemented `RolesGuard` and `@Roles()` decorator; added dummy admin route `/admin/test` protected by `@Roles('admin')` to validate 403 for non-admin and 200 for admin tokens.

## 2026-07-05 — TICKET-B004
- Implemented `GET /cows` (paginated, filterable by `status`, searchable by `name`/`currentLocation`) and `GET /cows/:id`; list returns trimmed card objects, detail returns full object with `photos`, `sponsorshipPlans`, and `activeSponsorCount`. Seeded 60+ cows and verified pagination, search, filters, and soft-delete visibility (non-admins hide `isActive=false`).

## 2026-07-05 — TICKET-B005
- Added admin cow writes: `POST /cows`, `PATCH /cows/:id`, and `DELETE /cows/:id` with role protection. Fixed role matching for admin tokens and defaulted missing cow `healthStatus` during create; verified admin create returns 201 and persists to the database.

## 2026-07-06 — TICKET-B006
- Implemented Donations module with authenticated `POST /donations/initiate`, `POST /donations/verify`, and `GET /donations/my`. Donation initiation creates a pending donation plus a Razorpay order id (real API call when keys are configured, safe local fallback otherwise).
- Added server-side Razorpay HMAC verification using the secret key; invalid signatures are rejected with 400, logged, and never mark the donation `SUCCESS`.
- On successful verification, donations are marked `SUCCESS`, sponsorship creation is supported when `sponsorshipDetails` is provided, and an 80G certificate PDF is generated and stored on the related `Certificate` record. Cloudinary raw upload is used when credentials exist, with a data-URL fallback for local/test runs.
- Added integration tests covering the full initiate → verify success flow and a tampered-signature flow that confirms the donation is rejected and remains non-success (`FAILED` in the current implementation).

## 2026-07-06 — TICKET-B007
- Implemented Sponsorships module with authenticated `POST /sponsorships` and `GET /sponsorships/my`. Sponsorship initiation now looks up the selected cow's pricing and creates only the Razorpay-backed pending donation/order response; actual `Sponsorship` rows are still created exclusively inside `/donations/verify`.
- Ensured sponsorship `endDate` is derived from the actual `startDate` at verification time: `MONTHLY` adds one month, `YEARLY` adds one year, and `LIFETIME` remains `null`.
- Added integration coverage for monthly, yearly, and lifetime sponsorships, verified `GET /sponsorships/my` response shape, and confirmed two different users can successfully sponsor the same cow.

## 2026-07-06 — TICKET-B008
- Kept `GET /donations/my` in the Donations module and added live aggregation-based admin stats endpoints: `GET /admin/stats/overview` and `GET /admin/stats/financial-breakdown`.
- Implemented stats entirely from live DB queries: successful donation sums, distinct donor counts, active cow counts, volunteer-role user counts, and monthly donation trend aggregation directly from the `Donation` table.
- Added deterministic percentage allocation for the financial breakdown so rounded percentages always sum to exactly 100 while still reflecting live donation totals.
- Expanded integration tests to confirm stats change immediately after new successful donations and that the financial breakdown percentage total is exactly 100.

## 2026-07-06 — TICKET-B009
- Implemented NGO Info module with authenticated `GET /ngo-info` and admin-only `PATCH /ngo-info`, matching the API contract shape (`aboutText`, registration numbers, and `documentUrls`).
- Added persisted NGO info storage in the database and updated the seed script to create the initial org record with default registration details and document URLs.
- Wired donation certificate generation to read NGO registration data from the persisted NGO info record when available, with fallback defaults preserved for safety.
- Added integration coverage confirming donor-readable NGO info, successful admin updates, and `403 Forbidden` protection for non-admin access to the PATCH route.

## 2026-07-06 — TICKET-B010
- Implemented Updates module with authenticated `GET /updates` plus admin-only `POST /updates` and `DELETE /updates/:id`.
- `GET /updates` returns only active updates, newest first, in the exact contract shape used by the home screen.
- `DELETE /updates/:id` is a soft-delete that flips `isActive` to `false`, so removed updates disappear from donor lists without destroying the row.
- Added integration coverage confirming admin create access, donor-visible listing, non-admin `403` protection on create, and successful removal from `GET /updates` after soft-delete.
