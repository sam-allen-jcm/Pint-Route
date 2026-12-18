// The venue directory: UK pubs, bars, taprooms and clubs.
//
// Data comes from the Food Standards Agency's food hygiene rating scheme (Open
// Government Licence v3.0), imported per council area by an admin. Each venue is
// linked to Google by Place ID the first time someone opens it, so its opening
// hours and photos can be shown live. Google's own content is never stored.

import type {
  FsaAuthority,
  LatLng,
  VenueDetails,
  VenueKind,
  VenueSearchResult,
  Operator,
  RegionSummary,
  VenueAdminInfo,
  TownSummary,
  TownsResult,
  VenueMapResult,
  VenueSummary,
} from "../shared/types";
import { cached, forget } from "./cache";
import type { Env } from "./env";
import { google } from "./google";
import { HttpError } from "./http";
import { venuePhotos } from "./photos";
import { addEdited, editedColumn, isEdited, parseEdited, type EditableField } from "./venueFields";
import { REJECT_REASONS } from "../shared/types";

const addEditedField = (f: EditableField) => addEdited([f]);
import { HELD } from "./venueReview";
import { kindsColumn, nameSimilarity, parseVenue } from "./venueParse";

const FSA_DEFAULT_BASE = "https://api.ratings.food.gov.uk";
/** FSA business type "Pub/bar/nightclub". */
const FSA_PUB_TYPE = 7843;
const FSA_PAGE_SIZE = 5000;
const PAGE_SIZE = 30;
const AREA_PAGE_SIZE = 60;
/** How long before we try matching a venue to Google again after finding nothing. */
const GOOGLE_RECHECK_DAYS = 30;

interface VenueRow {
  id: number;
  slug: string;
  name: string;
  kind: VenueKind;
  address: string;
  town: string | null;
  town_slug: string | null;
  locality: string | null;
  region: string | null;
  admin_locked: number;
  verified: number | null;
  postcode: string | null;
  outcode: string | null;
  local_authority: string | null;
  lat: number | null;
  lng: number | null;
  fsa_id: number | null;
  hygiene_rating: string | null;
  hygiene_rating_date: string | null;
  seen_at?: string | null;
  google_place_id: string | null;
  google_checked_at: string | null;
  status: string;
  extra_kinds: string | null;
}

// ---------- tidying the FSA's data ----------

export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
}

export function normalisePostcode(pc: string | null | undefined): { postcode: string | null; outcode: string | null } {
  const compact = (pc ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (compact.length < 5 || compact.length > 7) return { postcode: pc?.trim() || null, outcode: null };
  const outcode = compact.slice(0, -3);
  return { postcode: `${outcode} ${compact.slice(-3)}`, outcode };
}

const OUTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?$/;
const POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/;

// ---------- importing from the FSA ----------

export interface FsaEstablishment {
  FHRSID: number;
  BusinessName: string;
  AddressLine1?: string;
  AddressLine2?: string;
  AddressLine3?: string;
  AddressLine4?: string;
  PostCode?: string;
  RatingValue?: string;
  RatingDate?: string;
  LocalAuthorityName?: string;
  geocode?: { longitude?: string | number | null; latitude?: string | number | null };
}

export async function fsa<T>(env: Env, path: string): Promise<T> {
  const base = (env.FSA_API_BASE || FSA_DEFAULT_BASE).replace(/\/+$/, "");
  const res = await fetch(`${base}${path}`, { headers: { "x-api-version": "2", Accept: "application/json" } });
  if (!res.ok)
    throw new HttpError(502, `The Food Standards Agency's data service answered ${res.status}. Try again later.`);
  return (await res.json()) as T;
}

interface FsaAuthorityRecord {
  LocalAuthorityId: number;
  Name: string;
  RegionName?: string;
}

/** Every council in the FSA's data, with its region (e.g. "South East", "Wales"). Cached for a day. */
export async function fsaAuthorityRecords(env: Env): Promise<FsaAuthorityRecord[]> {
  try {
    return await cached(
      "fsa:authorities:v2",
      86_400,
      async () => (await fsa<{ authorities?: FsaAuthorityRecord[] }>(env, "/Authorities")).authorities ?? [],
    );
  } catch (err) {
    // Not cached, so the next import tries the full list (with regions) again.
    console.error("FSA full authority list failed, using the basic one", err);
    return (await fsa<{ authorities?: FsaAuthorityRecord[] }>(env, "/Authorities/basic")).authorities ?? [];
  }
}

/** "Bristol, City of" → "Bristol"; used when an address names no town at all. */
export function councilAsTown(authority: string | null): string | null {
  if (!authority) return null;
  const cleaned = authority
    .replace(/,?\s*(City|County|Borough|District|Metropolitan Borough|Royal Borough) of$/i, "")
    .replace(/\b(City of|Borough of|District Council|Council|Metropolitan|Royal Borough of)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || authority;
}

/** Admin: council areas in the FSA data, with what we've imported. */
export async function listAuthorities(env: Env): Promise<FsaAuthority[]> {
  const records = await fsaAuthorityRecords(env);
  const { results } = await env.DB.prepare(
    `SELECT authority_id, venue_count, imported_at, discovered_at, overture_at,
            (SELECT COUNT(*) FROM google_candidates g WHERE g.authority_id = fsa_imports.authority_id AND g.dismissed = 0) AS candidates
     FROM fsa_imports`,
  ).all<{
    authority_id: number;
    venue_count: number;
    imported_at: string;
    discovered_at: string | null;
    overture_at: string | null;
    candidates: number;
  }>();
  const done = new Map(results.map((r) => [r.authority_id, r]));
  return records
    .map((a) => ({
      id: a.LocalAuthorityId,
      name: a.Name,
      region: a.RegionName?.trim() || null,
      importedAt: done.get(a.LocalAuthorityId)?.imported_at ?? null,
      venueCount: done.get(a.LocalAuthorityId)?.venue_count ?? 0,
      discoveredAt: done.get(a.LocalAuthorityId)?.discovered_at ?? null,
      candidates: done.get(a.LocalAuthorityId)?.candidates ?? 0,
      overtureAt: done.get(a.LocalAuthorityId)?.overture_at ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function num(v: string | number | null | undefined): number | null {
  const n = typeof v === "number" ? v : Number.parseFloat(v ?? "");
  return Number.isFinite(n) && n !== 0 ? n : null;
}

/** Cleans one FSA record into our venue fields (name rescued from company names, town, village…). */
export function fsaRecordToVenue(e: FsaEstablishment, authorityName: string | null, councilNames: Set<string>) {
  const authority = e.LocalAuthorityName?.trim() || authorityName || null;
  const { postcode, outcode } = normalisePostcode(e.PostCode);
  const lines = [e.AddressLine1, e.AddressLine2, e.AddressLine3, e.AddressLine4]
    .map((l) => (l ?? "").trim())
    .filter((l) => l && l.toUpperCase().replace(/\s/g, "") !== (postcode ?? "").replace(/\s/g, ""));
  const parsed = parseVenue({ businessName: e.BusinessName, lines, authority, authorities: councilNames });
  return {
    fsaId: e.FHRSID,
    name: parsed.name,
    kind: parsed.kind,
    address: parsed.address,
    town: parsed.town,
    locality: parsed.locality,
    postcode,
    outcode,
    authority,
    lat: num(e.geocode?.latitude),
    lng: num(e.geocode?.longitude),
    rating: e.RatingValue?.trim() || null,
    ratingDate: e.RatingDate ? e.RatingDate.slice(0, 10) : null,
  };
}

/** Admin: imports (or refreshes) every pub/bar/club in one council area. */
export async function importAuthority(
  env: Env,
  authorityId: number,
): Promise<{ name: string; fetched: number; added: number; updated: number; closed: number; total: number }> {
  if (!Number.isInteger(authorityId) || authorityId <= 0) throw new HttpError(400, "Invalid council area");
  const started = new Date().toISOString();

  const establishments: FsaEstablishment[] = [];
  let authorityName = "";
  for (let page = 1; page <= 10; page++) {
    const data = await fsa<{ establishments?: FsaEstablishment[]; meta?: { totalPages?: number } }>(
      env,
      `/Establishments?localAuthorityId=${authorityId}&businessTypeId=${FSA_PUB_TYPE}&pageSize=${FSA_PAGE_SIZE}&pageNumber=${page}`,
    );
    establishments.push(...(data.establishments ?? []));
    authorityName ||= data.establishments?.[0]?.LocalAuthorityName ?? "";
    if (!data.meta?.totalPages || page >= data.meta.totalPages) break;
  }
  const councils = await fsaAuthorityRecords(env).catch(() => [] as FsaAuthorityRecord[]);
  const council = councils.find((a) => a.LocalAuthorityId === authorityId);
  authorityName ||= council?.Name ?? `Area ${authorityId}`;
  const region = council?.RegionName?.trim() || null;
  const councilNames = new Set(councils.map((a) => a.Name.toLowerCase()));

  // Existing venues keep their link, Google match and any admin corrections.
  const { results: existing } = await env.DB.prepare(
    `SELECT fsa_id, slug, name, town, edited_fields, ${HELD} AS held FROM venues WHERE fsa_authority_id = ?`,
  )
    .bind(authorityId)
    .all<{
      fsa_id: number;
      slug: string;
      name: string;
      town: string | null;
      edited_fields: string | null;
      held: number;
    }>();
  const known = new Map(existing.map((r) => [r.fsa_id, r]));

  const rows = establishments
    .filter((e) => e.FHRSID && e.BusinessName?.trim())
    .map((e) => ({ ...fsaRecordToVenue(e, authorityName, councilNames), slug: known.get(e.FHRSID)?.slug ?? "" }));

  // No town in the address: use the commonest town in the same postcode district, else the council.
  const townsByOutcode = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.town || !r.outcode) continue;
    const counts = townsByOutcode.get(r.outcode) ?? new Map<string, number>();
    counts.set(r.town, (counts.get(r.town) ?? 0) + 1);
    townsByOutcode.set(r.outcode, counts);
  }
  for (const r of rows) {
    if (r.town) continue;
    const counts = r.outcode ? townsByOutcode.get(r.outcode) : undefined;
    r.town = counts ? [...counts.entries()].sort((x, y) => y[1] - x[1])[0][0] : councilAsTown(r.authority);
  }

  // Links: new venues get "the-bell-newbury" (or "-123456" if taken). Existing venues whose link was
  // made automatically from an old, wrong town ("…-west-berkshire") get a new one; links an admin
  // has locked stay as they are.
  const relink = rows.filter((r) => {
    const old = known.get(r.fsaId);
    const edited = parseEdited(old?.edited_fields ?? null);
    // Not for names/towns an admin edited, or pubs they've checked (their changes wait for review).
    if (!old || old.held || edited.includes("name") || edited.includes("town")) return false;
    const auto = slugify(`${old.name} ${old.town ?? ""}`);
    return old.slug === auto && slugify(`${r.name} ${r.town ?? ""}`) !== auto;
  });
  const fresh = rows.filter((r) => !r.slug);
  const needs = [...fresh, ...relink];
  const wanted = needs.map((r) => slugify(`${r.name} ${r.town ?? r.authority ?? ""}`) || `venue-${r.fsaId}`);
  const taken = new Set<string>();
  for (let i = 0; i < wanted.length; i += 90) {
    const chunk = [...new Set(wanted.slice(i, i + 90))];
    if (!chunk.length) continue;
    const { results } = await env.DB.prepare(
      `SELECT slug FROM venues WHERE slug IN (${chunk.map(() => "?").join(",")})`,
    )
      .bind(...chunk)
      .all<{ slug: string }>();
    results.forEach((r) => taken.add(r.slug));
  }
  const slugUpdates: D1PreparedStatement[] = [];
  needs.forEach((r, i) => {
    const slug = taken.has(wanted[i]) ? `${wanted[i]}-${r.fsaId}` : wanted[i];
    taken.add(slug);
    if (r.slug) {
      slugUpdates.push(env.DB.prepare("UPDATE venues SET slug = ? WHERE fsa_id = ?").bind(slug, r.fsaId));
      slugUpdates.push(...redirectStatements(env, r.slug, slug));
    }
    r.slug = slug;
  });
  for (let i = 0; i < slugUpdates.length; i += 50) await env.DB.batch(slugUpdates.slice(i, i + 50));

  const keep = (field: EditableField) => `(${isEdited(field)} OR ${HELD})`;
  const upsert = env.DB.prepare(
    `INSERT INTO venues (slug, name, kind, address, town, town_slug, locality, region, postcode, outcode, local_authority,
                         lat, lng, fsa_id, fsa_authority_id, hygiene_rating, hygiene_rating_date, source, seen_at,
                         fsa_name, fsa_address, fsa_town, fsa_locality, fsa_postcode, fsa_lat, fsa_lng)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'fsa', ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (fsa_id) DO UPDATE SET
       -- Fields an admin has edited stay as they are. On pubs an admin has checked or published, the
       -- FSA's changes wait in "To review" (its values are kept in fsa_*); everything else follows the FSA.
       name = CASE WHEN ${keep("name")} THEN venues.name ELSE excluded.name END,
       kind = CASE WHEN ${isEdited("kind")} OR venues.verified = 1 THEN venues.kind ELSE excluded.kind END,
       address = CASE WHEN ${keep("address")} THEN venues.address ELSE excluded.address END,
       town = CASE WHEN ${keep("town")} THEN venues.town ELSE excluded.town END,
       town_slug = CASE WHEN ${keep("town")} THEN venues.town_slug ELSE excluded.town_slug END,
       locality = CASE WHEN ${keep("locality")} THEN venues.locality ELSE excluded.locality END,
       region = excluded.region,
       postcode = CASE WHEN ${keep("postcode")} THEN venues.postcode ELSE excluded.postcode END,
       outcode = CASE WHEN ${keep("postcode")} THEN venues.outcode ELSE excluded.outcode END,
       fsa_changed_at = CASE WHEN venues.fsa_name IS NOT NULL AND (venues.fsa_name IS NOT excluded.fsa_name
           OR venues.fsa_address IS NOT excluded.fsa_address OR venues.fsa_town IS NOT excluded.fsa_town
           OR venues.fsa_postcode IS NOT excluded.fsa_postcode) THEN excluded.seen_at ELSE venues.fsa_changed_at END,
       fsa_name = excluded.fsa_name, fsa_address = excluded.fsa_address, fsa_town = excluded.fsa_town,
       fsa_locality = excluded.fsa_locality, fsa_postcode = excluded.fsa_postcode,
       local_authority = excluded.local_authority,
       -- A marker an admin placed stays put; otherwise the FSA's position (if it has one).
       lat = CASE WHEN ${isEdited("location")} THEN venues.lat ELSE excluded.lat END,
       lng = CASE WHEN ${isEdited("location")} THEN venues.lng ELSE excluded.lng END,
       fsa_lat = excluded.fsa_lat, fsa_lng = excluded.fsa_lng, fsa_authority_id = excluded.fsa_authority_id,
       hygiene_rating = excluded.hygiene_rating, hygiene_rating_date = excluded.hygiene_rating_date,
       seen_at = excluded.seen_at,
       -- Back on the register: reopen it, unless an admin closed it (e.g. from a visitor's report).
       status = CASE WHEN venues.status = 'closed' AND NOT ${isEdited("status")} THEN 'active' ELSE venues.status END,
       fsa_gone_at = NULL,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  );
  const statements = rows.map((r) =>
    upsert.bind(
      r.slug,
      r.name,
      r.kind,
      r.address,
      r.town,
      r.town ? slugify(r.town) || null : null,
      r.locality,
      region,
      r.postcode,
      r.outcode,
      r.authority,
      r.lat,
      r.lng,
      r.fsaId,
      authorityId,
      r.rating,
      r.ratingDate,
      started,
      r.name,
      r.address,
      r.town,
      r.locality,
      r.postcode,
      r.lat,
      r.lng,
    ),
  );
  for (let i = 0; i < statements.length; i += 50) await env.DB.batch(statements.slice(i, i + 50));

  // A field marked as edited that matches the FSA exactly isn't really an edit (e.g. pubs locked as a
  // whole by older edits): unmark it, so it follows the FSA again. Except the name: a name an admin
  // set always stays theirs, even if the FSA's agrees today (it might change to a company name later).
  const unmark = (field: EditableField, column: string) =>
    env.DB.prepare(
      `UPDATE venues SET edited_fields = replace(edited_fields, ',${field},', ',')
       WHERE fsa_authority_id = ? AND ${isEdited(field)} AND fsa_name IS NOT NULL AND ${column} IS fsa_${column}`,
    ).bind(authorityId);
  await env.DB.batch([
    unmark("address", "address"),
    unmark("town", "town"),
    unmark("locality", "locality"),
    unmark("postcode", "postcode"),
    env.DB.prepare(
      "UPDATE venues SET edited_fields = NULL, admin_locked = 0 WHERE fsa_authority_id = ? AND edited_fields = ','",
    ).bind(authorityId),
  ]);

  // Gone from the FSA's register: most likely closed. Pubs an admin has checked or published wait in
  // "To review" instead (fsa_gone_at; 'kept' once an admin chose "Keep open", so they aren't asked again).
  const gone = "fsa_authority_id = ? AND source = 'fsa' AND status = 'active' AND (seen_at IS NULL OR seen_at < ?)";
  const [, closed] = await env.DB.batch([
    env.DB.prepare(`UPDATE venues SET fsa_gone_at = COALESCE(fsa_gone_at, ?) WHERE ${gone} AND ${HELD}`).bind(
      started,
      authorityId,
      started,
    ),
    env.DB.prepare(`UPDATE venues SET status = 'closed', fsa_changed_at = ? WHERE ${gone} AND NOT ${HELD}`).bind(
      started,
      authorityId,
      started,
    ),
  ]);
  const total = rows.length;
  await env.DB.prepare(
    `INSERT INTO fsa_imports (authority_id, name, venue_count, imported_at, region) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (authority_id) DO UPDATE SET name = excluded.name, venue_count = excluded.venue_count,
       imported_at = excluded.imported_at, region = excluded.region`,
  )
    .bind(authorityId, authorityName, total, started, region)
    .run();

  // New towns should show in "Browse by town" straight away.
  await forgetPlaceLists(region);

  return {
    name: authorityName,
    fetched: establishments.length,
    added: fresh.length,
    updated: total - fresh.length,
    closed: closed.meta.changes ?? 0,
    total,
  };
}

// ---------- searching ----------

const LIST_COLS = "slug, name, kind, extra_kinds, town, town_slug, locality, postcode, lat, lng";

/** ",bar,nightclub," → ["bar", "nightclub"] */
function parseKinds(col: string | null): VenueKind[] {
  return (col ?? "").split(",").filter((k): k is VenueKind => DRINKING_KINDS.includes(k));
}
const DRINKING_KINDS: string[] = ["pub", "bar", "taproom", "nightclub"];

/**
 * Statements that point an old venue address at its new one: the old address (and any older ones that
 * led to it) redirect, and the new one stops redirecting if it once did.
 */
function redirectStatements(env: Env, oldSlug: string, newSlug: string): D1PreparedStatement[] {
  if (oldSlug === newSlug) return [];
  return [
    env.DB.prepare("DELETE FROM venue_slug_redirects WHERE old_slug = ?").bind(newSlug),
    env.DB.prepare("UPDATE venue_slug_redirects SET slug = ? WHERE slug = ?").bind(newSlug, oldSlug),
    env.DB.prepare(
      "INSERT INTO venue_slug_redirects (old_slug, slug) VALUES (?, ?) ON CONFLICT (old_slug) DO UPDATE SET slug = excluded.slug",
    ).bind(oldSlug, newSlug),
  ];
}

function toSummary(
  r: Pick<VenueRow, "slug" | "name" | "kind" | "town" | "town_slug" | "locality" | "postcode" | "lat" | "lng"> & {
    extra_kinds?: string | null;
  },
  from?: LatLng,
): VenueSummary {
  const location = r.lat !== null && r.lng !== null ? { lat: r.lat, lng: r.lng } : null;
  return {
    slug: r.slug,
    name: r.name,
    kind: r.kind,
    extraKinds: parseKinds(r.extra_kinds ?? null).filter((k) => k !== r.kind),
    town: r.town,
    townSlug: r.town_slug,
    locality: r.locality,
    postcode: r.postcode,
    location,
    distanceMeters: from && location ? Math.round(metres(from, location)) : null,
  };
}

export function metres(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** SQL for the kind filter. Members' clubs are left out unless asked for. */
function kindFilter(kind: string | null): { sql: string; binds: string[] } {
  // Admins' "Not listed" view: everything the public can't see (not confirmed yet, or not a pub).
  if (kind === "other") return { sql: "(kind IN ('club', 'other') OR published_at IS NULL)", binds: [] };
  const kinds = ["pub", "bar", "taproom", "nightclub"];
  // The public only sees venues confirmed by Google (or approved by an admin), so a town only
  // appears once an admin has fully imported it.
  // A venue shows under its main type and any extra ones (a pub that's also a bar is under both).
  if (kind && kinds.includes(kind)) {
    return {
      sql: "(kind = ? OR (extra_kinds LIKE ? AND kind NOT IN ('club', 'other'))) AND published_at IS NOT NULL",
      binds: [kind, `%,${kind},%`],
    };
  }
  return { sql: "kind NOT IN ('club', 'other') AND published_at IS NOT NULL", binds: [] };
}

/** GET /api/venues?q=&near=lat,lng&kind=&page= */
export async function searchVenues(env: Env, params: URLSearchParams): Promise<VenueSearchResult> {
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  const kind = kindFilter(params.get("kind"));
  const page = Math.min(Math.max(Number(params.get("page")) || 0, 0), 20);
  const nearMatch = (params.get("near") ?? "").match(/^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/);

  const near = nearMatch ? { lat: Number(nearMatch[1]), lng: Number(nearMatch[2]) } : null;
  if (near && !q) {
    // A box of about 3 km around the point, then sorted by real distance.
    const dLat = 0.027;
    const dLng = dLat / Math.max(Math.cos((near.lat * Math.PI) / 180), 0.2);
    const { results } = await env.DB.prepare(
      `SELECT ${LIST_COLS} FROM venues
       WHERE status = 'active' AND ${kind.sql} AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?
       LIMIT 400`,
    )
      .bind(...kind.binds, near.lat - dLat, near.lat + dLat, near.lng - dLng, near.lng + dLng)
      .all<VenueRow>();
    const sorted = results
      .map((r) => toSummary(r, near))
      .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
    const slice = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    return { venues: slice, nextPage: sorted.length > (page + 1) * PAGE_SIZE ? page + 1 : null };
  }

  if (!q) throw new HttpError(400, "Type a pub name, town or postcode");
  const upper = q.toUpperCase();

  // A postcode or the first half of one: everything in that postcode district.
  if (OUTCODE_RE.test(upper) || POSTCODE_RE.test(upper)) {
    const outcode = OUTCODE_RE.test(upper) ? upper : normalisePostcode(upper).outcode;
    const exact = OUTCODE_RE.test(upper) ? "" : (normalisePostcode(upper).postcode ?? "");
    // A full postcode lists venues at that exact postcode first, then the rest of the district.
    const { results } = await env.DB.prepare(
      `SELECT ${LIST_COLS} FROM venues WHERE outcode = ? AND status = 'active' AND ${kind.sql}
       ORDER BY postcode = ? DESC, name LIMIT ? OFFSET ?`,
    )
      .bind(outcode, ...kind.binds, exact, PAGE_SIZE + 1, page * PAGE_SIZE)
      .all<VenueRow>();
    return {
      venues: results.slice(0, PAGE_SIZE).map((r) => toSummary(r)),
      nextPage: results.length > PAGE_SIZE ? page + 1 : null,
    };
  }

  // Words: full-text search over name, town, postcode and council. Each word is a prefix,
  // so "nags rea" finds The Nags Head in Reading.
  const words = q
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
  if (!words.length) throw new HttpError(400, "Type a pub name, town or postcode");
  // "kings" should also find "King's" (stored as "king" + "s"), so try it without the s too.
  const match = words
    .map((w) => (w.length > 3 && w.endsWith("s") ? `("${w}"* OR "${w.slice(0, -1)}")` : `"${w}"*`))
    .join(" AND "); // FTS5 needs an explicit AND next to brackets
  const ftsCols = "v.slug, v.name, v.kind, v.extra_kinds, v.town, v.town_slug, v.locality, v.postcode, v.lat, v.lng";
  // With a point too (the crawl planner: "near the last pub"), matches within about 8 km come
  // first, nearest first. If there are none, the whole country is searched as usual.
  if (near && page === 0) {
    const dLat = 0.072;
    const dLng = dLat / Math.max(Math.cos((near.lat * Math.PI) / 180), 0.2);
    const { results: close } = await env.DB.prepare(
      `SELECT ${ftsCols} FROM venues_fts f JOIN venues v ON v.id = f.rowid
       WHERE venues_fts MATCH ? AND v.status = 'active' AND ${kind.sql}
         AND v.lat BETWEEN ? AND ? AND v.lng BETWEEN ? AND ?
       LIMIT 200`,
    )
      .bind(match, ...kind.binds, near.lat - dLat, near.lat + dLat, near.lng - dLng, near.lng + dLng)
      .all<VenueRow>();
    if (close.length) {
      const sorted = close
        .map((r) => toSummary(r, near))
        .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
      return { venues: sorted.slice(0, PAGE_SIZE), nextPage: null };
    }
  }
  const { results } = await env.DB.prepare(
    `SELECT ${ftsCols}
     FROM venues_fts f JOIN venues v ON v.id = f.rowid
     WHERE venues_fts MATCH ? AND v.status = 'active' AND ${kind.sql}
     ORDER BY bm25(venues_fts, 10.0, 3.0, 2.0, 1.0), v.name
     LIMIT ? OFFSET ?`,
  )
    .bind(match, ...kind.binds, PAGE_SIZE + 1, page * PAGE_SIZE)
    .all<VenueRow>();
  // Old names too: "The Catherine Wheel" finds the pub under its new name.
  const former =
    page === 0 && q.length >= 3
      ? (
          await env.DB.prepare(
            `SELECT ${LIST_COLS.split(", ")
              .map((c) => `v.${c}`)
              .join(", ")}, n.name AS former_name
             FROM venue_names n JOIN venues v ON v.id = n.venue_id
             WHERE n.name LIKE ? ESCAPE '\\' AND v.status = 'active' AND ${kind.sql.replace(/\b(kind|extra_kinds|verified)\b/g, "v.$1")}
             LIMIT 10`,
          )
            .bind(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`, ...kind.binds)
            .all<VenueRow & { former_name: string }>()
        ).results
      : [];
  const found = new Set(results.map((r) => r.slug));
  const extra = former
    .filter((r) => !found.has(r.slug) && (found.add(r.slug), true))
    .map((r) => ({ ...toSummary(r), formerName: r.former_name }));
  return {
    venues: [...extra, ...results.slice(0, PAGE_SIZE).map((r) => toSummary(r))],
    nextPage: results.length > PAGE_SIZE ? page + 1 : null,
  };
}

/** GET /api/venues/area/:area: everything in a town, council area or postcode district. */
export async function areaVenues(env: Env, area: string, params: URLSearchParams): Promise<VenueSearchResult> {
  const decoded = decodeURIComponent(area).trim().slice(0, 60);
  const raw = decoded.replace(/-/g, " ");
  if (!raw) throw new HttpError(404, "Area not found");
  const kind = kindFilter(params.get("kind"));
  const page = Math.min(Math.max(Number(params.get("page")) || 0, 0), 50);
  // ?all=1: the whole area in one go (for the town list, sorted by distance on the phone).
  const size = params.get("all") === "1" ? 500 : AREA_PAGE_SIZE;
  const upper = raw.toUpperCase();
  const where = OUTCODE_RE.test(upper.replace(/\s/g, ""))
    ? { sql: "outcode = ?", bind: upper.replace(/\s/g, ""), name: upper.replace(/\s/g, "") }
    : { sql: "(town_slug = ? OR local_authority = ? COLLATE NOCASE)", bind: slugify(decoded), name: null };
  const binds = where.sql.includes("local_authority") ? [where.bind, raw] : [where.bind];

  const [count, list] = await env.DB.batch([
    env.DB.prepare(
      `SELECT COUNT(*) AS n,
              MAX(CASE WHEN town_slug = ? THEN town END) AS town,
              MAX(CASE WHEN local_authority = ? COLLATE NOCASE THEN local_authority END) AS authority,
              MIN(local_authority) AS council,
              MIN(lat) AS south, MAX(lat) AS north, MIN(lng) AS west, MAX(lng) AS east
       FROM venues WHERE ${where.sql} AND status = 'active' AND ${kind.sql}`,
    ).bind(slugify(decoded), raw, ...binds, ...kind.binds),
    env.DB.prepare(
      `SELECT ${LIST_COLS},
              (SELECT COUNT(DISTINCT s.crawl_id) FROM stops s
               WHERE s.venue_id = venues.id OR (s.place_id = venues.google_place_id AND s.venue_id IS NULL)) AS crawl_count,
              (SELECT o.name FROM operators o WHERE o.id = venues.operator_id) AS operator_name,
              (SELECT o.kind FROM operators o WHERE o.id = venues.operator_id) AS operator_kind
       FROM venues WHERE ${where.sql} AND status = 'active' AND ${kind.sql}
       ORDER BY name LIMIT ? OFFSET ?`,
    ).bind(...binds, ...kind.binds, size + 1, page * size),
  ]);
  const total = (count.results[0] as { n: number } | undefined)?.n ?? 0;
  const rows = list.results as (VenueRow & {
    crawl_count: number;
    operator_name: string | null;
    operator_kind: Operator["kind"] | null;
  })[];
  // Show the area's name as the data spells it ("Reading", not "reading").
  const areaName =
    where.name ??
    (count.results[0] as { town?: string | null } | undefined)?.town ??
    (count.results[0] as { authority?: string | null } | undefined)?.authority ??
    (total ? raw.replace(/\b\w/g, (c) => c.toUpperCase()) : null);
  const box = count.results[0] as {
    south: number | null;
    north: number | null;
    west: number | null;
    east: number | null;
  };
  return {
    venues: rows.slice(0, size).map((r) => ({
      ...toSummary(r),
      crawlCount: r.crawl_count,
      ...(r.operator_name && r.operator_kind ? { operator: { name: r.operator_name, kind: r.operator_kind } } : {}),
    })),
    nextPage: rows.length > size ? page + 1 : null,
    areaName,
    total,
    council: (count.results[0] as { council?: string | null } | undefined)?.council ?? null,
    bounds:
      box && box.south !== null && box.north !== null && box.west !== null && box.east !== null
        ? { low: { lat: box.south, lng: box.west }, high: { lat: box.north, lng: box.east } }
        : null,
  };
}

const MAP_LIMIT = 500;
/** A map showing more than about this many degrees across is too zoomed out to list every pub. */
const MAP_MAX_SPAN = 0.6;

/** GET /api/venues/in?b=south,west,north,east&kind=: venues on the visible part of a map. */
export async function venuesInBounds(env: Env, params: URLSearchParams): Promise<VenueMapResult> {
  const b = (params.get("b") ?? "").split(",").map(Number);
  if (b.length !== 4 || b.some((n) => !Number.isFinite(n))) throw new HttpError(400, "Invalid map area");
  const [south, west, north, east] = b;
  if (south > north || west > east || Math.abs(south) > 90 || Math.abs(west) > 180)
    throw new HttpError(400, "Invalid map area");
  if (north - south > MAP_MAX_SPAN || east - west > MAP_MAX_SPAN * 2) {
    throw new HttpError(400, "Zoom in to see pubs", "zoom_in");
  }
  const kind = kindFilter(params.get("kind"));
  const { results } = await env.DB.prepare(
    `SELECT ${LIST_COLS} FROM venues
     WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? AND status = 'active' AND ${kind.sql}
     LIMIT ?`,
  )
    .bind(south, north, west, east, ...kind.binds, MAP_LIMIT + 1)
    .all<VenueRow>();
  return { venues: results.slice(0, MAP_LIMIT).map((r) => toSummary(r)), truncated: results.length > MAP_LIMIT };
}

/** GET /api/venues/towns: every town with venues, for "Browse by town" (cached for 10 minutes). */
/** What the public sees: confirmed drinking places only. */
/** Public: an admin has published it, and it's open and a drinking place. */
const DRINKING = "status = 'active' AND kind NOT IN ('club', 'other') AND published_at IS NOT NULL";

/** GET /api/venues/regions: regions (South East, Wales…) with how many venues and towns each has. */
export function listRegions(env: Env): Promise<RegionSummary[]> {
  return cached("venues:regions", 600, async () => {
    const { results } = await env.DB.prepare(
      `SELECT region AS name, COUNT(*) AS count, COUNT(DISTINCT town_slug) AS towns FROM venues
       WHERE ${DRINKING} AND region IS NOT NULL AND region != ''
       GROUP BY region ORDER BY region`,
    ).all<{ name: string; count: number; towns: number }>();
    return results.map((r) => ({ ...r, slug: slugify(r.name) }));
  });
}

/**
 * GET /api/venues/towns[?region=south-east]: towns with venues, A–Z, with their council (for grouping).
 * Cached for 10 minutes and cleared after each import.
 */
export async function listTowns(env: Env, regionSlug: string | null = null): Promise<TownsResult> {
  let region: RegionSummary | null = null;
  if (regionSlug) {
    region = (await listRegions(env)).find((r) => r.slug === regionSlug) ?? null;
    if (!region) throw new HttpError(404, "We couldn't find that region");
  }
  const towns = await cached(`venues:towns:${region?.slug ?? "all"}`, 600, async () => {
    const { results } = await env.DB.prepare(
      `SELECT MIN(town) AS name, town_slug AS slug, COUNT(*) AS count, MIN(local_authority) AS council FROM venues
       WHERE ${DRINKING} AND town_slug IS NOT NULL AND town_slug != '' ${region ? "AND region = ?" : ""}
       GROUP BY town_slug ORDER BY town_slug`,
    )
      .bind(...(region ? [region.name] : []))
      .all<TownSummary>();
    return results;
  });
  return { region, towns };
}

/** Clears the region and town lists after an import (they're cached per data centre). */
export async function forgetPlaceLists(region: string | null) {
  await Promise.all([
    forget("venues:regions"),
    forget("venues:towns:all"),
    ...(region ? [forget(`venues:towns:${slugify(region)}`)] : []),
  ]);
}

/** Admin: correct a venue by hand. Locks it, so re-imports keep the correction. */
export async function adminUpdateVenue(
  env: Env,
  slug: string,
  body: {
    name?: unknown;
    kind?: unknown;
    hidden?: unknown;
    address?: unknown;
    town?: unknown;
    locality?: unknown;
    postcode?: unknown;
    extraKinds?: unknown;
    operatorId?: unknown;
    newOperator?: unknown;
    previousNames?: unknown;
    keepOldName?: unknown;
    /** Fields to put back to the FSA's version (and stop treating as edited). */
    resetFields?: unknown;
    /** The map marker, placed by an admin: { lat, lng }. */
    location?: unknown;
    /** true: mark it closed (off the site; crawls show it as closed). Reopen with hidden: false. */
    closed?: unknown;
  },
): Promise<string> {
  const current = await env.DB.prepare(
    `SELECT id, slug, name, town, edited_fields, fsa_name, fsa_address, fsa_town, fsa_locality, fsa_postcode,
            fsa_lat, fsa_lng
     FROM venues WHERE slug = ?`,
  )
    .bind(slug)
    .first<{
      id: number;
      slug: string;
      name: string;
      town: string | null;
      edited_fields: string | null;
      fsa_name: string | null;
      fsa_address: string | null;
      fsa_town: string | null;
      fsa_locality: string | null;
      fsa_postcode: string | null;
      fsa_lat: number | null;
      fsa_lng: number | null;
    }>();
  if (!current) throw new HttpError(404, "We couldn't find that venue");
  let newName = current.name;
  let newTown = current.town;
  const sets: string[] = [];
  const values: unknown[] = [];
  // Which fields this change edits (kept on re-import) or puts back to the FSA's version.
  const touched = new Set<EditableField>();
  const reset = new Set<EditableField>();
  if (body.resetFields !== undefined) {
    if (!Array.isArray(body.resetFields)) throw new HttpError(400, "Invalid fields");
    for (const f of body.resetFields) {
      if (f === "location") {
        if (current.fsa_lat === null || current.fsa_lng === null)
          throw new HttpError(400, "The FSA doesn't have a map position for this venue");
        sets.push("lat = ?", "lng = ?");
        values.push(current.fsa_lat, current.fsa_lng);
      } else if (f === "name") {
        if (!current.fsa_name)
          throw new HttpError(400, "We don't have the FSA's version yet: it appears after the next update");
        newName = current.fsa_name;
        sets.push("name = ?");
        values.push(current.fsa_name);
      } else if (f === "address") {
        sets.push("address = ?");
        values.push(current.fsa_address ?? "");
      } else if (f === "town") {
        newTown = current.fsa_town;
        sets.push("town = ?", "town_slug = ?");
        values.push(current.fsa_town, current.fsa_town ? slugify(current.fsa_town) : null);
      } else if (f === "locality") {
        sets.push("locality = ?");
        values.push(current.fsa_locality);
      } else if (f === "postcode") {
        const { postcode, outcode } = normalisePostcode(current.fsa_postcode);
        sets.push("postcode = ?", "outcode = ?");
        values.push(postcode, outcode);
      } else {
        throw new HttpError(400, "That field can't be reset");
      }
      reset.add(f);
    }
  }
  const text = (v: unknown, max: number, label: string): string | null => {
    if (typeof v !== "string") throw new HttpError(400, `Invalid ${label}`);
    const t = v.trim().replace(/\s+/g, " ");
    if (t.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer`);
    return t || null;
  };
  if (body.address !== undefined) {
    touched.add("address");
    sets.push("address = ?");
    values.push(text(body.address, 200, "Address") ?? "");
  }
  if (body.town !== undefined) {
    const town = text(body.town, 60, "Town");
    newTown = town;
    touched.add("town");
    sets.push("town = ?", "town_slug = ?");
    values.push(town, town ? slugify(town) : null);
  }
  if (body.locality !== undefined) {
    touched.add("locality");
    sets.push("locality = ?");
    values.push(text(body.locality, 60, "Village or area"));
  }
  if (body.postcode !== undefined) {
    const { postcode, outcode } = normalisePostcode(text(body.postcode, 10, "Postcode"));
    if (body.postcode && !outcode) throw new HttpError(400, "Enter a valid UK postcode");
    touched.add("postcode");
    sets.push("postcode = ?", "outcode = ?");
    values.push(postcode, outcode);
  }
  if (typeof body.name === "string") {
    const name = body.name.trim().replace(/\s+/g, " ");
    if (!name || name.length > 100) throw new HttpError(400, "Enter a name (up to 100 characters)");
    newName = name;
    touched.add("name");
    sets.push("name = ?");
    values.push(name);
  }
  if (typeof body.kind === "string") {
    if (!["pub", "bar", "taproom", "nightclub", "club", "other"].includes(body.kind))
      throw new HttpError(400, "Unknown kind");
    touched.add("kind");
    sets.push("kind = ?");
    values.push(body.kind);
    // Marking it as a pub, bar, taproom or nightclub approves it for the directory.
    if (["pub", "bar", "taproom", "nightclub"].includes(body.kind)) sets.push("verified = 1");
  }
  if (body.newOperator !== undefined) {
    // Typed in the editor: add it to the list (or reuse one with the same name) and use it.
    const op = body.newOperator as { name?: unknown; kind?: unknown };
    const name = typeof op?.name === "string" ? op.name.trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > 60) throw new HttpError(400, "Enter the pub company or brewery (up to 60 characters)");
    const kind = op.kind === "brewery" || op.kind === "independent" ? op.kind : "pub_company";
    const row = await env.DB.prepare(
      `INSERT INTO operators (name, slug, kind) VALUES (?, ?, ?)
       ON CONFLICT (name) DO UPDATE SET name = operators.name RETURNING id`,
    )
      .bind(name, slugify(name) || `operator-${Date.now()}`, kind)
      .first<{ id: number }>();
    sets.push("operator_id = ?");
    values.push(row?.id ?? null);
  } else if (body.operatorId !== undefined) {
    if (body.operatorId !== null && !Number.isInteger(body.operatorId)) throw new HttpError(400, "Unknown owner");
    sets.push("operator_id = ?");
    values.push(body.operatorId);
  }
  // The map marker, placed or moved by an admin: { lat, lng }.
  if (body.location !== undefined) {
    const p = (body.location ?? {}) as { lat?: unknown; lng?: unknown };
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    // Great Britain and Northern Ireland, with some room.
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 49 || lat > 61.5 || lng < -9 || lng > 2.5) {
      throw new HttpError(400, "That position isn't in the UK");
    }
    touched.add("location");
    sets.push("lat = ?", "lng = ?");
    values.push(Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6);
  }
  if (body.extraKinds !== undefined) {
    if (!Array.isArray(body.extraKinds) || !body.extraKinds.every((k) => DRINKING_KINDS.includes(k))) {
      throw new HttpError(400, "Unknown extra type");
    }
    touched.add("kind");
    sets.push("extra_kinds = ?");
    values.push(kindsColumn([...new Set(body.extraKinds as string[])]));
  }
  if (body.closed === true) {
    touched.add("status");
    sets.push("status = 'closed'", "fsa_gone_at = NULL");
  }
  if (typeof body.hidden === "boolean") {
    touched.add("status");
    sets.push("status = ?");
    values.push(body.hidden ? "hidden" : "active");
    // Showing a venue is an admin's approval: it's listed even if Google didn't confirm it.
    if (!body.hidden) {
      sets.push("verified = 1");
      // Approving a club/"other" lists it as a pub unless a type was chosen too.
      if (typeof body.kind !== "string")
        sets.push("kind = CASE WHEN kind IN ('club', 'other') THEN 'pub' ELSE kind END");
    }
  }
  // Previous names: a full replacement list from the editor, and/or the old name kept on a real rename.
  const nameStatements: D1PreparedStatement[] = [];
  if (body.previousNames !== undefined) {
    if (!Array.isArray(body.previousNames) || body.previousNames.length > 20)
      throw new HttpError(400, "Invalid previous names");
    const names = [
      ...new Set(
        body.previousNames
          .filter((n): n is string => typeof n === "string")
          .map((n) => n.trim().replace(/\s+/g, " ").slice(0, 100))
          .filter(Boolean),
      ),
    ];
    nameStatements.push(env.DB.prepare("DELETE FROM venue_names WHERE venue_id = ?").bind(current.id));
    // Oldest first, so the list reads newest first (ORDER BY id DESC).
    for (const n of [...names].reverse()) {
      nameStatements.push(
        env.DB.prepare("INSERT OR IGNORE INTO venue_names (venue_id, name, source) VALUES (?, ?, 'admin')").bind(
          current.id,
          n,
        ),
      );
    }
  }
  if (body.keepOldName === true && newName !== current.name) {
    nameStatements.push(
      env.DB.prepare("INSERT OR IGNORE INTO venue_names (venue_id, name, source) VALUES (?, ?, 'rename')").bind(
        current.id,
        current.name,
      ),
    );
  }
  // Its current name is never also a "previous" one (e.g. renamed back).
  if (nameStatements.length || newName !== current.name) {
    nameStatements.push(
      env.DB.prepare("DELETE FROM venue_names WHERE venue_id = ? AND name = ? COLLATE NOCASE").bind(
        current.id,
        newName,
      ),
    );
  }
  if (!sets.length && !nameStatements.length) throw new HttpError(400, "Nothing to update");
  if (!sets.length) {
    await env.DB.batch(nameStatements);
    return current.slug;
  }

  // A new name or town gives it a new web address; the old one redirects.
  let newSlug = current.slug;
  if (newName !== current.name || newTown !== current.town) {
    const wanted = slugify(`${newName} ${newTown ?? ""}`) || current.slug;
    if (wanted !== current.slug) {
      const taken = await env.DB.prepare("SELECT 1 FROM venues WHERE slug = ? AND id != ?")
        .bind(wanted, current.id)
        .first();
      newSlug = taken ? `${wanted}-${current.id}` : wanted;
    }
  }
  if (newSlug !== current.slug) {
    sets.push("slug = ?");
    values.push(newSlug);
  }
  // Only the fields edited here are kept on re-import; the rest keep following the FSA.
  const edited = new Set(parseEdited(current.edited_fields));
  touched.forEach((f) => edited.add(f));
  reset.forEach((f) => edited.delete(f));
  const editedCol = editedColumn(edited);
  sets.push("edited_fields = ?", "admin_locked = ?");
  values.push(editedCol, editedCol ? 1 : 0);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE venues SET ${sets.join(", ")}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
    ).bind(...values, current.id),
    ...redirectStatements(env, current.slug, newSlug),
    ...nameStatements,
  ]);
  const v = await env.DB.prepare("SELECT region FROM venues WHERE id = ?")
    .bind(current.id)
    .first<{ region: string | null }>();
  await forgetPlaceLists(v?.region ?? null);
  return newSlug;
}

// ---------- a venue's page ----------

/**
 * Finds the venue's Google Place ID: a text search for its name and postcode near its
 * location, accepting only a close, similarly named result. Stored, so it's one call per venue.
 */
async function linkToGoogle(env: Env, v: VenueRow): Promise<string | null> {
  if (v.google_place_id) return v.google_place_id;
  const recheckAfter = Date.now() - GOOGLE_RECHECK_DAYS * 86_400_000;
  if (v.google_checked_at && Date.parse(v.google_checked_at) > recheckAfter) return null;
  if (!env.GOOGLE_PLACES_API_KEY) return null;

  let placeId: string | null = null;
  try {
    const here = v.lat !== null && v.lng !== null ? { lat: v.lat, lng: v.lng } : null;
    const data = await google<{
      places?: { id: string; displayName?: { text: string }; location?: { latitude: number; longitude: number } }[];
    }>(env, "https://places.googleapis.com/v1/places:searchText", "places.id,places.displayName,places.location", {
      textQuery: [v.name, v.postcode ?? v.town].filter(Boolean).join(", "),
      pageSize: 5,
      ...(here
        ? { locationBias: { circle: { center: { latitude: here.lat, longitude: here.lng }, radius: 300 } } }
        : {}),
    });
    const best = (data.places ?? [])
      .map((p) => {
        const loc = p.location ? { lat: p.location.latitude, lng: p.location.longitude } : null;
        return {
          id: p.id,
          score: nameSimilarity(v.name, p.displayName?.text ?? ""),
          distance: here && loc ? metres(here, loc) : null,
        };
      })
      .filter((p) => p.score >= 0.5 && (p.distance === null || p.distance <= 250))
      .sort((a, b) => b.score - a.score || (a.distance ?? 0) - (b.distance ?? 0))[0];
    placeId = best?.id ?? null;
  } catch (err) {
    console.error("Google match failed for venue", v.slug, err);
    return null; // try again next time
  }
  await env.DB.prepare("UPDATE venues SET google_place_id = ?, google_checked_at = ? WHERE id = ?")
    .bind(placeId ?? "", new Date().toISOString(), v.id)
    .run();
  return placeId;
}

/** GET /api/venues/:slug */
/** Previous names and operator for a venue page. */
async function venueExtras(
  env: Env,
  venueId: number,
  operatorId: number | null,
): Promise<{ previousNames: string[]; operator: Operator | null }> {
  const [names, op] = await env.DB.batch([
    env.DB.prepare("SELECT name FROM venue_names WHERE venue_id = ? ORDER BY id DESC").bind(venueId),
    env.DB.prepare("SELECT id, name, slug, kind FROM operators WHERE id = ?").bind(operatorId ?? 0),
  ]);
  return {
    previousNames: (names.results as { name: string }[]).map((r) => r.name),
    operator: (op.results[0] as Operator | undefined) ?? null,
  };
}

/** Admins only: where each field came from, the FSA's own version, and whether it's been checked. */
async function adminInfo(env: Env, v: VenueRow): Promise<VenueAdminInfo> {
  const row = v as VenueRow & {
    edited_fields: string | null;
    fsa_name: string | null;
    fsa_address: string | null;
    fsa_town: string | null;
    fsa_locality: string | null;
    fsa_postcode: string | null;
    checked_at: string | null;
    checked_by: number | null;
    published_at: string | null;
    fsa_changed_at: string | null;
    source: string;
    fsa_lat: number | null;
    fsa_lng: number | null;
  };
  // No position yet: start the marker map at other venues in the same postcode district (or town).
  const near =
    v.lat === null || v.lng === null
      ? await env.DB.prepare(
          `SELECT AVG(lat) AS lat, AVG(lng) AS lng FROM venues
           WHERE lat IS NOT NULL AND (outcode = ? OR (? IS NULL AND town_slug = ?))`,
        )
          .bind(v.outcode, v.outcode, v.town_slug)
          .first<{ lat: number | null; lng: number | null }>()
      : null;
  const checker = row.checked_by
    ? await env.DB.prepare("SELECT username FROM users WHERE id = ?")
        .bind(row.checked_by)
        .first<{ username: string | null }>()
    : null;
  return {
    status: v.status,
    source: row.source,
    verified: v.verified,
    googleLinked: Boolean(v.google_place_id),
    edited: parseEdited(row.edited_fields),
    fsa:
      row.fsa_id && row.fsa_name
        ? {
            name: row.fsa_name,
            address: row.fsa_address,
            town: row.fsa_town,
            locality: row.fsa_locality,
            postcode: row.fsa_postcode,
            location: row.fsa_lat !== null && row.fsa_lng !== null ? { lat: row.fsa_lat, lng: row.fsa_lng } : null,
          }
        : null,
    rejectReason: (v as VenueRow & { reject_reason?: string | null }).reject_reason ?? null,
    mapCentre: near?.lat != null && near?.lng != null ? { lat: near.lat, lng: near.lng } : null,
    checkedAt: row.checked_at,
    checkedBy: checker?.username ?? null,
    publishedAt: row.published_at,
    fsaChangedAt: row.fsa_changed_at,
  };
}

/**
 * POST /api/admin/venues/:slug/review { action }: what an admin decided after checking a venue.
 *  publish     → public (and checked)      keep_hidden → checked, not public
 *  unpublish   → not public any more       uncheck     → back to "not checked yet"
 */
export async function reviewVenue(
  env: Env,
  adminId: number,
  slug: string,
  action: unknown,
  reason?: unknown,
): Promise<void> {
  const v = await env.DB.prepare("SELECT id, kind, status, region FROM venues WHERE slug = ?")
    .bind(slug)
    .first<{ id: number; kind: string; status: string; region: string | null }>();
  if (!v) throw new HttpError(404, "We couldn't find that venue");
  const now = new Date().toISOString();
  let sql: string;
  let binds: unknown[];
  if (action === "publish") {
    if (v.status === "closed") throw new HttpError(400, "It's marked closed: reopen it first");
    if (["club", "other"].includes(v.kind)) {
      throw new HttpError(400, "Set its type to a pub, bar, taproom or nightclub before publishing it");
    }
    sql = `UPDATE venues SET published_at = COALESCE(published_at, ?), published_by = COALESCE(published_by, ?),
             checked_at = ?, checked_by = ?, status = 'active' WHERE id = ?`;
    binds = [now, adminId, now, adminId, v.id];
  } else if (action === "keep_hidden") {
    sql = "UPDATE venues SET published_at = NULL, published_by = NULL, checked_at = ?, checked_by = ? WHERE id = ?";
    binds = [now, adminId, v.id];
  } else if (action === "unpublish") {
    sql = "UPDATE venues SET published_at = NULL, published_by = NULL WHERE id = ?";
    binds = [v.id];
  } else if (action === "reject") {
    // Not for Pint Route: off the site for good (until undone), counted as checked.
    if (typeof reason !== "string" || !(reason in REJECT_REASONS)) throw new HttpError(400, "Choose a reason");
    sql = `UPDATE venues SET status = 'hidden', reject_reason = ?, published_at = NULL, published_by = NULL,
             checked_at = ?, checked_by = ?, fsa_gone_at = NULL, admin_locked = 1,
             edited_fields = ${addEditedField("status")} WHERE id = ?`;
    binds = [reason, now, adminId, v.id];
  } else if (action === "unreject") {
    sql = `UPDATE venues SET status = 'active', reject_reason = NULL, admin_locked = 1,
             edited_fields = ${addEditedField("status")} WHERE id = ? AND status = 'hidden'`;
    binds = [v.id];
  } else if (action === "uncheck") {
    sql = "UPDATE venues SET checked_at = NULL, checked_by = NULL WHERE id = ?";
    binds = [v.id];
  } else {
    throw new HttpError(400, "Unknown action");
  }
  await env.DB.prepare(sql)
    .bind(...binds)
    .run();
  await forgetPlaceLists(v.region);
}

/**
 * POST /api/admin/towns/:slug/publish-confirmed: publishes every venue in a town that Google
 * confirmed as a drinking place and nobody has checked yet (a quick way to put a town live).
 */
export async function publishConfirmed(env: Env, adminId: number, townSlug: string): Promise<number> {
  const res = await env.DB.prepare(
    `UPDATE venues SET published_at = ?, published_by = ?
     WHERE town_slug = ? AND status = 'active' AND verified = 1 AND kind NOT IN ('club', 'other')
       AND published_at IS NULL AND checked_at IS NULL`,
  )
    .bind(new Date().toISOString(), adminId, townSlug)
    .run();
  await forgetPlaceLists(null);
  return res.meta.changes ?? 0;
}

/** GET /api/operators: the list admins pick from. */
export async function listOperators(env: Env): Promise<Operator[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, name, slug, kind FROM operators ORDER BY kind = 'independent' DESC, name",
  ).all<Operator>();
  return results;
}

export async function getVenue(env: Env, slug: string, asAdmin = false): Promise<VenueDetails> {
  // Only listed venues are public; admins see everything (so they can check and approve it).
  const v = await env.DB.prepare(
    `SELECT * FROM venues
     WHERE slug = CASE WHEN EXISTS (SELECT 1 FROM venues WHERE slug = ?1) THEN ?1
                       ELSE (SELECT slug FROM venue_slug_redirects WHERE old_slug = ?1) END
     ${asAdmin ? "" : `AND ${DRINKING}`}`,
  )
    .bind(slug)
    .first<VenueRow>();
  if (!v) throw new HttpError(404, "We couldn't find that venue");

  // No Google details here: name, address and location are ours. Hours are fetched only when
  // someone taps "Opening times" (GET /api/places/hours), to keep Google costs down.
  const placeId = await linkToGoogle(env, v);
  // Public crawls with this pub: added from our directory, or from Google before it was listed.
  const { results: crawls } = await env.DB.prepare(
    `SELECT DISTINCT c.slug, c.name, u.username, c.published_at
     FROM stops s JOIN crawls c ON c.id = s.crawl_id JOIN users u ON u.id = c.owner_id
     WHERE (s.venue_id = ? OR (s.place_id = ? AND s.venue_id IS NULL))
       AND c.is_public = 1 AND u.email_verified_at IS NOT NULL
     ORDER BY c.published_at DESC LIMIT 5`,
  )
    .bind(v.id, placeId ?? "")
    .all<{ slug: string; name: string; username: string | null }>();

  return {
    ...toSummary(v),
    address: v.address,
    outcode: v.outcode,
    townSlug: v.town_slug,
    region: v.region,
    hidden: v.status === "hidden",
    listed:
      v.status === "active" &&
      Boolean((v as VenueRow & { published_at?: string | null }).published_at) &&
      !["club", "other"].includes(v.kind),
    adminLocked: v.admin_locked === 1,
    localAuthority: v.local_authority,
    dataSource: ((s) => (s === "overture" ? "overture" : s === "admin" ? "admin" : "fsa"))(
      (v as VenueRow & { source?: string }).source,
    ),
    hygiene:
      v.fsa_id && v.hygiene_rating
        ? {
            rating: v.hygiene_rating,
            date: v.hygiene_rating_date,
            checked: v.seen_at ?? null,
            url: `https://ratings.food.gov.uk/business/${v.fsa_id}`,
          }
        : null,
    placeId,
    photos: await venuePhotos(env, v.id),
    ...(await venueExtras(env, v.id, (v as VenueRow & { operator_id?: number | null }).operator_id ?? null)),
    publicCrawls: crawls.map((c) => ({ slug: c.slug, name: c.name, author: c.username ?? "Pint Route user" })),
    ...(asAdmin ? { admin: await adminInfo(env, v) } : {}),
  };
}
