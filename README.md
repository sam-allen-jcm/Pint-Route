# Pint Route 🍺

A mobile-first pub crawl planner. Search for pubs, build a crawl, see the walking
route between stops, tick pubs off as you go, and share a read-only link with your mates.

- **Front end:** React + Vite, served as Workers static assets
- **API:** Cloudflare Worker under `/api/*` (via `@cloudflare/vite-plugin`)
- **Database:** Cloudflare D1 (binding `DB`), SQL migrations in [`migrations/`](migrations)
- **Google:** Places API (New) and Routes API called **only from the Worker**; Maps JavaScript API in the browser

There's no local development setup to maintain. Everything builds and deploys in
Cloudflare Workers Builds from this GitHub repo.

---

## 1. One-time setup

### Create the D1 database

Create it in the Cloudflare dashboard (**Storage & Databases → D1 → Create**) and name it
`round-trip-db`. If you'd rather use a terminal, run `npx wrangler d1 create round-trip-db`.

Its ID is set as `database_id` in [`wrangler.jsonc`](wrangler.jsonc). If you ever recreate
the database, update that value and commit it.

### Google Cloud keys

You need **two separate API keys**:

| Key | Used by | Enable these APIs | Restrict it by |
| --- | --- | --- | --- |
| Server key → `GOOGLE_PLACES_API_KEY` | Worker only | **Places API (New)**, **Routes API** | API restrictions (those two APIs). There's no referrer, because calls come from Cloudflare. |
| Browser key → `VITE_GOOGLE_MAPS_KEY` | Browser map | **Maps JavaScript API** | **HTTP referrer**, e.g. `https://pint-route.<your-subdomain>.workers.dev/*` and your custom domain |

> The walking route uses the **Routes API** (`computeRoutes`, `WALK`) from the Worker,
> because the legacy Directions API can't be enabled on new Google Cloud projects.

### Google usage and daily limits on /stats (optional)

The "Google Maps today" card on `/stats` reads today's request counts and your **per-day
quota limits** live from Google Cloud Monitoring (refreshed every 5 minutes). Only aggregate
counts are read, nothing about users. To connect it:

1. Google Cloud console → **APIs & Services → Library** → enable **Cloud Monitoring API**.
2. **IAM & Admin → Service Accounts → Create service account** (e.g. `pint-route-stats`).
   Grant it one role: **Monitoring Viewer**. Nothing else.
3. Open the account → **Keys → Add key → Create new key → JSON**. A `.json` file downloads.
4. Cloudflare → Worker → Settings → **Variables and Secrets** → Add → type *Secret*, name
   `GOOGLE_CLOUD_SA_KEY`, and paste the **whole contents** of that file. Then delete the file.
5. Daily limits: **IAM & Admin → Quotas & System Limits**, filter by *Places API (New)*,
   *Routes API* or *Maps JavaScript API*, tick the "per day" quotas and **Edit**. Any per-day
   limit you set shows on `/stats` with a bar (amber at 70%, red at 90%).

Google's quota day resets at midnight Pacific Time, so the card shows when that is locally.

The map uses Advanced Markers, which need a Map ID. It defaults to Google's `DEMO_MAP_ID`.
To use your own styled map, set `VITE_GOOGLE_MAPS_MAP_ID` (optional).

### Email (Resend)

Password-reset emails are sent with [Resend](https://resend.com) from `noreply@pintroute.com`.

1. Create a Resend account, then **Domains → Add domain** → `pintroute.com`.
2. Add the DNS records Resend shows (SPF, DKIM) to `pintroute.com` in Cloudflare
   (**DNS → Records**). Resend's "Sign in to Cloudflare" button can add them for you.
   Wait until Resend shows the domain as **Verified**.
3. **API Keys → Create API key** with *Sending access*, restricted to `pintroute.com`.
4. Add it to the Worker as the `RESEND_API_KEY` secret (see the table below).

The sender address is the `EMAIL_FROM` variable in `wrangler.jsonc`, and links in emails use
`APP_URL` (`https://pintroute.com`), whichever address the request came in on. Until the key is set,
reset requests still succeed for the user, but no email is sent and the Worker logs an error.

---

## 2. Cloudflare Workers Builds settings

Connect the repo in **Workers & Pages → Create → Import a repository**. If the Worker already
exists, go to **Worker → Settings → Build**. Then set:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy` |
| Root directory | `/` (repo root) |

The Worker name must be **`pint-route`**, which matches `name` in `wrangler.jsonc`.

`npm run build` runs `vite build`, which outputs the client assets (`dist/client`) and the
Worker (`dist/pint_route`). It also writes a redirect config (`.wrangler/deploy/config.json`)
that `wrangler d1 migrations apply` and `wrangler deploy` both pick up automatically.

### Secrets and variables

| Name | Kind | Where to set it | Notes |
| --- | --- | --- | --- |
| `GOOGLE_PLACES_API_KEY` | **Runtime secret** | Worker → Settings → **Variables and Secrets** → Add → type *Secret* (or `npx wrangler secret put GOOGLE_PLACES_API_KEY`) | Server-side key. Never exposed to the browser. |
| `ADMIN_EMAILS` | **Runtime secret** | Worker → Settings → **Variables and Secrets** → Add → type *Secret* | Comma-separated emails treated as admins (must be registered accounts). Optional now that admins are `users.role = 'admin'`; kept as a fallback. |
| `GOOGLE_CLOUD_SA_KEY` | Runtime secret (optional) | Worker → Settings → **Variables and Secrets** → Add → type *Secret* | Whole JSON key of a Google Cloud service account with only **Monitoring Viewer**, for the Google usage card on `/stats`. See "Google usage and daily limits". |
| `ORS_API_KEY` | **Runtime secret** | Worker → Settings → **Variables and Secrets** → Add → type *Secret* (or `npx wrangler secret put ORS_API_KEY`) | Free openrouteservice key (sign up at openrouteservice.org → Dashboard → Tokens; free plan ~2,000 routes/day). Walking routes for crawls made of our own pubs. Without it those routes are straight-line guesses. |
| `RESEND_API_KEY` | **Runtime secret** | Worker → Settings → **Variables and Secrets** → Add → type *Secret* | Resend API key for password-reset emails. |
| `VITE_GOOGLE_MAPS_KEY` | **Build variable** | Worker → Settings → **Build** → **Variables and secrets** | Inlined into the JS bundle at build time, so it must be a *build* variable. It's public, so restrict it by HTTP referrer. |
| `VITE_GOOGLE_MAPS_MAP_ID` | Build variable (optional) | Same as above | Defaults to `DEMO_MAP_ID`. |

After changing a build variable, trigger a new build (push a commit or use **Retry build**)
so the new value gets baked in. The runtime secret survives deploys and takes effect without
a rebuild.

---

## 3. Database migrations

Migrations are plain SQL files in [`migrations/`](migrations), numbered in order
(`0001_init.sql`, `0002_….sql`, …).

They're applied automatically on every deploy by the first half of the deploy command:

```sh
npx wrangler d1 migrations apply DB --remote
```

Wrangler records applied migrations in a `d1_migrations` table, so each file runs exactly
once and re-running is a no-op. To change the schema, add a **new** numbered file. Never
edit one that has already been applied. If a migration fails, the `&&` stops the deploy, so
the previous version keeps serving.

The API token Workers Builds uses needs **D1 edit** permission. The token Cloudflare creates
for Workers Builds normally includes it. If you use a custom token, add *Account → D1 → Edit*.

---

## How it works

### Data & Google terms

- D1 stores **only Place IDs** plus our own data: crawl name, stop order, visited date and notes,
  and each crawl's country code and **area** (the Place ID of its town/city, or of the country).
  See [`migrations/0001_init.sql`](migrations/0001_init.sql).
- Names, addresses, opening hours and business status are fetched **live** from
  Places via the Worker. They're cached only briefly (5 min for details and search, 10 min
  for routes) in isolate memory and the Cloudflare Cache API. They're
  never written to D1.
- Every Google request sends a **field mask**. Search asks only for basic fields (id, name,
  address, location, status, type). Details come in two separate calls to keep costs down:
  **basic** (name, address, status) and **hours** (Google's most expensive tier), which is only
  asked for when hours are shown: a tap on "Opening times" on a pub page, or on a crawl that has
  a date (arrival checks) or where someone taps "Check opening times". Pub pages make no Google
  call on load. Adding a stop checks the Place ID with an ID-only request, which Google doesn't charge for.
- Every Google call (cache misses only) is counted by type in `usage_daily` (`google_call`), shown
  in Admin → Stats → "Google calls by type".
  Routes asks only for leg distance, duration and polyline.
- **Maps:** pub pages and the pub map (`/pubs/map`) use **MapLibre** (`maplibre-gl`, bundled, loaded
  only on those pages) with OpenStreetMap images from **OpenFreeMap** (free, no key), recoloured to the Pint Route look (no 3D buildings or business icons): `BASE_STYLE` in
  `src/client/mapStyle.ts`. To self-host later (a Protomaps UK file on R2), only that URL
  changes.
- **Crawls made of our own pubs** (`stops.venue_id`; Google stops are linked automatically once
  their venue is published) use the same MapLibre map (`OpenCrawlMap.tsx`), our own names,
  addresses and locations (no Google details call), and walking routes from **openrouteservice**
  (`src/worker/walking.ts`, secret `ORS_API_KEY`). Each walk between two points is saved in D1
  (`walk_legs`, coordinates only, refreshed after 90 days, deleted after 120 by the hourly cron), so
  a pair of pubs is only routed once. The planner searches our directory first and falls back to
  Google; meeting points are one of our pubs or a named pin dropped on the map. Any crawl with a
  Google place (or an older Google meeting point) keeps the Google map and Google routes, since
  Google's terms only allow Google places and routes on Google maps. The rule is `usesOwnMap` in
  `src/shared/crawlMap.ts`, shared by the client and the route endpoint.
- **Venue photos are our own**, not Google's: admins upload them in the pub editor. The browser
  resizes each to 1600 px plus a 480 px thumbnail and re-encodes as JPEG (dropping EXIF/GPS);
  they're stored in the R2 bucket `pint-route-photos` (binding `PHOTOS`) and served at `/media/…`.
  Create the bucket once: Cloudflare dashboard → R2 → Create bucket → `pint-route-photos`.

### Where a crawl is

- New crawls pick a **country** (defaulting to the last one used on that device, else the
  phone's region) and an optional **town or city**, suggested by Places Autocomplete limited to
  that country (`(cities)` types, with a session token so typing plus the final lookup bill as
  one session). The Worker checks the town is in the chosen country.
- Without a town, the country's own Place ID is looked up and stored instead.
- Editors can change the country/town later by tapping the 📍 chip in the crawl's header.
- Once a crawl has stops, pub searches are biased towards, sorted by and labelled with the
  straight-line distance from the **last stop** ("120 m from The Wheatsheaf"); "near me"
  results are measured from the user.
- The area's location and bounds are fetched live (Essentials fields, cached 5 minutes). A crawl
  with no stops opens with the map framed on it, and text searches prefer results there.

### Crawl screens

- **Stops** tab: the crawl as you walk it: meeting point, each pub with "Tick off" (editors) and
  notes (shown to all; only logged-in editors can add or edit them, enforced by the API).
- Sections are switched from the pinned header: on desktop, **Stops** / **Edit crawl** buttons next to Share (the map is always shown beside the list); on phones, a **☰ menu** with Stops, Map, Edit crawl, Share and My crawls. Nothing is fixed to the bottom of the screen, which is left free for the cookie-settings button.
- **Map** tab (phones; always visible beside the list on wide screens): stops, route, meeting point,
  and **Show my location**, a live blue dot with an accuracy circle that follows you as you walk
  while the page is open. The position stays in the browser.
- **Edit crawl** tab (editors): meeting point, reorder (▲/▼) and remove (✕) stops, add pubs, and
  delete the crawl.

### Start time and opening hours

- A crawl can have an optional start date and time (set when creating it, or in **Edit crawl → When**)
  and an optional "time at each pub". Stored as local wall-clock time
  (`crawls.starts_at`, `crawls.minutes_per_stop`).
- With a date but **no** time at each pub, each stop shows its opening hours for that date
  ("Sat 31 Oct: 11:00 – midnight", or "closed all day"), using `openingsOn()` in `src/shared/hours.ts`.
- With a time at each pub as well, each stop instead shows an estimated arrival time: start, plus walking legs, plus time at earlier pubs.
  It also shows whether the venue will be open then ("Open until 11 PM", "⚠ Closes 10:30 PM, soon after
  you arrive", "⚠ Closed then, opens 5 PM"), worked out from Google's opening-hours periods
  (`src/shared/hours.ts`). It uses the dated hours for the next 7 days, which include holidays, and the
  regular weekly hours further ahead.

### Branding on shared crawls

- The crawl header shows a "🍺 Pint Route" wordmark on desktop and a small "PINT ROUTE" label above
  the crawl name on phones. Its contents line up with the page content (same max width as the
  list + map). The browser tab reads "<crawl name> · Pint Route".
- Link previews (WhatsApp, iMessage, Slack…) use Open Graph tags in `index.html` and
  `public/og-image.png` (1200×630). For `/c/<slug>` the Worker runs first (`run_worker_first`)
  and rewrites the tags with `HTMLRewriter` (`src/worker/sharePreview.ts`). The title becomes
  "<crawl name> · Pint Route" and the description e.g. "A pub crawl in London · 8 pubs ·
  Sat 31 Oct, 13:00". Unknown crawls get the generic preview.

### Meeting point

- A crawl can have an optional **meeting point** before stop 1. It can be any place (a market,
  station, landmark or address), chosen with Places Autocomplete without a type filter and biased
  to the crawl's town. Only its Place ID is stored (`crawls.meet_place_id`); its name, address and
  location are fetched live.
- The walking route starts there, the map shows it with a 🚩 marker, and before any pubs are
  added, pub searches measure distance from it.

### Walking route

- Routes API (`WALK`) gives each leg's time, distance and line. Google sticks to official
  pedestrian crossings, so two pubs facing each other across a road can get a long detour.
  When the stops are under **200 m** apart and Google's route is more than **twice** the
  straight-line distance, the leg is replaced by the direct way across (straight line, ×1.2
  for the distance, at 1.3 m/s), labelled "just across the road".

### Analytics

- **Cloudflare Web Analytics** (enabled in the dashboard with automatic injection) covers visitors,
  page views, referrers, countries, devices and page speed. It's cookieless.
- **Usage events**: the Worker counts actions as anonymous daily totals in D1 (`usage_daily`):
  crawls created (by country), pubs added/removed/ticked off, searches, shared crawls opened,
  sign-ups, log-ins, password resets. Actions only the browser sees (share sheet, map tab) are
  reported via `POST /api/events` (allow-listed names only). No user, IP or crawl identifiers
  are stored.
- **`/stats`**: a private dashboard (tiles, new-crawl funnel, daily charts, top countries and
  towns), one tab of the admin dashboard.

### Admin dashboard (`/admin`)

For admin accounts (`users.role = 'admin'`, or an email in the `ADMIN_EMAILS` secret as a fallback).
Code: `src/worker/admin.ts`, `src/client/pages/admin/`, `src/client/components/AdminLayout.tsx`.

- **Overview**: counts (users, crawls, public crawls, reports, pubs listed/edited, areas), alerts
  (open reports, Google finds, areas not yet Google-checked), newest users and crawls, recent admin actions.
- **Pubs** (`/admin/pubs`): every venue with search and filters (status, type, council area), bulk
  approve/hide, inline editing (same panel as the pub page) and **add a pub by hand**.
- **Imports** (`/admin/imports`, was `/admin/venues`): FSA import, Overture and Google check per council area.
- **Users** (`/admin/users`): search, then rename username, confirm email, log out everywhere, suspend,
  make/remove admin, delete. Suspending logs them out, blocks login and unpublishes their crawls.
- **Crawls & reports** (`/admin/crawls`): reports from the Report form (dismiss / unpublish / delete),
  and every crawl (unpublish / delete).
- **Activity log** (`/admin/log`): every admin action (`admin_audit`), kept 2 years.
- **Two-step login** (TOTP) for any account in My account; admins are prompted to turn it on.
  Make the first admin in D1: `UPDATE users SET role = 'admin' WHERE email = '…'`.

### Legal and compliance

- **CookieYes** consent banner script is loaded first in `index.html`.
- Legal pages: `/privacy`, `/terms`, `/cookies`, linked from a footer on every page along with
  "Cookie settings" (reopens CookieYes) and a responsible-drinking link.
- Registration requires ticking a legal-drinking-age + Terms/Privacy box. The server rejects
  sign-ups without it and records `terms_version` and `terms_accepted_at` on the account.
- **These pages must be kept in step with the code.** The rules, file locations and data
  inventory are in [`CLAUDE.md`](CLAUDE.md).

### Closed pubs

- Search results hide anything whose `businessStatus` isn't `OPERATIONAL`, and say how many were hidden.
- Stops already on a crawl that later close are **flagged** with a red "Permanently closed" or
  "Temporarily closed" badge, and their map pin turns grey.

### Accounts

- Viewing a shared crawl needs no account, but **creating a crawl does**. Logged-out visitors
  fill in the crawl details, then a "Save your crawl" step asks them to sign up (or log in),
  and the crawl is created in their account. Crawls made by guests before this change keep
  working through their edit tokens.
- **Email verification:** sign-up sends a "Confirm your email" link (Resend, 3-day token in the
  URL fragment, `/verify-email#token=…`, only the SHA-256 stored in `email_verifications`).
  Until the owner confirms, their crawls work for them and anyone with edit rights, but the
  share link returns 403 `{ code: "unverified" }` to everyone else and the WhatsApp/iMessage
  preview is generic. Resetting a password also marks the email verified (it proves access).
  Accounts that existed before this was added were marked verified by migration 0009.
- **Anti-spam:** web links are rejected in crawl names, notes and display names
  (`src/shared/content.ts`); crawl creation is limited to 10 a minute per account
  (`CREATE_LIMITER`), and Google-backed endpoints (`/api/places/*`, a crawl's route and
  adding stops) to 300 a minute per IP (`GOOGLE_LIMITER`) to protect the Google bill.
- Passwords are hashed with **PBKDF2-SHA256** (random 16-byte salt, 100,000 iterations, the
  maximum Workers' WebCrypto allows). The iteration count is stored with each hash so it can
  be raised later.
- Logging in sets a random session token in an **HttpOnly, Secure, SameSite=Lax** cookie
  (`pr_session`, 30 days). D1 stores only its SHA-256, so a database leak doesn't expose live
  sessions. Logging out deletes the session.
- Login and registration are **rate-limited** with Workers Rate Limiting bindings: 10 attempts
  a minute per email address, and 60 a minute per IP (looser, because many phones share an IP
  on mobile networks and pub Wi-Fi). Failed logins don't reveal whether an email has an account.
- A crawl created while logged in belongs to that account. On login or sign-up, crawls created
  on that device as a guest are moved into the account, using the edit tokens stored there.
  Owners can edit their crawls from any device they're logged in on. Logging out removes this
  device's edit tokens for the account's crawls, so the next person on a shared phone can't
  edit them.
- **Password reset:** "Forgot password?" emails a one-time link (via Resend) that expires
  after 1 hour; requesting a new link cancels the old one. The token travels in the URL
  fragment (`/reset-password#token=…`) so it never reaches server logs, and D1 stores only
  its SHA-256. Setting a new password signs the account out everywhere and logs in on that
  device. The response is identical, and equally fast, whether or not the email has an account.
- **Not built yet:** changing email or password while logged in, and deleting an account.

### My account and Community

- **My account** (`/account`): the user's crawls (open, edit, share, make public/private,
  delete), username and name, email change (needs the password; the new address must be
  confirmed and the old one gets a notice), password change (signs out other devices),
  **Download my data** (JSON) and **Delete account** (password + confirmation; deletes the
  account, crawls, stops and ratings at once and emails a notice).
- **Usernames** are public and shown on public crawls instead of names. Optional at sign-up
  (blank = generated, e.g. `HoppyBadger42`), changeable later, unique ignoring case. Rules
  in `src/shared/username.ts`.
- **Public crawls**: the owner (email confirmed, at least 2 pubs) can switch a crawl to public
  in its Edit tab or in My account. Public crawls appear in **Community** (`/community`, top
  rated or newest, country filter, name search) and on the home page. People who can't edit a
  public crawl don't see its notes or ticked-off dates. Anyone logged in can **copy** a public
  crawl's route into their own account.
- **Ratings**: 1–5 stars, one per account (changeable; tap your rating again to remove it),
  confirmed email required. Creators can rate their own crawl; the crawl page then says the
  average includes it. "Top rated" sorts by
  `(sum + 6) / (count + 2)`, which pulls an average towards 3 stars until a crawl has a few
  ratings.
- **Moderation**: crawls have a Report link that opens a short form; reports land in
  `/admin/crawls`. Admins see an "Unpublish (admin)" button on public crawls.

### Pub directory (UK)

- **How it's built** (per council area, from the admin page **`/admin/imports`**):
  1. **Import** loads the area's licensed premises from the **Food Standards Agency** food hygiene
     rating API (business type "Pub/bar/nightclub", Open Government Licence v3.0). Re-importing
     refreshes it; FSA records that have left the register are marked closed.
  2. **Google check** (`src/worker/venueDiscovery.ts`): the admin page searches Google Places
     ("nearby", types pub/bar/brewery/brewpub/beer_garden/gastropub/irish_pub/night_club) over
     ~2 km cells, splitting any cell that hits Google's 20-result cap. Each drinking place Google
     returns (hotels, gyms, golf clubs etc. excluded by Google's primary type) is matched to its
     FSA record by name, distance and postcode, which becomes `verified = 1` with Google's
     category as its kind. FSA records Google didn't find become `verified = 0`. Google finds with
     no FSA record go to `google_candidates` for an admin to add (typing the name and postcode;
     its map position comes from our other venues at that postcode). Only Place IDs are kept
     from Google, plus candidate coordinates for under 30 days.
  3. **Overture** (`src/worker/overture.ts`): adds the pubs and bars the FSA doesn't list at all
     (e.g. pubs that serve no food) from **Overture Maps Places**, free open data we may store
     (CDLA Permissive 2.0 / Apache 2.0 / CC0). A monthly GitHub Action
     (`.github/workflows/overture.yml` → `scripts/overture/extract.py`, ~1 minute) writes the UK's
     ~95,000 drinking places to `public/data/overture/` as half-degree tiles and commits them to
     `main` (which redeploys); the Worker reads them through `ASSETS` and `/data/*` is 404 to the
     public. Per area: places are matched to our venues (name/distance/postcode, the pub name in an
     FSA "… PH" address, or same postcode and street number), the rest are looked up in all FSA
     categories (strict name match) and added from the FSA's data if found, otherwise from
     Overture's (`source = 'overture'`). All are hidden until published. Run it before the Google
     check so Google confirms and links the new ones. Areas that have had a pass get one again
     with each automatic monthly re-import. To run the extract by hand: GitHub → Actions →
     "Overture pubs extract" → Run workflow (or `pip install pyarrow && python scripts/overture/extract.py`).
  - **Only `verified = 1` venues are public**, so a town appears once its area is imported and
    checked. Admins can approve or hide any venue and edit its details.
- **Parsing** (`src/worker/venueParse.ts`, tested by `npm test`): names are tidied ("THE KINGS
  ARMS" → "The Kings Arms") and company names swapped for the venue's ("Newbury Catering Ltd at
  The Newbury" → "The Newbury"). The **postal town** is read from the address, dropping counties
  and council names like "West Berkshire" (but keeping councils that are towns, like Reading), and
  the line before it becomes the **locality** (village or district, e.g. Chieveley). With no town
  in the address, the commonest town in the same postcode district is used. Each venue's
  **region** comes from the FSA's council list. The **kind** (pub, bar, taproom, nightclub,
  members'/sports club, or "other" for gyms, halls, caterers…) is guessed from the name and
  address. Clubs and "other" are left out of lists, search and the map unless filtered for.
- **Town pub lists** (`/pubs/:town`): sort by distance from the town centre (median of its pubs, the
  default), nearest to me (worked out on the phone), most popular (how many crawls each pub is on,
  `crawlCount`) or A–Z (ignoring "The"); filter by type. `?sort=` keeps the choice in the URL.
- **More than one type:** `kind` is the main type (icon), `extra_kinds` the others, so a pub that's also a
  bar shows under both filters ("Pub & Bar"). The Google check fills it from *specific* Google types
  (`googleExtraKinds` in `venueParse.ts`; a plain "bar" tag is ignored because Google puts it on nearly
  every pub); admins can tick them in the editor.
- **Pubs the FSA files elsewhere:** many pubs are registered as "Restaurant/Cafe/Canteen" or
  "Hotel/B&B", so the pub-category import misses them and the Google check lists them as Google
  finds. After each Google check (or "Match with FSA records" in the finds panel), each find is
  looked up in all FSA categories within ~160 m (`venueMatch.ts`); a matching name is added from the
  FSA's data with `source = 'fsa_match'`. Company-style FSA names (Ltd, Company…) are flagged:
  Admin → Pubs → "Added by matching". Only unmatched finds are left to add by hand.
- **Keeping it current:** an hourly Cron Trigger (`"triggers"` in `wrangler.jsonc`) re-imports the
  council area whose FSA data is oldest, once it's over 30 days old (`venueUpkeep.ts`). New venues
  from re-imports aren't listed until approved (Admin → Pubs → "New, not checked yet") or the area is
  Google-checked again. Renames/takeovers (a venue closed + a new FSA record at the same postcode or
  within 40 m) are listed in Admin → Imports to **Merge** or dismiss. Pub pages have a
  **"Closed or changed? Tell us"** link; reports appear in Admin → Pubs (Fixed / Dismiss / Mark closed).
- **Publishing:** a venue is public only once an admin publishes it (`published_at`). The FSA import
  and Google check just prepare a suggestion ("Google says: it's a pub or bar ✓"). Each pub screen
  ends with **Keep hidden** or **✓ Publish — next**; a town list also offers "Publish the N pubs Google
  confirmed" for a quick launch. Pubs added by hand are published straight away. If the FSA's details
  change (or it closes) after you checked a pub, it appears under Show → "Changed since you checked".
- **Checking pubs (Admin → Pubs):** pick a town ("34 of 94 checked"), then go through its pubs one at
  a time (`/admin/pubs/:slug?town=…`). Each field shows where it came from (**FSA**, **Google**, **You**)
  and has its own Edit; an edit locks only that field (`edited_fields`), so the FSA keeps updating the
  rest, and **Use FSA's** puts a field back. **✓ Checked** marks it and moves to the next unchecked pub.
  Fields marked edited that match the FSA exactly are unmarked after each import.
- **Previous names** (`venue_names`): added automatically on a merge, when an admin renames with
  "It changed its name" ticked, or typed in the editor. Shown as "Previously known as…" and matched
  by search ("formerly …" on the result).
- **Owner or brewery** (`operators`, `venues.operator_id`): pub company, brewery or independent,
  picked in the editor (or added there). Shown on the pub page and as a tag on town pub lists. Setting only the owner doesn't lock
  the listing against FSA updates.
- **Display address** (`src/shared/venueAddress.ts`): street lines, then village, town and postcode,
  dropping repeats (council name, town twice, postcode in a line, the pub's own or old name at the
  start of the first line). The stored `address` is unchanged.
- **Renaming:** changing a venue's name or town gives it a new address (`/v/new-name-town`); the old
  one redirects (`venue_slug_redirects`), so shared links keep working.
- **Admin edits:** admins see a panel on each pub page to edit its name, type, address, town,
  village and postcode, approve it or hide it. Edits set `admin_locked`, so re-imports keep them.
  Admins also get a "Not listed" filter.
- **Public pages:** the home page offers Find a pub, Plan a crawl (`/crawls/new`) and Community.
  `/pubs` asks for your county, then your town ("Use my location" or typing also work); a town's list
  (`/pubs/<town>`) shows type, village, distance (worked out on the phone) and a rating slot.
- **Browse:** `/pubs` lists **counties** that have pubs (with a box that finds a county or town),
  `/pubs?county=<county>` lists that county's towns, and `/pubs/<town>` lists the town's venues (with
  villages). Counties come from `src/shared/counties.ts`, which puts every FSA council area in one county
  (England: ceremonial counties; Scotland and Wales: the council area; Northern Ireland: the six counties
  plus Belfast). A new FSA council area shows under "Other areas" until it's added there. Pub pages'
  breadcrumbs go Pubs › county › town. Admin → Imports picks a county first too (`?county=`).
  The older `/pubs/region/<region>` pages still work for old links.
- **Search** (`/pubs`): name/town words (D1 FTS5, prefix matching), a postcode or postcode
  district (`RG1`, `RG1 7XD`), or "Pubs near me" (bounding box, then exact distance). No Google
  calls. **Area pages:** `/pubs/reading`, `/pubs/rg1`. With no search, `/pubs` shows **Browse by
  town**: every imported town A–Z with its venue count (`venues.town_slug`, cached 10 minutes and
  cleared after each import).
- **Pub map** (`/pubs/map`, or `/pubs/map?area=reading` from an area page): pins for every venue
  on screen, loaded from `/api/venues/in` as the map moves (max 500 per view; zoomed out too
  far, it asks you to zoom in). Colour by kind, tap for a card with "View pub" and directions,
  "Show my location", and the same type filters. Only the Maps JS load costs Google money.
- **Pub pages** (`/v/<slug>`): our data plus the FSA hygiene rating (shown with the FSA's official badge images from `public/hygiene`, unaltered, from their open-data image pack), and on first view the venue
  is matched to Google (text search for name + postcode near its location, accepting only a
  similarly named place within 250 m). Only the Place ID is stored; hours and status are
  fetched live. "Add to a crawl" needs that match.
- **Write volume:** each imported venue writes several rows (the row, its indexes and the search
  index). The whole UK is roughly 50,000–70,000 venues, which is more than the D1 **free plan's
  100,000 rows written per day**. On the free plan, import a few areas a day; on Workers Paid
  it's fine.
- **Local testing:** set `FSA_API_BASE` in `.dev.vars` to point the import at a local copy of
  the API.

### On the night

- **Directions:** every walk between stops has a "Directions ↗" link to Google Maps walking
  directions (Maps URLs, with Place IDs), which opens the Maps app on phones.
- **Skip visited & closed pubs:** once a pub is ticked off or Google says it's closed, a switch
  (on by default) re-plans the route from the last visited pub through the ones still to go
  (`/route?stops=…&meet=0`), and moves the rest to a "Visited & skipped" list. Arrival
  estimates are hidden while skipping (pubs show their opening hours instead).
- **Drag to reorder** stops by the ⠿ handle in Edit crawl (pointer events, so mouse and touch);
  the ▲/▼ buttons stay for keyboard and screen-reader users.
- **Report:** shared and public crawls have a Report link that emails legal@pintroute.com.

### Sharing & editing

- Creating a crawl returns a random public **slug** (`/c/<slug>`) and a random private
  **edit token**. The database stores only a SHA-256 hash of the token.
- The token is kept in the creator's browser (`localStorage`) and sent as an
  `X-Edit-Token` header on writes. Anyone with just the slug link gets a read-only view.
- **Share → Copy private edit link** produces `/c/<slug>#edit=<token>` so you can edit on
  another phone. The token is in the URL fragment, which browsers never send to the server.
  The token is saved on that device and stripped from the address bar.
- Crawls are capped at 25 stops, which keeps them within the Routes API's waypoint limit
  for walking routes.

### API

"edit" means a valid `X-Edit-Token` header **or** a session cookie for the crawl's owner.

| Method & path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/places/search?q=&lat=&lng=&bias=` | – | Text Search (`q`, location-biased by `lat`/`lng`, else by `bias` = `south,west,north,east`; results filtered to drinking spots) or Nearby Search (`lat`/`lng` only: pubs, bars, breweries/taprooms, brewpubs, beer gardens, gastropubs, Irish pubs) |
| `GET /api/places/hours?ids=a,b&for=venue\|crawl` | – | Opening hours from Google, only when they're shown |
| `GET /api/places?ids=a,b,c` | – | Live details for stops |
| `POST /api/admin/venues/:slug/photos` | admin | Multipart `large`, `small` (JPEGs, no EXIF), `width`, `height`: add a venue photo |
| `DELETE /api/admin/photos/:id` / `POST /api/admin/photos/:id/cover` | admin | Delete a photo / make it the cover |
| `GET /media/venues/…` | – | Serves our venue photos from R2 |
| `GET /api/places/cities?q=&country=GB&session=` | – | Town/city suggestions within a country |
| `GET /api/places/anywhere?q=&country=&bias=&session=` | – | Any-place suggestions (for meeting points) |
| `POST /api/auth/register` | – | `{ name, email, password }` → creates account, sets session cookie |
| `POST /api/auth/login` | – | `{ email, password }` → sets session cookie, or `{ twoFactor, challenge }` if two-step login is on |
| `POST /api/auth/login/2fa` | – | `{ challenge, code }` (app code or recovery code) → sets session cookie |
| `POST /api/me/2fa/setup` / `enable` / `disable` | session | `{ password }` → secret + otpauth link / `{ code }` → recovery codes / `{ password, code }` |
| `POST /api/auth/logout` | session | Ends the session |
| `GET /api/auth/me` | – | `{ user }` (or `null`) |
| `POST /api/auth/forgot` | – | `{ email }` → emails a reset link if the account exists (always `{ ok: true }`) |
| `POST /api/auth/reset` | – | `{ token, password }` → sets the new password, ends other sessions, logs in |
| `POST /api/auth/verify` | – | `{ token }` → confirms the email address |
| `POST /api/auth/resend-verification` | session | Sends a new confirmation link (rate-limited) |
| `GET /api/me/crawls` | session | The user's crawls, newest first (with `isPublic`, `rating`) |
| `PATCH /api/me` | session | `{ name?, username? }` |
| `POST /api/me/password` | session | `{ currentPassword, newPassword }`, signs out other devices |
| `POST /api/me/email` | session | `{ password, email }`, new address must be confirmed |
| `GET /api/me/export` | session | Download of all the account's data (JSON) |
| `POST /api/me/delete` | session | `{ password }`, deletes the account and everything in it |
| `GET /api/community?sort=top\|new&country=&q=&page=` | – | Public crawls |
| `GET /api/venues?q=\|near=lat,lng&kind=&page=` | – | Search the pub directory (our data only) |
| `GET /api/admin/towns` | admin | Every town with venues: total, listed, checked |
| `POST /api/admin/venues/:slug/review` | admin | `{ action: publish\|keep_hidden\|unpublish\|uncheck }` |
| `POST /api/admin/towns/:slug/publish-confirmed` | admin | Publishes every unchecked, Google-confirmed venue in a town |
| `GET /api/operators` | – | Pub companies, breweries and "Independent" (for the editor) |
| `GET /api/venues/regions` | – | Regions with venue and town counts |
| `GET /api/venues/towns?region=` | – | Towns (all, or in one region) with counts and council, for browsing |
| `PATCH /api/admin/venues/:slug` | admin | `{ name?, kind?, address?, town?, locality?, postcode?, hidden? }` edit a venue (locks it against re-imports; showing it or giving it a drinking kind approves it) |
| `GET /api/admin/venues/discover/plan?authorityId=` | admin | Cells covering the area, and the check's start time |
| `POST /api/admin/venues/discover/cell` | admin | `{ authorityId, cell }` one Google search; `saturated` means split it |
| `POST /api/admin/venues/discover/finish` | admin | `{ authorityId, startedAt }` hides what Google didn't confirm |
| `GET /api/admin/venues/candidates?authorityId=` / `POST` / `DELETE …/candidates/:placeId` | admin | Google finds with no FSA record: list, add (`{ name, postcode }`), dismiss |
| `GET /api/venues/in?b=south,west,north,east&kind=` | – | Venues on the visible part of a map (max 500; 400 `zoom_in` if the area is too big) |
| `GET /api/venues/area/:area?kind=&page=` | – | Every venue in a town (by `town_slug`), council area or postcode district |
| `GET /api/venues/:slug` | – | A pub's page: our data, hygiene rating, live Google details once matched, public crawls including it |
| `GET /api/admin/venues/authorities` | admin | FSA council areas with our import status |
| `POST /api/admin/venues/import` | admin | `{ authorityId }` imports or refreshes that area |
| `PUT /api/crawls/:slug/public` | owner (admin may unpublish) | `{ isPublic }` |
| `POST /api/crawls/:slug/copy` | session | Copies a public crawl's route into the user's account |
| `PUT /api/crawls/:slug/rating` | session, confirmed | `{ stars: 1-5 \| null }` |
| `POST /api/me/claim` | session | `{ crawls: [{ slug, editToken }] }` → moves guest crawls into the account |
| `POST /api/crawls` | session | `{ name, countryCode?, cityPlaceId?, sessionToken?, startsAt?, minutesPerStop? }` → `{ slug, editToken }` owned by the user |
| `GET /api/crawls/:slug` | optional | Crawl + stops (`canEdit` from the token or ownership, `isOwner`, `ownerVerified`). 403 `unverified` for non-editors until the owner confirms their email |
| `PATCH /api/crawls/:slug` | edit | `{ name }`, `{ countryCode, cityPlaceId?, sessionToken? }` and/or `{ meetPlaceId \| null, sessionToken? }` |
| `DELETE /api/crawls/:slug` | edit | Delete crawl |
| `GET /api/crawls/:slug/route?stops=1,2,3&meet=0` | – | Walking route through the given stop ids in that order (defaults to the saved order): per-leg time, distance and polyline. Starts at the meeting point unless `meet=0` |
| `POST /api/crawls/:slug/stops` | edit | Add a stop `{ placeId }` |
| `POST /api/events` | – | `{ event }` anonymous count for browser-only actions (allow-listed) |
| `POST /api/venues/:slug/report` | – | `{ reason: closed\|renamed\|wrong_details\|not_a_pub\|other, details? }` "Closed or changed?" |
| `GET /api/admin/venue-reports?status=` / `POST /api/admin/venue-reports/:id` | admin | List / resolve `{ outcome: dismissed\|fixed\|closed }` |
| `POST /api/admin/venues/candidates/match` | admin | `{ authorityId }` looks the next 12 Google finds up in all FSA categories; call until `remaining` is 0 |
| `GET /api/admin/venues/merges` / `POST /api/admin/venues/merges/:id` | admin | Possible renames/takeovers / `{ action: merge\|dismiss }` |
| `POST /api/crawls/:slug/report` | – | `{ reason, details? }` files a report (rate-limited; reporter recorded if logged in) |
| `GET /api/admin/overview` | admin | Dashboard counts, alerts, recent activity (also deletes old reports/audit rows) |
| `GET /api/admin/audit?page=` | admin | Admin activity log |
| `GET /api/admin/pubs?q=&status=&kind=&authority=&page=` / `POST` | admin | List venues / add one by hand `{ name, kind, address, town, locality, postcode }` |
| `POST /api/admin/pubs/bulk` | admin | `{ slugs, action: approve\|hide\|show }` |
| `GET /api/admin/users?q=&filter=&page=` | admin | List accounts |
| `GET /api/admin/users/:id` / `POST` / `DELETE` | admin | Detail / `{ action: verify_email\|suspend\|unsuspend\|make_admin\|remove_admin\|rename\|logout_everywhere, username? }` / delete |
| `GET /api/admin/crawls?q=&filter=all\|public\|reported&page=` | admin | List crawls |
| `POST /api/admin/crawls/:slug` | admin | `{ action: unpublish\|delete }` |
| `GET /api/admin/reports?status=open\|resolved` / `POST /api/admin/reports/:id` | admin | List / resolve `{ outcome: dismissed\|unpublished\|deleted }` |
| `GET /api/admin/stats?days=7\|30\|90` | admin | Usage dashboard data |
| `GET /api/admin/google-quotas` | admin | Today's Google Maps requests and per-day limits from Cloud Monitoring |
| `PUT /api/crawls/:slug/stops/order` | edit | Reorder `{ stopIds: [...] }` |
| `PATCH /api/crawls/:slug/stops/:id` | edit | `{ visitedOn: "YYYY-MM-DD" \| null, note }` |
| `DELETE /api/crawls/:slug/stops/:id` | edit | Remove a stop |

### Project layout

```
migrations/            D1 SQL migrations
src/worker/            Worker API (index.ts router, auth.ts accounts, email.ts Resend, crawls.ts D1, google.ts Places/Routes, cache.ts)
src/client/            React app (pages/, components/, auth.tsx, styles.css)
src/shared/types.ts    Types shared by the Worker and the client
wrangler.jsonc         Worker name, D1 binding, rate limiters, assets config
vite.config.ts         React + Cloudflare Vite plugins
```

`npm run typecheck` type-checks both the client and the Worker.
