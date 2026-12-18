# Pint Route: notes for Claude

Pub crawl planner at https://pintroute.com. React + Vite front end, Cloudflare Worker API
(`src/worker`), D1 database (`migrations/`), deployed by Cloudflare Workers Builds from `main`.
See README.md for setup, secrets and the API, and **`docs/ROADMAP.md`** for planned work
(the venue platform: directory, claiming, features/sport, beer, social; monetisation; security;
legal; phone apps; backlog). Section 0 there is the one-page plan and the owner's open
decisions. Keep the roadmap current as items are built.

## Standing rule: keep the legal pages accurate

The owner's instruction: **"Update the legal pages as necessary as we add features and other
services. We must not get sued."**

So, in the **same change** as any feature that affects any of the following, update the legal
pages and say so in your reply:

- **New personal data** collected or stored (new form fields, columns in `migrations/`,
  anything stored in logs), or existing data used for a new purpose
- **New third-party service** or API, especially if it receives user data or the browser loads it.
  Examples: analytics, an email or SMS provider, payments, error tracking, a CDN, social login.
- **Cookies, local storage or tracking**. Anything non-essential (analytics, ads) also needs
  CookieYes consent before it runs, and it goes in the cookie table.
- **Changes to sharing or visibility** of crawls or profiles, or new user-generated content
  (reviews, photos, comments, messages)
- **Location, contacts, camera** or other device permissions
- **Retention changes**, e.g. new deletion jobs or keeping data longer
- **Payments, subscriptions, ads, affiliate links, competitions or promotions**. These
  need new Terms sections and possibly consumer-law information.
- **New user groups or regions** (e.g. EU/US marketing, under-18s; the app must stay
  legal-drinking-age only)
- **Account features** (deletion, data export, email changes): update the rights and retention
  sections

### Where things live

| What | File |
| --- | --- |
| Operator name, contact email, governing law | `src/client/legal/config.ts` (`LEGAL`) |
| "Last updated" date on all legal pages | `src/client/legal/config.ts` (`LEGAL_UPDATED`) |
| Privacy Policy (data table, processors, transfers, retention, rights) | `src/client/pages/legal/PrivacyPage.tsx` |
| Terms of Use | `src/client/pages/legal/TermsPage.tsx` |
| Cookie Policy (cookie/storage table) | `src/client/pages/legal/CookiesPage.tsx` |
| Version accepted at registration (stored per user) | `src/shared/legal.ts` (`TERMS_VERSION`) |
| Footer links and responsible-drinking line | `src/client/components/SiteFooter.tsx` |
| Cookie banner | CookieYes script at the top of `index.html` |

### Checklist when updating

1. Edit the relevant page(s) so they describe what the code **actually does**. Don't promise
   anything the code doesn't do; if a promise needs code (e.g. a deletion job), build it too.
2. Set `LEGAL_UPDATED` to today's date.
3. If the Terms or Privacy Policy change **materially**, also set `TERMS_VERSION` to today's date
   (new sign-ups record it) and tell the owner that existing account holders should be notified.
4. Update the data inventory below.
5. Tell the owner in your reply what changed in the legal pages and why. Flag anything that needs
   their action (e.g. a new processor's DPA, an ICO fee change, CookieYes rescans/categories) or
   that a solicitor should review: payments, competitions, anything involving minors, health
   claims, or sale of alcohol.

## Data inventory (keep current)

| Data | Where | Retention |
| --- | --- | --- |
| Account: email, display name (private), username (public), PBKDF2 password hash, terms version and acceptance time, email verified time, `role` ('admin' or NULL), `suspended_at` | D1 `users` | Until the user deletes the account (My account → `POST /api/me/delete`, or an admin deletes it; both use `deleteUserData` in `src/worker/account.ts`: removes account, crawls, stops, ratings, sessions, tokens, 2FA data, unlinks their reports) or asks by email. Suspended accounts kept until deleted. D1 Time Travel backups up to 30 days |
| Two-step login (opt-in): TOTP secret (`totp_secret`, `totp_pending` during setup), SHA-256 hashes of 10 recovery codes, `totp_enabled_at` | D1 `users`; pending logins in `login_challenges` (SHA-256 id, 10 min) | Until turned off or account deleted; a recovery code is removed when used. Expired challenges deleted on next login / overview load |
| Reports: crawl id/slug/name, reason, details (≤500 chars), reporter user id if logged in, status/outcome, resolving admin | D1 `reports` (`POST /api/crawls/:slug/report`) | Resolved reports deleted 12 months after resolution (lazy clean-up in `overview()` in `src/worker/admin.ts`). Reporter id nulled if they delete their account |
| Pub reports ("Closed or changed?" on pub pages): venue id/slug/name, reason, details (≤500 chars), reporter user id if logged in, status/outcome, resolving admin | D1 `venue_reports` (`POST /api/venues/:slug/report`, `src/worker/venueUpkeep.ts`) | Same as crawl reports: resolved ones deleted after 12 months; reporter id nulled on account deletion; included in data export |
| Admin audit log: admin id and username, action, target (venue slug, user id, crawl slug), JSON detail (may hold old/new usernames) | D1 `admin_audit` (`audit()` in `src/worker/admin.ts`) | 2 years (same lazy clean-up) |
| Ratings: user id, crawl id, 1–5 stars, timestamps | D1 `ratings` | Until removed, crawl deleted or account deleted. Only average and count are ever shown |
| Email verification tokens (SHA-256, expiry) | D1 `email_verifications` | 3 days validity; deleted when used, superseded, or (expired) when anyone is next sent a link |
| Sessions (SHA-256 of cookie token, expiry) | D1 `sessions`, cookie `pr_session` | 30 days / logout / password reset |
| Password reset tokens (SHA-256, expiry) | D1 `password_resets` | 1 hour validity; deleted when used or superseded |
| Crawls: name, stops (our venue `stops.venue_id` and/or a Google Place ID; Google-only stops are shown as our venue once one with that Place ID is published, worked out when read), order, visited dates, notes (only logged-in editors can write them), country code, area Place ID, start date/time, minutes per stop, owner. Meeting point: one of our venues (`meet_venue_id`), a pin the editor dropped and named (`meet_name`, `meet_lat`, `meet_lng`, rounded to ~1 m; shown to everyone who can see the crawl), or (older crawls) a Google Place ID (`meet_place_id`) | D1 `crawls`, `stops` | Until deleted. An account is required to create one. Public to anyone with the share link once the owner's email is verified (before that, editors only, and link previews are generic). If the owner makes it public (`crawls.is_public`, `published_at`), it's listed in `/community` with their username; notes and visit dates are then stripped for non-editors. Others can copy the route (`copy_count`); copies are theirs. Link previews (`src/worker/sharePreview.ts`) expose the name, town, pub count and start date/time to messaging apps. Town pub lists show each pub's total crawl count (all crawls, anonymous) for "Most popular" |
| Venue directory (business listings, not user data): name, address, postal town, locality, region, postcode, location, FSA id and food hygiene rating, kind (main type) and `extra_kinds` (",bar,": other types it also is, from specific Google types or set by an admin), `verified` (Google's suggestion: 1 = it's a drinking place, 0 = not, null = not checked), `published_at`/`published_by` (an admin published it: **only published venues are public**), admin edits per field (`edited_fields`, e.g. ",name,town,": only those survive re-imports and takeover merges; an edited name is never unmarked, even when it matches the FSA's; `admin_locked` = has any edit; the FSA's own values kept in `fsa_name`/`fsa_address`/`fsa_town`/`fsa_locality`/`fsa_postcode`/`fsa_lat`/`fsa_lng` for "Use FSA's"; admins can place or move the map marker in the pub editor, marked `location` in `edited_fields` so updates never move it), checked by an admin (`checked_at`, `checked_by`), Google Place ID, previous names (`venue_names`: from merges, renames with "keep the old name", or typed by an admin; shown and searchable), owner/brewery (`operator_id` → `operators`: pub company, brewery or independent; a business category, never a person) | D1 `venues` (+ `venues_fts`, `fsa_imports`), built per council area at `/admin/venues`: FSA import (`src/worker/venues.ts`), then a Google check (`src/worker/venueDiscovery.ts`). Only published venues (`published_at` set, active, a drinking kind) are public; imports and Google checks only prepare suggestions. Admins go through a town at Admin → Pubs and Publish / Keep hidden each venue (or publish every Google-confirmed one in a town at once). `fsa_changed_at` > `checked_at` = "Changed since you checked". On checked or published venues (`HELD` in `src/worker/venueReview.ts`), FSA changes to name/address/town/locality/postcode are not applied: they wait in Admin → To review (`/admin/review`), worked out from `fsa_*` vs ours vs `fsa_reviewed` (JSON snapshot of the FSA's values when an admin last looked: set on check/publish/edit/"Keep mine"); held venues the FSA drops get `fsa_gone_at` (Mark closed / Keep open = `'kept'`) instead of closing. Unchecked venues still follow the FSA. When a name or town changes (admin edit, or an import fixing an auto-made link) the slug changes and `venue_slug_redirects` keeps the old address working | Refreshed on re-import, automatically every 30 days (hourly Cron Trigger re-imports the oldest area: `scheduledUpkeep` in `src/worker/venueUpkeep.ts`; logged as "automatic"); FSA venues gone from the register are marked closed (an admin-closed venue stays closed). Google finds with no FSA pub record are looked up in all FSA categories near the same spot (`src/worker/venueMatch.ts`); a name match is added with `source = 'fsa_match'` from the FSA's data (only the Place ID from Google) and refreshed one by one after each area import (closed when the FSA drops it). After each import, a closed venue + a new FSA record at the same postcode or within 40 m become a `venue_merge_candidates` pair for an admin to merge (keeps the old record's slug, Google link, photos, history) or dismiss. Source: Food Standards Agency, Open Government Licence v3.0, so keep the attribution on pub pages |
| Venue photos (ours, taken by the team): two JPEG sizes, re-encoded in the browser so no EXIF/GPS (server refuses JPEGs with EXIF), uploader's user id, order (first = cover). People must not be recognisable; removal on request | R2 bucket `pint-route-photos` (binding `PHOTOS`, served by the Worker at `/media/venues/…`, 1-day cache) + D1 `venue_photos` (`src/worker/photos.ts`) | Until an admin deletes them (deletes the R2 objects too) |
| Saved walking routes (openrouteservice): pair of rounded coordinates, distance, duration, polyline. Not linked to a crawl or user (a pair may include a dropped meeting pin's position) | D1 `walk_legs` (`src/worker/walking.ts`) | Reused for 90 days; rows older than 120 days deleted by the hourly cron (`scheduledUpkeep`) |
| Overture Maps places (business listings, not user data): UK pubs, bars, taprooms and nightclubs (Overture id, name, kind, position, address, postcode, confidence), extracted monthly by `.github/workflows/overture.yml` (`scripts/overture/extract.py`) | `public/data/overture/` half-degree tiles, read by the Worker via `ASSETS` only (`/data/*` answers 404 to the public). Per area (Admin → Imports → Overture, and each automatic monthly re-import of areas that have had one): `src/worker/overture.ts` matches places to our venues (sets `venues.overture_id`, nothing else), parks the rest in D1 `overture_finds`, then adds each one hidden: from the FSA's data if found in another FSA category (`source = 'fsa_match'`), else from Overture's (`source = 'overture'`). Overture-sourced venues follow Overture's type/address/postcode/position only while not checked or published (`HELD`) and per unedited field; never their name or slug | `overture_finds` rows deleted as handled. Licences: CDLA Permissive 2.0, Apache 2.0 (Foursquare), CC0: credit on pub pages, directory and Terms; `public/data/overture/NOTICE.txt` |
| Google finds with no FSA record (Place ID, kind, coordinates) | D1 `google_candidates` | Coordinates refreshed by each Google check; rows older than 30 days deleted (Google's caching limit) |
| Guest edit tokens, last country | Browser localStorage `pint-route:crawls`, `pint-route:last-country` | Until cleared |
| Location, "near me" | Sent to Worker and Google, not stored; rounded copy cached ≤5 min. Pub directory "Use my location": rounded, to the Worker only. Town list "Show distances": on the device only | Transient |
| Location, "Show my location" (live dot on map) | Browser only (`watchPosition`); never sent to the Worker. The map provider sees map image requests for the area shown (Google on crawls with a Google place; OpenFreeMap on other crawls, pub pages and `/pubs/map`). "Put the pin where I am" in the meeting-point sheet only moves the pin on the device until the editor saves it. On the pub map (`/pubs/map`), the visible map bounds go to `/api/venues/in` to load pubs (not stored) | Until switched off / page closed |
| IP address, request logs | Cloudflare (Workers observability logs); rate-limiter keys (IP, email, user id) | Short-term |
| Cookie consent | CookieYes cookie `cookieyes-consent` | 1 year |
| Usage stats: anonymous daily counts per event (+ coarse detail such as a country code; `google_call` counts Google requests by price tier) | D1 `usage_daily` (written by `src/worker/usage.ts`) | Indefinite (not personal data) |
| Share-link view count per crawl | D1 `crawls.shared_views` | With the crawl |
| Website analytics (pages, referrer, browser, country; cookieless) | Cloudflare Web Analytics (auto-injected beacon) | Cloudflare's retention |

**Usage stats rule:** `usage_daily` must never hold user ids, emails, IPs, session ids or crawl
slugs. If per-user analytics are ever wanted (e.g. PostHog), that needs CookieYes consent, a new
processor and legal updates.

**Processors:** Cloudflare (hosting, D1, logs, cookieless Web Analytics), Google Maps Platform (Places search as the
planner's fallback, details of Google-only stops, hours, Routes and Maps JS on crawls that include a Google place; the
browser loads Maps directly; we don't use Google photos any more, venue photos are our own in R2), openrouteservice by
HeiGIT gGmbH, Germany (walking routes for crawls made of our venues; the Worker sends only coordinates, secret
`ORS_API_KEY`; credit "© openrouteservice.org by HeiGIT, Map data © OpenStreetMap contributors"),
OpenFreeMap (OpenStreetMap map images for the MapLibre maps on pub pages, `/pubs/map`, crawls made of our venues and the meeting-pin picker, loaded by the browser; no cookies;
`BASE_STYLE` in `src/client/mapStyle.ts`, the one line to change to self-host on R2; recoloured there to the Pint Route look), Resend (transactional email), CookieYes (consent).
The optional `GOOGLE_CLOUD_SA_KEY` (Monitoring Viewer only) lets `/stats` read aggregate Google
API usage and quotas from Cloud Monitoring (`src/worker/googleCloud.ts`); no user data goes to Google there.
Google Maps terms require us to bind users to the Google Maps/Google Earth Additional Terms and
Google Privacy Policy. Keep that section in the Terms.

**Google Places terms:** store only Place IDs in D1 (`venues.google_place_id` included: venue names
and addresses there come from the FSA, never from Google). Names, hours, photos and locations must be
fetched live, with short-lived caching only. Google places and Google route polylines may only be shown
on a Google map: `usesOwnMap` (`src/shared/crawlMap.ts`) decides per crawl, and `OpenCrawlMap` never draws a
route whose `source` is `"google"`.

**Food hygiene badges:** pub pages show the FSA's official rating images from `public/hygiene` (their
open-data image pack, `FSA-README.txt` there; `hygieneBadge()` in `src/client/venues.ts` picks one: FHIS for
Scotland, bilingual for Wales). FSA rules: never alter the images, show only the current rating, don't imply FSA
endorsement, and show when the data was last updated (the page shows the inspection date and `seen_at`, and
links to the live rating). The Terms (section 2) say this too.

**Anti-spam:** creating a crawl needs an account; share links and previews only work once the
owner has verified their email (`assertVisible` in `src/worker/crawls.ts`); web links are rejected
in crawl names, notes and display names (`src/shared/content.ts`); rate limits cover login,
Google-backed endpoints (`GOOGLE_LIMITER`, per IP) and crawl creation (`CREATE_LIMITER`, per user).
Accounts that existed before verification was added were marked verified by migration 0009.

**Community:** usernames are checked by `src/shared/username.ts` (format, reserved names, a small
block list); blank at sign-up means one is generated, and older accounts get one on first use.
Public crawls need the owner's email confirmed and at least 2 pubs. Ratings need a confirmed email
(creators may rate their own; the crawl page discloses it). Moderation: the Report link opens a form
(`ReportSheet.tsx`) that files a report into the admin dashboard (`/admin/crawls`), where admins dismiss,
unpublish or delete. Admins also get an "Unpublish" button on public crawls.

**Admin dashboard (`/admin`, `src/worker/admin.ts`, `src/client/pages/admin/`):** Overview, To review, Pubs (table with filters; edit, publish/keep hidden/unpublish,
mark closed/reopen, reject with a reason (`status = 'hidden'`, `reject_reason`; counts as checked, never public, left alone by updates)/undo, one or many; move map markers; add by hand), Imports (FSA + Google check), Users (rename, confirm email, log out everywhere,
suspend, make/remove admin, delete), Crawls & reports, Stats, Activity log. Admins are `users.role = 'admin'`;
`ADMIN_EMAILS` still works as a fallback. Every admin write must call `audit()`. Admins can't suspend, demote
or delete themselves, and must remove another admin's role before suspending or deleting them. Two-step login
(TOTP, `src/worker/totp.ts`) is available to everyone and nagged for admins; password reset does not log a
2FA account in.

## Known gaps to close

- Moderation is manual (reports reviewed in `/admin/crawls`); no automatic filtering beyond the link and
  username checks. Two-step login is not yet *required* for admins (only prompted).
- No cleanup job yet for long-unused guest crawls (the policy only says we *may* delete them).
