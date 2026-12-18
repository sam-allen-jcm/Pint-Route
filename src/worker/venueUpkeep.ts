// Keeping the directory current: automatic monthly FSA re-imports, spotting renames and takeovers
// (a venue closes and a new FSA record appears at the same place), and "Closed or changed?" reports.

import type { MergeCandidate, User, VenueReport } from "../shared/types";
import { VENUE_REPORT_REASONS } from "../shared/types";
import { getUser, rateLimit } from "./auth";
import type { Env } from "./env";
import { WALK_LEG_MAX_DAYS } from "./walking";
import { addEdited, editedColumn, parseEdited, type EditableField } from "./venueFields";
import { HttpError } from "./http";
import { refreshMatchedVenues } from "./venueMatch";
import { overtureArea } from "./overture";
import { forgetPlaceLists, importAuthority, metres, slugify } from "./venues";

/** How far apart a closed venue and a new record can be to look like the same place. */
const SAME_PLACE_METRES = 40;
/** Areas are re-imported once they're this old. */
const REIMPORT_DAYS = 30;

type ImportResult = Awaited<ReturnType<typeof importAuthority>>;

/** Imports an area from the FSA, then looks for renames and takeovers. */
export async function refreshArea(env: Env, authorityId: number): Promise<ImportResult & { possibleMerges: number }> {
  const started = new Date().toISOString();
  const result = await importAuthority(env, authorityId);
  const possibleMerges = await findMergeCandidates(env, authorityId, started);
  // Pubs we found in the FSA's other categories aren't in that import: refresh them one by one.
  await refreshMatchedVenues(env, authorityId);
  return { ...result, possibleMerges };
}

interface PlaceRow {
  id: number;
  postcode: string | null;
  lat: number | null;
  lng: number | null;
}

/** Pairs each new FSA record from this import with any closed venue at the same postcode or within ~40 m. */
export async function findMergeCandidates(env: Env, authorityId: number, since: string): Promise<number> {
  const [fresh, closed] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, postcode, lat, lng FROM venues
       WHERE fsa_authority_id = ? AND source = 'fsa' AND status = 'active' AND created_at >= ?`,
    ).bind(authorityId, since),
    env.DB.prepare("SELECT id, postcode, lat, lng FROM venues WHERE fsa_authority_id = ? AND status = 'closed'").bind(
      authorityId,
    ),
  ]);
  const pairs: { oldId: number; newId: number; distance: number | null }[] = [];
  for (const n of fresh.results as PlaceRow[]) {
    for (const o of closed.results as PlaceRow[]) {
      const distance =
        n.lat !== null && n.lng !== null && o.lat !== null && o.lng !== null
          ? Math.round(metres({ lat: n.lat, lng: n.lng }, { lat: o.lat, lng: o.lng }))
          : null;
      const samePostcode = Boolean(n.postcode && n.postcode === o.postcode);
      if (samePostcode || (distance !== null && distance <= SAME_PLACE_METRES)) {
        pairs.push({ oldId: o.id, newId: n.id, distance });
      }
    }
  }
  const insert = env.DB.prepare(
    "INSERT INTO venue_merge_candidates (old_id, new_id, distance_m) VALUES (?, ?, ?) ON CONFLICT (old_id, new_id) DO NOTHING",
  );
  for (let i = 0; i < pairs.length; i += 50) {
    await env.DB.batch(pairs.slice(i, i + 50).map((p) => insert.bind(p.oldId, p.newId, p.distance)));
  }
  return pairs.length;
}

interface VenueRow {
  id: number;
  slug: string;
  name: string;
  address: string;
  town: string | null;
  town_slug: string | null;
  locality: string | null;
  postcode: string | null;
  outcode: string | null;
  lat: number | null;
  lng: number | null;
  status: string;
  fsa_id: number | null;
  fsa_authority_id: number | null;
  hygiene_rating: string | null;
  hygiene_rating_date: string | null;
  google_place_id: string | null;
  seen_at: string | null;
  region: string | null;
  created_at: string;
}

const summary = (v: VenueRow) => ({
  slug: v.slug,
  name: v.name,
  address: [v.address, v.postcode].filter(Boolean).join(", "),
  status: v.status,
  since: v.created_at,
});

/** GET /api/admin/venues/merges: open rename/takeover pairs. */
export async function listMergeCandidates(env: Env): Promise<MergeCandidate[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, old_id, new_id, distance_m FROM venue_merge_candidates WHERE status = 'open' ORDER BY id LIMIT 100",
  ).all<{ id: number; old_id: number; new_id: number; distance_m: number | null }>();
  if (!results.length) return [];
  const ids = [...new Set(results.flatMap((r) => [r.old_id, r.new_id]))];
  const { results: venues } = await env.DB.prepare(`SELECT * FROM venues WHERE id IN (${ids.map(() => "?").join(",")})`)
    .bind(...ids)
    .all<VenueRow>();
  const byId = new Map(venues.map((v) => [v.id, v]));
  return results.flatMap((r) => {
    const o = byId.get(r.old_id);
    const n = byId.get(r.new_id);
    return o && n ? [{ id: r.id, distance: r.distance_m, old: summary(o), new: summary(n) }] : [];
  });
}

/**
 * POST /api/admin/venues/merges/:id { action: merge | dismiss }. Merging keeps the old record (its
 * Google link, photos, types and crawl history) and gives it the new FSA record's details; the new
 * record is removed and its address redirects.
 */
export async function resolveMerge(
  env: Env,
  admin: User,
  id: number,
  action: unknown,
): Promise<{ slug: string | null }> {
  const c = await env.DB.prepare("SELECT old_id, new_id FROM venue_merge_candidates WHERE id = ? AND status = 'open'")
    .bind(id)
    .first<{ old_id: number; new_id: number }>();
  if (!c) throw new HttpError(404, "That pair has already been dealt with");
  if (action === "dismiss") {
    await env.DB.prepare("UPDATE venue_merge_candidates SET status = 'dismissed' WHERE id = ?").bind(id).run();
    await auditRow(env, admin, "venue.merge_dismiss", "merge", id);
    return { slug: null };
  }
  if (action !== "merge") throw new HttpError(400, "Unknown action");

  const [oldRes, newRes] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM venues WHERE id = ?").bind(c.old_id),
    env.DB.prepare("SELECT * FROM venues WHERE id = ?").bind(c.new_id),
  ]);
  const o = oldRes.results[0] as VenueRow | undefined;
  const n = newRes.results[0] as VenueRow | undefined;
  if (!o || !n) throw new HttpError(404, "One of those venues no longer exists");

  // The new FSA record's details replace the old ones, except fields an admin edited on the old
  // record (a name you fixed, e.g. instead of the company's "XYZ Leisure Ltd", stays yours).
  const edits = new Set(parseEdited((o as VenueRow & { edited_fields?: string | null }).edited_fields ?? null));
  const pick = <T>(field: EditableField, mine: T, theirs: T): T => (edits.has(field) ? mine : theirs);
  const name = pick("name", o.name, n.name);
  const address = pick("address", o.address, n.address);
  const town = pick("town", o.town, n.town);
  const townSlug = pick("town", o.town_slug, n.town_slug);
  const locality = pick("locality", o.locality, n.locality);
  const postcode = pick("postcode", o.postcode, n.postcode);
  const outcode = pick("postcode", o.outcode, n.outcode);
  const lat = pick("location", o.lat, n.lat);
  const lng = pick("location", o.lng, n.lng);
  const keptEdits = editedColumn(
    (["name", "kind", "address", "town", "locality", "postcode", "location"] as EditableField[]).filter((f) =>
      edits.has(f),
    ),
  );

  // Its address follows the (new) name; both old addresses redirect.
  const wanted = slugify(`${name} ${town ?? ""}`) || o.slug;
  const taken =
    wanted !== o.slug && wanted !== n.slug
      ? await env.DB.prepare("SELECT 1 FROM venues WHERE slug = ?").bind(wanted).first()
      : null;
  const slug = taken ? o.slug : wanted;
  const redirect = (from: string) =>
    from === slug
      ? []
      : [
          env.DB.prepare("DELETE FROM venue_slug_redirects WHERE old_slug = ?").bind(slug),
          env.DB.prepare("UPDATE venue_slug_redirects SET slug = ? WHERE slug = ?").bind(slug, from),
          env.DB.prepare(
            "INSERT INTO venue_slug_redirects (old_slug, slug) VALUES (?, ?) ON CONFLICT (old_slug) DO UPDATE SET slug = excluded.slug",
          ).bind(from, slug),
        ];

  await env.DB.batch([
    env.DB.prepare("UPDATE venue_photos SET venue_id = ? WHERE venue_id = ?").bind(o.id, n.id),
    env.DB.prepare("UPDATE venue_reports SET venue_id = ? WHERE venue_id = ?").bind(o.id, n.id),
    // Crawls that picked the new record from the directory now point at the merged venue.
    env.DB.prepare("UPDATE stops SET venue_id = ? WHERE venue_id = ?").bind(o.id, n.id),
    env.DB.prepare("UPDATE crawls SET meet_venue_id = ? WHERE meet_venue_id = ?").bind(o.id, n.id),
    env.DB.prepare("UPDATE venue_merge_candidates SET status = 'merged' WHERE id = ?").bind(id),
    env.DB.prepare("UPDATE venue_merge_candidates SET status = 'dismissed' WHERE status = 'open' AND old_id = ?").bind(
      o.id,
    ),
    // Name history: the closed venue's name (and anything the new record had) becomes a previous name.
    env.DB.prepare(
      "INSERT OR IGNORE INTO venue_names (venue_id, name, source) SELECT ?, name, source FROM venue_names WHERE venue_id = ?",
    ).bind(o.id, n.id),
    ...(name === o.name
      ? []
      : [
          env.DB.prepare("INSERT OR IGNORE INTO venue_names (venue_id, name, source) VALUES (?, ?, 'merge')").bind(
            o.id,
            o.name,
          ),
        ]),
    env.DB.prepare("DELETE FROM venue_names WHERE venue_id = ? AND name = ? COLLATE NOCASE").bind(o.id, name),
    env.DB.prepare("DELETE FROM venues WHERE id = ?").bind(n.id),
    env.DB.prepare(
      `UPDATE venues SET slug = ?, name = ?, address = ?, town = ?, town_slug = ?, locality = ?, postcode = ?,
         outcode = ?, lat = ?, lng = ?, fsa_id = ?, fsa_authority_id = ?, hygiene_rating = ?,
         hygiene_rating_date = ?, google_place_id = COALESCE(google_place_id, ?), seen_at = ?,
         status = 'active', admin_locked = ?, edited_fields = ?,
         fsa_name = ?, fsa_address = ?, fsa_town = ?, fsa_locality = ?, fsa_postcode = ?, fsa_lat = ?, fsa_lng = ?,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    ).bind(
      slug,
      name,
      address,
      town,
      townSlug,
      locality,
      postcode,
      outcode,
      lat,
      lng,
      n.fsa_id,
      n.fsa_authority_id,
      n.hygiene_rating,
      n.hygiene_rating_date,
      n.google_place_id,
      n.seen_at,
      keptEdits ? 1 : 0,
      keptEdits,
      n.name,
      n.address,
      n.town,
      n.locality,
      n.postcode,
      (n as VenueRow & { fsa_lat?: number | null }).fsa_lat ?? n.lat,
      (n as VenueRow & { fsa_lng?: number | null }).fsa_lng ?? n.lng,
      o.id,
    ),
    ...redirect(o.slug),
    ...redirect(n.slug),
  ]);
  await forgetPlaceLists(o.region);
  await auditRow(env, admin, "venue.merge", "venue", slug, { closed: o.name, new: n.name, kept: keptEdits });
  return { slug };
}

// ---------- "Closed or changed?" reports ----------

/** POST /api/venues/:slug/report { reason, details? } */
export async function createVenueReport(
  request: Request,
  env: Env,
  slug: string,
  body: Record<string, unknown>,
): Promise<void> {
  const reason = String(body.reason ?? "");
  if (!VENUE_REPORT_REASONS[reason]) throw new HttpError(400, "Choose what's changed");
  const details = typeof body.details === "string" ? body.details.trim().slice(0, 500) || null : null;
  await rateLimit(request, env, "venue-report", slug);
  const venue = await env.DB.prepare("SELECT id, name FROM venues WHERE slug = ? AND status = 'active'")
    .bind(slug)
    .first<{ id: number; name: string }>();
  if (!venue) throw new HttpError(404, "We couldn't find that venue");
  const reporter = await getUser(request, env);
  await env.DB.prepare(
    "INSERT INTO venue_reports (venue_id, venue_slug, venue_name, reason, details, reporter_id) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(venue.id, slug, venue.name, reason, details, reporter?.id ?? null)
    .run();
}

/** GET /api/admin/venue-reports?status=open|resolved */
export async function listVenueReports(env: Env, params: URLSearchParams): Promise<VenueReport[]> {
  const status = params.get("status") === "resolved" ? "resolved" : "open";
  const { results } = await env.DB.prepare(
    `SELECT r.*, v.slug AS current_slug, v.status AS venue_status, u.username AS reporter
     FROM venue_reports r LEFT JOIN venues v ON v.id = r.venue_id LEFT JOIN users u ON u.id = r.reporter_id
     WHERE r.status = ? ORDER BY r.id ${status === "open" ? "ASC" : "DESC"} LIMIT 100`,
  )
    .bind(status)
    .all<{
      id: number;
      venue_slug: string;
      venue_name: string;
      current_slug: string | null;
      venue_status: string | null;
      reason: string;
      details: string | null;
      reporter: string | null;
      outcome: string | null;
      created_at: string;
      resolved_at: string | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    venueSlug: r.current_slug ?? r.venue_slug,
    venueName: r.venue_name,
    venueStatus: r.venue_status,
    reason: r.reason,
    details: r.details,
    reporter: r.reporter,
    outcome: r.outcome,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
  }));
}

/** POST /api/admin/venue-reports/:id { outcome: dismissed | fixed | closed }. "closed" marks the venue closed. */
export async function resolveVenueReport(env: Env, admin: User, id: number, outcome: unknown): Promise<void> {
  if (!["dismissed", "fixed", "closed"].includes(String(outcome))) throw new HttpError(400, "Unknown outcome");
  const r = await env.DB.prepare("SELECT venue_id, venue_slug FROM venue_reports WHERE id = ?")
    .bind(id)
    .first<{ venue_id: number | null; venue_slug: string }>();
  if (!r) throw new HttpError(404, "Report not found");
  if (outcome === "closed" && r.venue_id !== null) {
    await env.DB.prepare(
      `UPDATE venues SET status = 'closed', admin_locked = 1, edited_fields = ${addEdited(["status"])},
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
    )
      .bind(r.venue_id)
      .run();
    const v = await env.DB.prepare("SELECT region FROM venues WHERE id = ?")
      .bind(r.venue_id)
      .first<{ region: string | null }>();
    await forgetPlaceLists(v?.region ?? null);
  }
  // Every open report about the same venue is resolved together.
  await env.DB.prepare(
    `UPDATE venue_reports SET status = 'resolved', outcome = ?, resolved_by = ?, resolved_at = ?
     WHERE status = 'open' AND (id = ? OR (venue_id IS NOT NULL AND venue_id = ?))`,
  )
    .bind(String(outcome), admin.id, new Date().toISOString(), id, r.venue_id)
    .run();
  await auditRow(env, admin, "venue.report_resolve", "venue", r.venue_slug, { outcome });
}

// ---------- scheduled: monthly re-imports ----------

/**
 * Runs hourly (wrangler.jsonc "triggers"): re-imports the area whose FSA import is oldest, if it's
 * more than 30 days old. One area per run keeps each run short; that's up to ~720 areas a month.
 */
export async function scheduledUpkeep(env: Env): Promise<void> {
  // Saved walking routes are refreshed after 90 days; ones nobody has asked for again go.
  await env.DB.prepare("DELETE FROM walk_legs WHERE fetched_at < ?")
    .bind(new Date(Date.now() - WALK_LEG_MAX_DAYS * 86_400_000).toISOString())
    .run()
    .catch((err) => console.error("walk_legs clean-up failed", err));
  const cutoff = new Date(Date.now() - REIMPORT_DAYS * 86_400_000).toISOString();
  const due = await env.DB.prepare(
    "SELECT authority_id, name FROM fsa_imports WHERE imported_at < ? ORDER BY imported_at LIMIT 1",
  )
    .bind(cutoff)
    .first<{ authority_id: number; name: string }>();
  if (!due) return;
  try {
    const r = await refreshArea(env, due.authority_id);
    // Areas that have had an Overture pass get one again (new places wait hidden for an admin).
    const done = await env.DB.prepare("SELECT overture_at FROM fsa_imports WHERE authority_id = ?")
      .bind(due.authority_id)
      .first<{ overture_at: string | null }>();
    const overture = done?.overture_at
      ? await overtureArea(env, due.authority_id).catch((err) => {
          console.error("automatic Overture pass failed", due.authority_id, err);
          return null;
        })
      : null;
    await auditRow(env, null, "area.auto_import", "area", due.authority_id, {
      name: r.name,
      added: r.added,
      closed: r.closed,
      possibleMerges: r.possibleMerges,
      ...(overture ? { addedFromOverture: overture.added } : {}),
    });
  } catch (err) {
    console.error("automatic re-import failed", due.authority_id, err);
    // Push it back a day so one broken area doesn't block the others.
    await env.DB.prepare("UPDATE fsa_imports SET imported_at = ? WHERE authority_id = ?")
      .bind(new Date(Date.now() - (REIMPORT_DAYS - 1) * 86_400_000).toISOString(), due.authority_id)
      .run();
    await auditRow(env, null, "area.auto_import_failed", "area", due.authority_id, {
      name: due.name,
      error: (err as Error).message,
    });
  }
}

/** Writes the admin activity log; `null` admin = the automatic job. Never throws. */
async function auditRow(
  env: Env,
  admin: User | null,
  action: string,
  targetType: string,
  targetId: string | number,
  detail?: Record<string, unknown>,
): Promise<void> {
  try {
    await env.DB.prepare(
      "INSERT INTO admin_audit (admin_id, admin_name, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(
        admin?.id ?? null,
        admin ? admin.username || admin.name : "automatic",
        action,
        targetType,
        String(targetId),
        detail ? JSON.stringify(detail).slice(0, 1000) : null,
      )
      .run();
  } catch (err) {
    console.error("audit log write failed", action, err);
  }
}
