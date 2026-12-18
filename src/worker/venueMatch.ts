// Google finds with no FSA *pub* record: many are pubs the FSA files under another category
// (gastropubs as "Restaurant/Cafe/Canteen", inns as "Hotel/B&B"…). This looks each one up in all
// of the FSA's categories near the same spot and, when the name matches, adds the venue from the
// FSA's (open) data, linked to the Google place. Only the Place ID comes from Google.

import type { Env } from "./env";
import { getPlace } from "./google";
import { isEdited } from "./venueFields";
import { HELD } from "./venueReview";
import { nameOverlap, nameSimilarity, pubNameInAddress } from "./venueParse";
import {
  type FsaEstablishment,
  forgetPlaceLists,
  fsa,
  fsaAuthorityRecords,
  fsaRecordToVenue,
  metres,
  normalisePostcode,
  slugify,
} from "./venues";

/** Finds checked per request (each is one Google details call and one FSA call). */
const BATCH = 12;
/** About 160 m: how far around the Google pin to look in the FSA data. */
const SEARCH_MILES = 0.1;
const POSTCODE_IN_TEXT = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;

/** FSA names that are probably the operating company, not what's over the door. */
export const COMPANY_NAME =
  /\b(ltd|limited|plc|llp|company|co|group|holdings|enterprises|services|leisure|hospitality|t\/a)\b/i;

export interface MatchResult {
  checked: number;
  added: number;
  /** Of those added, how many have company-style names to check (Admin → Pubs → "Added by matching"). */
  namesToCheck: number;
  linked: number;
  unmatched: number;
  remaining: number;
}

/** POST /api/admin/venues/candidates/match { authorityId }: checks the next few finds. Call until remaining is 0. */
export async function matchCandidates(env: Env, authorityId: number): Promise<MatchResult> {
  const { results: finds } = await env.DB.prepare(
    `SELECT place_id, kind, lat, lng FROM google_candidates
     WHERE authority_id = ? AND dismissed = 0 AND fsa_checked_at IS NULL ORDER BY found_at LIMIT ?`,
  )
    .bind(authorityId, BATCH)
    .all<{ place_id: string; kind: string; lat: number | null; lng: number | null }>();

  const councils = await fsaAuthorityRecords(env).catch(() => []);
  const councilNames = new Set(councils.map((a) => a.Name.toLowerCase()));
  const area = await env.DB.prepare("SELECT name, region FROM fsa_imports WHERE authority_id = ?")
    .bind(authorityId)
    .first<{ name: string; region: string | null }>();

  const result: MatchResult = { checked: 0, added: 0, namesToCheck: 0, linked: 0, unmatched: 0, remaining: 0 };
  for (const find of finds) {
    result.checked++;
    const outcome = await matchOne(env, find, authorityId, area, councilNames).catch((err) => {
      console.error("FSA match failed for", find.place_id, err);
      return "error" as const;
    });
    if (outcome === "added" || outcome === "added-check-name") result.added++;
    if (outcome === "added-check-name") result.namesToCheck++;
    else if (outcome === "linked") result.linked++;
    else {
      result.unmatched++;
      if (outcome === "error") continue; // try again next run
      await env.DB.prepare("UPDATE google_candidates SET fsa_checked_at = ? WHERE place_id = ?")
        .bind(new Date().toISOString(), find.place_id)
        .run();
    }
  }
  const left = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM google_candidates WHERE authority_id = ? AND dismissed = 0 AND fsa_checked_at IS NULL",
  )
    .bind(authorityId)
    .first<{ n: number }>();
  result.remaining = left?.n ?? 0;
  if (result.added || result.linked) await forgetPlaceLists(area?.region ?? null);
  return result;
}

async function matchOne(
  env: Env,
  find: { place_id: string; kind: string; lat: number | null; lng: number | null },
  authorityId: number,
  area: { name: string; region: string | null } | null,
  councilNames: Set<string>,
): Promise<"added" | "added-check-name" | "linked" | "none"> {
  // Google's name and address, live (never stored), to compare with the FSA's records.
  const place = await getPlace(env, find.place_id);
  const where = place.location ?? (find.lat !== null && find.lng !== null ? { lat: find.lat, lng: find.lng } : null);
  if (!where || place.businessStatus === "CLOSED_PERMANENTLY") return "none";
  const pc = place.address.match(POSTCODE_IN_TEXT);
  const googlePostcode = pc ? normalisePostcode(`${pc[1]}${pc[2]}`).postcode : null;

  const best = await findFsaNear(env, { name: place.name, where, postcode: googlePostcode }, area, councilNames);
  if (!best) return "none";

  const now = new Date().toISOString();
  const v = best;
  const existing = await env.DB.prepare("SELECT id FROM venues WHERE fsa_id = ?").bind(v.fsaId).first<{ id: number }>();
  if (existing) {
    // Already ours (e.g. an FSA pub record Google's name didn't match): link and list it.
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE venues SET google_place_id = ?, google_checked_at = ?, verified = 1, verified_at = ?,
           kind = CASE WHEN ${isEdited("kind")} OR kind NOT IN ('club', 'other') THEN kind ELSE ? END
         WHERE id = ?`,
      ).bind(find.place_id, now, now, find.kind, existing.id),
      env.DB.prepare("DELETE FROM google_candidates WHERE place_id = ?").bind(find.place_id),
    ]);
    return "linked";
  }

  // No town in the address: use the commonest town among our venues in the same postcode district.
  let town = v.town;
  if (!town && v.outcode) {
    const t = await env.DB.prepare(
      "SELECT town FROM venues WHERE outcode = ? AND town IS NOT NULL GROUP BY town ORDER BY COUNT(*) DESC LIMIT 1",
    )
      .bind(v.outcode)
      .first<{ town: string }>();
    town = t?.town ?? null;
  }
  let slug = slugify(`${v.name} ${town ?? ""}`) || `venue-${v.fsaId}`;
  if (await env.DB.prepare("SELECT 1 FROM venues WHERE slug = ?").bind(slug).first()) slug = `${slug}-${v.fsaId}`;

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO venues (slug, name, kind, address, town, town_slug, locality, region, postcode, outcode,
                           local_authority, lat, lng, fsa_id, fsa_authority_id, hygiene_rating, hygiene_rating_date,
                           google_place_id, google_checked_at, verified, verified_at, source, seen_at,
                           fsa_name, fsa_address, fsa_town, fsa_locality, fsa_postcode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'fsa_match', ?, ?, ?, ?, ?, ?)`,
    ).bind(
      slug,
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
      v.lat,
      v.lng,
      v.fsaId,
      authorityId,
      v.rating,
      v.ratingDate,
      find.place_id,
      now,
      now,
      now,
      v.name,
      v.address,
      v.town,
      v.locality,
      v.postcode,
    ),
    env.DB.prepare("DELETE FROM google_candidates WHERE place_id = ?").bind(find.place_id),
  ]);
  return COMPANY_NAME.test(v.name) ? "added-check-name" : "added";
}

export type FsaVenue = ReturnType<typeof fsaRecordToVenue>;

/**
 * The FSA record (any category) about 160 m around `where` whose name best matches, or null.
 * Used for Google finds and Overture finds with no FSA pub record.
 */
export async function findFsaNear(
  env: Env,
  find: { name: string; where: { lat: number; lng: number }; postcode: string | null },
  area: { name: string; region: string | null } | null,
  councilNames: Set<string>,
  /** Overture's names are messier than Google's: ask for a closer name match. */
  strict = false,
): Promise<FsaVenue | null> {
  const data = await fsa<{ establishments?: FsaEstablishment[] }>(
    env,
    `/Establishments?latitude=${find.where.lat}&longitude=${find.where.lng}&maxDistanceLimit=${SEARCH_MILES}&pageSize=40&sortOptionKey=distance`,
  );
  const best = (data.establishments ?? [])
    .filter((e) => e.FHRSID && e.BusinessName?.trim())
    .map((e) => {
      const v = fsaRecordToVenue(e, area?.name ?? null, councilNames);
      // "Sip and Spin", "Eldon Arms PH 19 Eldon Terrace": the pub's own name is in the address.
      const pub = pubNameInAddress(e.AddressLine1 ?? "");
      const sim = Math.max(
        nameSimilarity(v.name, find.name),
        nameSimilarity(e.BusinessName, find.name),
        pub ? nameSimilarity(pub, find.name) : 0,
      );
      const dist = v.lat !== null && v.lng !== null ? metres(find.where, { lat: v.lat, lng: v.lng }) : Infinity;
      const samePostcode = Boolean(find.postcode && v.postcode === find.postcode);
      const overlap = Math.max(
        nameOverlap(v.name, find.name),
        nameOverlap(e.BusinessName, find.name),
        pub ? nameOverlap(pub, find.name) : 0,
      );
      const ok = strict
        ? sim >= 0.6 && overlap >= 0.6 && (samePostcode || dist <= 150)
        : (samePostcode && sim >= 0.34) || (dist <= 200 && sim >= 0.5) || (dist <= 40 && sim >= 0.34);
      return { v, ok, score: sim * 2 + (samePostcode ? 1 : 0) - dist / 1000 };
    })
    .filter((x) => x.ok)
    .sort((a, b) => b.score - a.score)[0];
  return best?.v ?? null;
}

/**
 * Venues added this way aren't in the FSA's pub category, so the monthly area import doesn't
 * refresh them. This updates their hygiene rating from the FSA, and marks them closed when the
 * FSA no longer lists them. Run after each area import.
 */
export async function refreshMatchedVenues(env: Env, authorityId: number): Promise<number> {
  const { results } = await env.DB.prepare(
    "SELECT id, fsa_id FROM venues WHERE fsa_authority_id = ? AND source = 'fsa_match' AND status = 'active' AND fsa_id IS NOT NULL",
  )
    .bind(authorityId)
    .all<{ id: number; fsa_id: number }>();
  let closed = 0;
  for (const r of results) {
    try {
      const e = await fsa<FsaEstablishment>(env, `/Establishments/${r.fsa_id}`);
      await env.DB.prepare("UPDATE venues SET hygiene_rating = ?, hygiene_rating_date = ?, seen_at = ? WHERE id = ?")
        .bind(
          e.RatingValue?.trim() || null,
          e.RatingDate ? e.RatingDate.slice(0, 10) : null,
          new Date().toISOString(),
          r.id,
        )
        .run();
    } catch (err) {
      // The FSA's API answers 404 for records it has removed: most likely closed.
      if (err instanceof Error && /\b404\b/.test(err.message)) {
        // Checked or published pubs wait in "To review" instead of closing straight away.
        await env.DB.batch([
          env.DB.prepare(`UPDATE venues SET fsa_gone_at = COALESCE(fsa_gone_at, ?) WHERE id = ? AND ${HELD}`).bind(
            new Date().toISOString(),
            r.id,
          ),
          env.DB.prepare(
            `UPDATE venues SET status = 'closed' WHERE id = ? AND NOT ${HELD} AND NOT ${isEdited("status")}`,
          ).bind(r.id),
        ]);
        closed++;
      }
    }
  }
  return closed;
}
