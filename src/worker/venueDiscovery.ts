// Google decides what's a pub. An admin runs a Google Places "nearby" search over a council
// area, cell by cell. Every pub, bar, taproom or nightclub Google returns is matched to our
// Food Standards Agency record for it, which is marked verified (and typed by Google's
// category). FSA records Google didn't find are hidden; Google finds with no FSA record are
// kept as candidates for an admin to add by hand.
//
// Google's terms: we store Place IDs (allowed indefinitely) and, for candidates only,
// coordinates for at most 30 days. Google's names and addresses are used only to match, never stored.

import type { PlaceDetails } from "../shared/types";
import type { Env } from "./env";
import { getPlace, google } from "./google";
import { HttpError } from "./http";
import { googleExtraKinds, googleKind, kindsColumn, nameSimilarity, SEARCH_TYPES } from "./venueParse";
import { isEdited } from "./venueFields";
import { forgetPlaceLists, metres, normalisePostcode, slugify } from "./venues";

export interface Box {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** Roughly 2 km square cells covering the council area's venues. */
export async function discoveryPlan(env: Env, authorityId: number): Promise<{ startedAt: string; cells: Box[] }> {
  const box = await env.DB.prepare(
    `SELECT MIN(lat) AS south, MAX(lat) AS north, MIN(lng) AS west, MAX(lng) AS east
     FROM venues WHERE fsa_authority_id = ? AND lat IS NOT NULL AND lng IS NOT NULL`,
  )
    .bind(authorityId)
    .first<{ south: number | null; north: number | null; west: number | null; east: number | null }>();
  if (!box || box.south === null || box.north === null || box.west === null || box.east === null) {
    throw new HttpError(400, "Import this area from the Food Standards Agency first");
  }
  const pad = 0.005;
  const south = box.south - pad;
  const north = box.north + pad;
  const west = box.west - pad;
  const east = box.east + pad;
  const latStep = 0.018; // ~2 km
  const lngStep = latStep / Math.max(Math.cos((((south + north) / 2) * Math.PI) / 180), 0.2);
  const cells: Box[] = [];
  for (let lat = south; lat < north; lat += latStep) {
    for (let lng = west; lng < east; lng += lngStep) {
      cells.push({ south: lat, west: lng, north: Math.min(lat + latStep, north), east: Math.min(lng + lngStep, east) });
    }
  }
  if (cells.length > 400) throw new HttpError(400, "This area is too big to search in one go");
  return { startedAt: new Date().toISOString(), cells };
}

interface GPlace {
  id: string;
  displayName?: { text: string };
  location?: { latitude: number; longitude: number };
  primaryType?: string;
  types?: string[];
  formattedAddress?: string;
  businessStatus?: string;
}

const POSTCODE_IN_TEXT = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;

/** Searches one cell. `saturated` means Google's 20-result cap was hit: split the cell and search again. */
export async function discoverCell(
  env: Env,
  authorityId: number,
  cell: Box,
): Promise<{ found: number; matched: number; candidates: number; saturated: boolean }> {
  const center = { lat: (cell.south + cell.north) / 2, lng: (cell.west + cell.east) / 2 };
  const radius = Math.min(Math.max(metres(center, { lat: cell.north, lng: cell.east }), 50), 50_000);
  const base = (env.GOOGLE_PLACES_BASE || "https://places.googleapis.com/v1").replace(/\/+$/, "");
  const data = await google<{ places?: GPlace[] }>(
    env,
    `${base}/places:searchNearby`,
    "places.id,places.displayName,places.location,places.primaryType,places.types,places.formattedAddress,places.businessStatus",
    {
      includedTypes: SEARCH_TYPES,
      maxResultCount: 20,
      locationRestriction: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius } },
    },
  );
  const places = data.places ?? [];
  const now = new Date().toISOString();
  let matched = 0;
  let candidates = 0;

  for (const p of places) {
    const kind = googleKind(p.primaryType, p.types);
    const extra = kind ? kindsColumn(googleExtraKinds(kind, p.types)) : null;
    if (!kind || p.businessStatus === "CLOSED_PERMANENTLY" || !p.location) continue;
    const where = { lat: p.location.latitude, lng: p.location.longitude };
    const googleName = p.displayName?.text ?? "";
    const pc = p.formattedAddress?.match(POSTCODE_IN_TEXT);
    const googlePostcode = pc ? normalisePostcode(`${pc[1]}${pc[2]}`).postcode : null;

    // Our venues near this place (about 350 m), plus any already linked to it.
    const { results } = await env.DB.prepare(
      `SELECT id, name, lat, lng, postcode, google_place_id FROM venues
       WHERE google_place_id = ? OR (lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?)
       LIMIT 60`,
    )
      .bind(p.id, where.lat - 0.003, where.lat + 0.003, where.lng - 0.005, where.lng + 0.005)
      .all<{
        id: number;
        name: string;
        lat: number | null;
        lng: number | null;
        postcode: string | null;
        google_place_id: string | null;
      }>();
    const best = results
      .map((v) => {
        const sim = nameSimilarity(v.name, googleName);
        const dist = v.lat !== null && v.lng !== null ? metres(where, { lat: v.lat, lng: v.lng }) : Infinity;
        const samePostcode = Boolean(googlePostcode && v.postcode === googlePostcode);
        const ok =
          v.google_place_id === p.id ||
          (samePostcode && sim >= 0.34) ||
          (dist <= 200 && sim >= 0.5) ||
          (dist <= 40 && sim >= 0.34);
        return { v, ok, score: (v.google_place_id === p.id ? 10 : 0) + sim * 2 + (samePostcode ? 1 : 0) - dist / 1000 };
      })
      .filter((x) => x.ok)
      .sort((a, b) => b.score - a.score)[0];

    if (best) {
      matched++;
      await env.DB.prepare(
        `UPDATE venues SET google_place_id = ?, google_checked_at = ?, verified = 1, verified_at = ?,
           kind = CASE WHEN ${isEdited("kind")} THEN kind ELSE ? END,
           extra_kinds = CASE WHEN ${isEdited("kind")} THEN extra_kinds ELSE ? END
         WHERE id = ?`,
      )
        .bind(p.id, now, now, kind, extra, best.v.id)
        .run();
      await env.DB.prepare("DELETE FROM google_candidates WHERE place_id = ?").bind(p.id).run();
    } else {
      candidates++;
      await env.DB.prepare(
        `INSERT INTO google_candidates (place_id, authority_id, lat, lng, kind, found_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (place_id) DO UPDATE SET lat = excluded.lat, lng = excluded.lng, kind = excluded.kind,
           found_at = excluded.found_at, fsa_checked_at = NULL`,
      )
        .bind(p.id, authorityId, where.lat, where.lng, kind, now)
        .run();
    }
  }
  return { found: places.length, matched, candidates, saturated: places.length >= 20 };
}

/**
 * After every cell: FSA venues in the area that Google didn't confirm are hidden (unless an admin
 * has corrected them by hand), and stale candidate coordinates are deleted.
 */
export async function finishDiscovery(
  env: Env,
  authorityId: number,
  startedAt: string,
): Promise<{ verified: number; hidden: number; candidates: number }> {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(startedAt)) throw new HttpError(400, "Invalid start time");
  const hidden = await env.DB.prepare(
    `UPDATE venues SET verified = 0
     WHERE fsa_authority_id = ? AND NOT ${isEdited("status")} AND NOT ${isEdited("kind")}
       AND (verified_at IS NULL OR verified_at < ?)`,
  )
    .bind(authorityId, startedAt)
    .run();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM google_candidates WHERE found_at < ?").bind(thirtyDaysAgo),
    env.DB.prepare("UPDATE fsa_imports SET discovered_at = ? WHERE authority_id = ?").bind(
      new Date().toISOString(),
      authorityId,
    ),
  ]);
  const counts = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM venues WHERE fsa_authority_id = ? AND verified = 1) AS verified,
            (SELECT COUNT(*) FROM google_candidates WHERE authority_id = ? AND dismissed = 0) AS candidates`,
  )
    .bind(authorityId, authorityId)
    .first<{ verified: number; candidates: number }>();
  const region = await env.DB.prepare("SELECT region FROM fsa_imports WHERE authority_id = ?")
    .bind(authorityId)
    .first<{ region: string | null }>();
  await forgetPlaceLists(region?.region ?? null);
  return { verified: counts?.verified ?? 0, hidden: hidden.meta.changes ?? 0, candidates: counts?.candidates ?? 0 };
}

/** Admin: Google finds with no FSA record, shown with Google's live details so they can be checked. */
export async function listCandidates(
  env: Env,
  authorityId: number,
): Promise<{ placeId: string; kind: string; place: PlaceDetails | null }[]> {
  const { results } = await env.DB.prepare(
    "SELECT place_id, kind FROM google_candidates WHERE authority_id = ? AND dismissed = 0 ORDER BY found_at LIMIT 40",
  )
    .bind(authorityId)
    .all<{ place_id: string; kind: string }>();
  return Promise.all(
    results.map(async (c) => ({
      placeId: c.place_id,
      kind: c.kind,
      place: await getPlace(env, c.place_id).catch(() => null),
    })),
  );
}

/**
 * Admin: adds a venue by hand. Name, postcode and the rest are typed by the admin (our own data);
 * its map position, town and region come from our other venues at that postcode (or district),
 * never from Google, unless the admin types the town.
 */
export async function createAdminVenue(
  env: Env,
  body: { name?: unknown; postcode?: unknown; kind?: unknown; address?: unknown; town?: unknown; locality?: unknown },
  google: { placeId: string | null; authorityId: number | null } = { placeId: null, authorityId: null },
): Promise<{ slug: string; region: string | null }> {
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
  const name = str(body.name, 100);
  if (!name) throw new HttpError(400, "Enter the venue's name");
  const { postcode, outcode } = normalisePostcode(str(body.postcode, 10));
  if (!outcode) throw new HttpError(400, "Enter the venue's postcode");
  const kind =
    typeof body.kind === "string" && ["pub", "bar", "taproom", "nightclub"].includes(body.kind) ? body.kind : "pub";

  const near = await env.DB.prepare(
    `SELECT AVG(lat) AS lat, AVG(lng) AS lng,
            (SELECT town FROM venues WHERE outcode = ?1 AND town IS NOT NULL GROUP BY town ORDER BY COUNT(*) DESC LIMIT 1) AS town,
            (SELECT region FROM venues WHERE outcode = ?1 AND region IS NOT NULL LIMIT 1) AS region,
            (SELECT local_authority FROM venues WHERE outcode = ?1 AND local_authority IS NOT NULL LIMIT 1) AS authority,
            (SELECT fsa_authority_id FROM venues WHERE outcode = ?1 AND fsa_authority_id IS NOT NULL LIMIT 1) AS authority_id
     FROM venues WHERE postcode = ?2 OR (outcode = ?1 AND NOT EXISTS (SELECT 1 FROM venues WHERE postcode = ?2))`,
  )
    .bind(outcode, postcode)
    .first<{
      lat: number | null;
      lng: number | null;
      town: string | null;
      region: string | null;
      authority: string | null;
      authority_id: number | null;
    }>();
  const town = str(body.town, 60) || near?.town || null;

  let slug = slugify(`${name} ${town ?? ""}`) || `venue-${Date.now()}`;
  if (await env.DB.prepare("SELECT 1 FROM venues WHERE slug = ?").bind(slug).first())
    slug = `${slug}-${Date.now() % 100000}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO venues (slug, name, kind, address, town, town_slug, locality, region, postcode, outcode, local_authority,
                         lat, lng, fsa_authority_id, google_place_id, google_checked_at, verified, verified_at,
                         admin_locked, edited_fields, source, published_at, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ',name,kind,address,town,locality,postcode,status,', 'admin', ?, ?)`,
  )
    .bind(
      slug,
      name,
      kind,
      str(body.address, 200),
      town,
      town ? slugify(town) : null,
      str(body.locality, 60) || null,
      near?.region ?? null,
      postcode,
      outcode,
      near?.authority ?? null,
      near?.lat ?? null,
      near?.lng ?? null,
      google.authorityId ?? near?.authority_id ?? null,
      google.placeId,
      google.placeId ? now : null,
      now,
      // Added by an admin: published (and checked) straight away.
      now,
      now,
    )
    .run();
  await forgetPlaceLists(near?.region ?? null);
  return { slug, region: near?.region ?? null };
}

/** Admin: adds a Google find as a venue (the admin types its name and postcode). */
export async function addCandidate(
  env: Env,
  placeId: string,
  body: { name?: unknown; postcode?: unknown },
): Promise<{ slug: string }> {
  const c = await env.DB.prepare("SELECT * FROM google_candidates WHERE place_id = ?")
    .bind(placeId)
    .first<{ place_id: string; authority_id: number; kind: string }>();
  if (!c) throw new HttpError(404, "That Google find has gone. Run the search again.");
  const { slug } = await createAdminVenue(env, { ...body, kind: c.kind }, { placeId, authorityId: c.authority_id });
  await env.DB.prepare("DELETE FROM google_candidates WHERE place_id = ?").bind(placeId).run();
  return { slug };
}

/** Admin: not a pub after all (or a duplicate); stop suggesting it. */
export async function dismissCandidate(env: Env, placeId: string): Promise<void> {
  await env.DB.prepare("UPDATE google_candidates SET dismissed = 1 WHERE place_id = ?").bind(placeId).run();
}
