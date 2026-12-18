// Overture Maps Places: a second source of pubs and bars, for the ones the Food Standards Agency
// doesn't list (pubs that don't serve food, bars registered under the kitchen operator's name…).
//
// Overture's data is free to store and reuse (CDLA Permissive 2.0, Apache 2.0 and CC0), unlike
// Google's. A monthly GitHub Action (.github/workflows/overture.yml, scripts/overture/extract.py)
// puts the UK's drinking places into public/data/overture/ as half-degree tiles; the Worker reads
// them through the ASSETS binding (the public can't: /data/* answers 404).
//
// Per council area, after the FSA import:
// 1. scanOverture: every Overture place in the area is matched to our venues (any source, any status,
//    so rejected and closed ones aren't suggested again). Matches get `overture_id`; nothing else on
//    them changes. The rest wait in `overture_finds`.
// 2. addOvertureFinds (in batches): each find is looked up in all of the FSA's categories nearby.
//    Found there: added from the FSA's data (source 'fsa_match'). Not found: added from Overture's
//    (source 'overture'). Either way it's hidden until an admin publishes it in Admin → Pubs.
// Admin edits, closures, rejections and map positions are never touched: venues added from Overture
// only follow Overture's later changes while nobody has checked or published them, field by field.

import type { Env } from "./env";
import { HttpError } from "./http";
import { COMPANY_NAME, findFsaNear } from "./venueMatch";
import { nameSimilarity, pubNameInAddress, tidyName } from "./venueParse";
import { isEdited } from "./venueFields";
import { HELD } from "./venueReview";
import { fsaAuthorityRecords, forgetPlaceLists, metres, normalisePostcode, slugify } from "./venues";

/** [id, name, kind, lat, lng, address, locality, postcode, confidence], as written by extract.py. */
type Row = [string, string, string, number, number, string | null, string | null, string | null, number];

interface Meta {
  release: string;
  tile: number;
  places: number;
  tiles: string[];
}

/** Finds looked up in the FSA per request (each is one FSA call). */
const BATCH = 12;
const KINDS = new Set(["pub", "bar", "taproom", "nightclub"]);

async function asset<T>(env: Env, path: string): Promise<T | null> {
  // Any host reaches the assets; "localhost" because Vite's dev server only accepts local ones.
  const res = await env.ASSETS.fetch(new Request(`http://localhost/data/overture/${path}`));
  if (!res.ok) return null;
  const text = await res.text();
  // Missing files fall back to index.html (single-page app): treat that as missing too.
  if (text.startsWith("<")) return null;
  return JSON.parse(text) as T;
}

export async function overtureMeta(env: Env): Promise<Meta | null> {
  return asset<Meta>(env, "meta.json");
}

/** A venue more than this far from any of the area's venues belongs to a neighbouring area. */
const AREA_EDGE_METRES = 1500;

/** "99–105 Friar Street" → "99"; "Hope Tap PH 99-102 Friar Street" → "99". */
function houseNumber(address: string | null): string | null {
  return address?.match(/(?:^|[\s,])(\d{1,4})[a-z]?(?=[\s,–-]|$)/i)?.[1] ?? null;
}

interface Place {
  name: string;
  address: string | null;
  postcode: string | null;
  lat: number;
  lng: number;
}

/**
 * Whether an Overture place is one of our venues: the Google check's rules (same postcode, or close
 * by, with a similar name; the pub's name may be in the FSA address, "Eldon Arms PH"), or the same
 * postcode and street number (a bar that has changed its name, or Overture's older name for it).
 */
function samePremises(
  p: Place,
  v: { name: string; address: string | null; postcode: string | null; lat: number | null; lng: number | null },
): { same: boolean; score: number } {
  if (v.lat === null || v.lng === null) {
    if (!(p.postcode && v.postcode === p.postcode)) return { same: false, score: 0 };
  }
  const dist = v.lat !== null && v.lng !== null ? metres(p, { lat: v.lat, lng: v.lng }) : 0;
  const samePostcode = Boolean(p.postcode && v.postcode === p.postcode);
  const pub = pubNameInAddress(v.address ?? "");
  const sim = Math.max(nameSimilarity(v.name, p.name), pub ? nameSimilarity(pub, p.name) : 0);
  const number = houseNumber(p.address);
  const sameNumber = samePostcode && number !== null && number === houseNumber(v.address) && dist <= 80;
  const same =
    (samePostcode && sim >= 0.34) || (dist <= 200 && sim >= 0.5) || (dist <= 40 && sim >= 0.34) || sameNumber;
  return { same, score: sim * 2 + (samePostcode ? 1 : 0) + (sameNumber ? 1 : 0) - dist / 1000 };
}

/** Brand names and events Overture lists as bars ("Budweiser", "Reading Festival 2020", "… Ltd"). */
function looksLikeJunk(name: string): boolean {
  return COMPANY_NAME.test(name) || /\b(19|20)\d\d\b|\bfestival\b|^budweiser$/i.test(name.trim());
}

interface OurVenue {
  id: number;
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  postcode: string | null;
  overture_id: string | null;
  fsa_authority_id: number | null;
  source: string;
  held: number;
  edited_fields: string | null;
}

export interface ScanResult {
  release: string;
  inArea: number;
  known: number;
  linked: number;
  finds: number;
}

/** POST /api/admin/venues/overture/scan { authorityId } */
export async function scanOverture(env: Env, authorityId: number): Promise<ScanResult> {
  const meta = await overtureMeta(env);
  if (!meta) throw new HttpError(503, "The Overture data isn't installed yet (it's added by a monthly job).");
  const box = await env.DB.prepare(
    `SELECT MIN(lat) AS south, MAX(lat) AS north, MIN(lng) AS west, MAX(lng) AS east
     FROM venues WHERE fsa_authority_id = ? AND source = 'fsa' AND lat IS NOT NULL AND lng IS NOT NULL`,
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

  // Overture's places in the area's box.
  const keys: string[] = [];
  for (let la = Math.floor(south / meta.tile); la <= Math.floor(north / meta.tile); la++) {
    for (let ln = Math.floor(west / meta.tile); ln <= Math.floor(east / meta.tile); ln++) keys.push(`${la}_${ln}`);
  }
  const tiles = await Promise.all(
    keys.filter((k) => meta.tiles.includes(k)).map((k) => asset<Row[]>(env, `t_${k}.json`)),
  );
  const places = tiles
    .flatMap((t) => t ?? [])
    .filter((r) => r[3] >= south && r[3] <= north && r[4] >= west && r[4] <= east && KINDS.has(r[2]));

  // Our venues in and around it (~3 km more), to match against and to tell which council a place is in.
  const around = 0.03;
  const { results: ours } = await env.DB.prepare(
    `SELECT id, name, address, lat, lng, postcode, overture_id, fsa_authority_id, source, edited_fields,
            CASE WHEN ${HELD} THEN 1 ELSE 0 END AS held
     FROM venues WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?`,
  )
    .bind(south - around, north + around, west - around, east + around)
    .all<OurVenue>();
  const byOverture = new Map(ours.filter((v) => v.overture_id).map((v) => [v.overture_id!, v]));
  // Postcode districts the area's venues are in ("RG1", "RG30"…), to spot places with a wrong position.
  const outcodes = new Set(
    ours.filter((v) => v.fsa_authority_id === authorityId && v.postcode).map((v) => normalisePostcode(v.postcode).outcode),
  );

  const now = new Date().toISOString();
  const writes: D1PreparedStatement[] = [];
  const result: ScanResult = { release: meta.release, inArea: 0, known: 0, linked: 0, finds: 0 };
  const linkedNow = new Set<number>();

  for (const [id, name, kind, lat, lng, address, locality, rawPostcode, confidence] of places) {
    const where = { lat, lng };
    const postcode = normalisePostcode(rawPostcode).postcode;

    const known = byOverture.get(id);
    if (known) {
      if (known.fsa_authority_id !== authorityId) continue;
      result.inArea++;
      result.known++;
      if (known.source === "overture" && !known.held) writes.push(...followOverture(env, known.id, { kind, lat, lng, address, postcode }));
      continue;
    }

    const place: Place = { name, address, postcode, lat, lng };
    let best: { v: OurVenue; score: number } | null = null;
    let nearest: { v: OurVenue; dist: number } | null = null;
    for (const v of ours) {
      const dist = v.lat !== null && v.lng !== null ? metres(where, { lat: v.lat, lng: v.lng }) : Infinity;
      if (dist < Infinity && (!nearest || dist < nearest.dist)) nearest = { v, dist };
      if (dist > 2000 && !(postcode && v.postcode === postcode)) continue;
      const m = samePremises(place, v);
      if (m.same && (!best || m.score > best.score)) best = { v, score: m.score };
    }
    // Closer to a neighbouring council's venues (or far from any): that area's own pass deals with it.
    const council = best ? best.v.fsa_authority_id : nearest && nearest.dist <= AREA_EDGE_METRES ? nearest.v.fsa_authority_id : null;
    if (council !== authorityId) continue;
    // A postcode in a district none of the area's venues are in: Overture has it in the wrong place.
    const outcode = normalisePostcode(postcode).outcode;
    if (!best && outcode && !outcodes.has(outcode)) continue;
    result.inArea++;

    if (best) {
      result.linked++;
      if (!best.v.overture_id && !linkedNow.has(best.v.id)) {
        linkedNow.add(best.v.id);
        writes.push(
          env.DB.prepare("UPDATE venues SET overture_id = ? WHERE id = ? AND overture_id IS NULL").bind(id, best.v.id),
        );
      }
      continue;
    }
    if (looksLikeJunk(name)) continue;
    result.finds++;
    writes.push(
      env.DB.prepare(
        `INSERT INTO overture_finds (id, authority_id, name, kind, lat, lng, address, locality, postcode, confidence, found_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET authority_id = excluded.authority_id, name = excluded.name, kind = excluded.kind,
           lat = excluded.lat, lng = excluded.lng, address = excluded.address, locality = excluded.locality,
           postcode = excluded.postcode, confidence = excluded.confidence, found_at = excluded.found_at`,
      ).bind(id, authorityId, name.slice(0, 100), kind, lat, lng, address, locality, postcode, confidence, now),
    );
  }
  for (let i = 0; i < writes.length; i += 50) await env.DB.batch(writes.slice(i, i + 50));
  return result;
}

/**
 * A venue added from Overture that nobody has checked or published yet follows Overture's changes
 * (its type, address, postcode and position), except fields an admin has edited. Its name and web
 * address (slug) never change by themselves.
 */
function followOverture(
  env: Env,
  venueId: number,
  p: { kind: string; lat: number; lng: number; address: string | null; postcode: string | null },
): D1PreparedStatement[] {
  const { postcode, outcode } = normalisePostcode(p.postcode);
  const address = p.address ? tidyName(p.address.replace(/^"|"$/g, "")) : "";
  return [
    env.DB.prepare(
      `UPDATE venues SET
         kind = CASE WHEN ${isEdited("kind")} THEN kind ELSE ? END,
         address = CASE WHEN ${isEdited("address")} OR ? = '' THEN address ELSE ? END,
         postcode = CASE WHEN ${isEdited("postcode")} OR ? IS NULL THEN postcode ELSE ? END,
         outcode = CASE WHEN ${isEdited("postcode")} OR ? IS NULL THEN outcode ELSE ? END,
         lat = CASE WHEN ${isEdited("location")} THEN lat ELSE ? END,
         lng = CASE WHEN ${isEdited("location")} THEN lng ELSE ? END,
         seen_at = ?
       WHERE id = ? AND source = 'overture' AND NOT ${HELD}`,
    ).bind(
      p.kind,
      address,
      address,
      postcode,
      postcode,
      outcode,
      outcode,
      p.lat,
      p.lng,
      new Date().toISOString(),
      venueId,
    ),
  ];
}

export interface AddResult {
  checked: number;
  fromFsa: number;
  fromOverture: number;
  linked: number;
  remaining: number;
}

interface Find {
  id: string;
  name: string;
  kind: string;
  lat: number;
  lng: number;
  address: string | null;
  locality: string | null;
  postcode: string | null;
}

/** POST /api/admin/venues/overture/add { authorityId }: adds the next few finds. Call until remaining is 0. */
export async function addOvertureFinds(env: Env, authorityId: number, release?: string): Promise<AddResult> {
  const { results: finds } = await env.DB.prepare(
    "SELECT * FROM overture_finds WHERE authority_id = ? ORDER BY found_at, id LIMIT ?",
  )
    .bind(authorityId, BATCH)
    .all<Find>();
  const councils = await fsaAuthorityRecords(env).catch(() => []);
  const councilNames = new Set(councils.map((a) => a.Name.toLowerCase()));
  const area = await env.DB.prepare("SELECT name, region FROM fsa_imports WHERE authority_id = ?")
    .bind(authorityId)
    .first<{ name: string; region: string | null }>();

  const result: AddResult = { checked: 0, fromFsa: 0, fromOverture: 0, linked: 0, remaining: 0 };
  for (const find of finds) {
    try {
      const outcome = await addOne(env, find, authorityId, area, councilNames);
      result[outcome]++;
      result.checked++;
    } catch (err) {
      // Most likely the FSA's service being slow: leave it for the next call.
      console.error("Overture find failed", find.id, err);
      if (err instanceof HttpError && err.status === 502) break;
    }
    await env.DB.prepare("DELETE FROM overture_finds WHERE id = ?").bind(find.id).run();
  }
  const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM overture_finds WHERE authority_id = ?")
    .bind(authorityId)
    .first<{ n: number }>();
  result.remaining = left?.n ?? 0;
  if (result.remaining === 0) {
    await env.DB.prepare("UPDATE fsa_imports SET overture_at = ?, overture_release = ? WHERE authority_id = ?")
      .bind(new Date().toISOString(), release ?? (await overtureMeta(env))?.release ?? null, authorityId)
      .run();
  }
  if (result.fromFsa || result.fromOverture) await forgetPlaceLists(area?.region ?? null);
  return result;
}

async function addOne(
  env: Env,
  find: Find,
  authorityId: number,
  area: { name: string; region: string | null } | null,
  councilNames: Set<string>,
): Promise<"fromFsa" | "fromOverture" | "linked"> {
  const where = { lat: find.lat, lng: find.lng };
  const now = new Date().toISOString();

  // Overture often has the same place twice (from different sources): link to one added moments ago.
  const { results: near } = await env.DB.prepare(
    `SELECT id, name, address, lat, lng, postcode FROM venues
     WHERE (lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?) OR postcode = ? LIMIT 120`,
  )
    .bind(find.lat - 0.002, find.lat + 0.002, find.lng - 0.0032, find.lng + 0.0032, find.postcode ?? "")
    .all<{ id: number; name: string; address: string | null; lat: number | null; lng: number | null; postcode: string | null }>();
  const dup = near.find((v) => samePremises(find, v).same);
  if (dup) {
    await env.DB.prepare("UPDATE venues SET overture_id = COALESCE(overture_id, ?) WHERE id = ?").bind(find.id, dup.id).run();
    return "linked";
  }

  // Prefer the FSA's record when there is one (it's often filed as a restaurant or hotel).
  const v = await findFsaNear(env, { name: find.name, where, postcode: find.postcode }, area, councilNames, true);
  if (v) {
    const existing = await env.DB.prepare("SELECT id FROM venues WHERE fsa_id = ?").bind(v.fsaId).first<{ id: number }>();
    if (existing) {
      await env.DB.prepare("UPDATE venues SET overture_id = COALESCE(overture_id, ?) WHERE id = ?")
        .bind(find.id, existing.id)
        .run();
      return "linked";
    }
    const town = v.town ?? (await commonTown(env, v.outcode)) ?? find.locality;
    await env.DB.prepare(
      `INSERT INTO venues (slug, name, kind, address, town, town_slug, locality, region, postcode, outcode,
                           local_authority, lat, lng, fsa_id, fsa_authority_id, hygiene_rating, hygiene_rating_date,
                           overture_id, source, seen_at, fsa_name, fsa_address, fsa_town, fsa_locality, fsa_postcode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'fsa_match', ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        await freeSlug(env, `${v.name} ${town ?? ""}`, String(v.fsaId)),
        v.name,
        find.kind,
        v.address,
        town,
        town ? slugify(town) : null,
        v.locality,
        area?.region ?? null,
        v.postcode,
        v.outcode,
        v.authority,
        v.lat ?? find.lat,
        v.lng ?? find.lng,
        v.fsaId,
        authorityId,
        v.rating,
        v.ratingDate,
        find.id,
        now,
        v.name,
        v.address,
        v.town,
        v.locality,
        v.postcode,
      )
      .run();
    return "fromFsa";
  }

  // Not in the FSA at all: add it from Overture's data.
  const { postcode, outcode } = normalisePostcode(find.postcode);
  const town = (await commonTown(env, outcode)) ?? find.locality;
  await env.DB.prepare(
    `INSERT INTO venues (slug, name, kind, address, town, town_slug, region, postcode, outcode, local_authority,
                         lat, lng, fsa_authority_id, overture_id, source, seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'overture', ?)`,
  )
    .bind(
      await freeSlug(env, `${find.name} ${town ?? ""}`, find.id.slice(0, 6)),
      tidyName(find.name),
      find.kind,
      find.address ? tidyName(find.address.replace(/^"|"$/g, "")) : "",
      town,
      town ? slugify(town) : null,
      area?.region ?? null,
      postcode,
      outcode,
      area?.name ?? null,
      find.lat,
      find.lng,
      authorityId,
      find.id,
      now,
    )
    .run();
  return "fromOverture";
}

/** The commonest town among our venues in a postcode district. */
async function commonTown(env: Env, outcode: string | null): Promise<string | null> {
  if (!outcode) return null;
  const t = await env.DB.prepare(
    "SELECT town FROM venues WHERE outcode = ? AND town IS NOT NULL GROUP BY town ORDER BY COUNT(*) DESC LIMIT 1",
  )
    .bind(outcode)
    .first<{ town: string }>();
  return t?.town ?? null;
}

async function freeSlug(env: Env, text: string, suffix: string): Promise<string> {
  const slug = slugify(text) || `venue-${suffix}`;
  if (!(await env.DB.prepare("SELECT 1 FROM venues WHERE slug = ?").bind(slug).first())) return slug;
  return `${slug}-${slugify(suffix) || Date.now() % 100000}`;
}

/** Scan and add everything for one area (used by the hourly upkeep after an automatic re-import). */
export async function overtureArea(env: Env, authorityId: number): Promise<{ added: number }> {
  const scan = await scanOverture(env, authorityId);
  let added = 0;
  for (let i = 0; i < 100; i++) {
    const r = await addOvertureFinds(env, authorityId, scan.release);
    added += r.fromFsa + r.fromOverture;
    if (r.remaining === 0 || r.checked === 0) break;
  }
  return { added };
}
