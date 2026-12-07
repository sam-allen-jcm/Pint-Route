// Admin → To review: everything waiting for a decision about the pub directory.
//
// Pubs an admin has checked or published don't change by themselves any more: when the FSA changes
// their name, address, town, village or postcode, the FSA's new values are kept (fsa_*) and wait here
// for "Use FSA's" or "Keep mine". When the FSA stops listing one, it waits here for "Mark closed" or
// "Keep open" instead of closing automatically. Unchecked pubs (not public) still follow the FSA.

import type { ReviewQueue, ReviewField } from "../shared/types";
import type { Env } from "./env";
import { HttpError } from "./http";
import { addEdited } from "./venueFields";
import { adminUpdateVenue, forgetPlaceLists } from "./venues";

/** SQL: an admin has checked or published this venue, so the FSA's changes wait for review. */
export const HELD = "(venues.checked_at IS NOT NULL OR venues.published_at IS NOT NULL)";

const FIELDS: ReviewField[] = ["name", "address", "town", "locality", "postcode"];

/** SQL: fsa_reviewed with these fields set to the FSA's current values ("I've seen these"). */
function seen(fields: ReviewField[]): string {
  return `json_set(COALESCE(fsa_reviewed, '{}'), ${fields.map((f) => `'$.${f}', fsa_${f}`).join(", ")})`;
}

/**
 * Statement: the admin has looked at this venue (checked, published, edited it), so the FSA's current
 * details count as seen. Only changes the FSA makes after this show in "To review".
 */
export function markReviewed(env: Env, slug: string): D1PreparedStatement {
  return env.DB.prepare(
    `UPDATE venues SET fsa_reviewed = ${seen(FIELDS)} WHERE slug = ? AND fsa_name IS NOT NULL`,
  ).bind(slug);
}

/** The same, for every venue in a town (after "publish everything Google confirmed"). */
export function markTownReviewed(env: Env, townSlug: string): D1PreparedStatement {
  return env.DB.prepare(
    `UPDATE venues SET fsa_reviewed = ${seen(FIELDS)} WHERE town_slug = ? AND fsa_name IS NOT NULL AND ${HELD}`,
  ).bind(townSlug);
}

interface ChangeRow {
  slug: string;
  name: string;
  town: string | null;
  address: string | null;
  locality: string | null;
  postcode: string | null;
  fsa_name: string | null;
  fsa_address: string | null;
  fsa_town: string | null;
  fsa_locality: string | null;
  fsa_postcode: string | null;
  fsa_reviewed: string | null;
  fsa_changed_at: string | null;
  edited_fields: string | null;
  published_at: string | null;
}

/**
 * Fields where the FSA now says something different from us, and it has changed since an admin last
 * looked. Before a first look (no snapshot), fields the admin edited don't count: they chose those.
 */
export function pendingFields(r: ChangeRow): { field: ReviewField; ours: string | null; fsa: string | null }[] {
  let snapshot: Partial<Record<ReviewField, string | null>> | null = null;
  try {
    snapshot = r.fsa_reviewed ? JSON.parse(r.fsa_reviewed) : null;
  } catch {
    snapshot = null;
  }
  const out: { field: ReviewField; ours: string | null; fsa: string | null }[] = [];
  for (const field of FIELDS) {
    const ours = r[field] || null;
    const fsa = r[`fsa_${field}`] || null;
    if ((ours ?? "").toLowerCase() === (fsa ?? "").toLowerCase()) continue;
    if (snapshot && field in snapshot) {
      if ((snapshot[field] || null) === fsa) continue; // the FSA hasn't changed it since you looked
    } else if ((r.edited_fields ?? "").includes(`,${field},`)) {
      continue; // your own edit, and no new FSA change recorded since
    }
    out.push({ field, ours, fsa });
  }
  return out;
}

/** GET /api/admin/review */
export async function reviewQueue(env: Env): Promise<ReviewQueue> {
  const [changes, gone, fresh] = await env.DB.batch([
    env.DB.prepare(
      `SELECT slug, name, town, address, locality, postcode, fsa_name, fsa_address, fsa_town, fsa_locality,
              fsa_postcode, fsa_reviewed, fsa_changed_at, edited_fields, published_at
       FROM venues
       WHERE ${HELD} AND status != 'closed' AND fsa_name IS NOT NULL
         AND (lower(name) IS NOT lower(fsa_name) OR COALESCE(address, '') != COALESCE(fsa_address, '')
              OR COALESCE(town, '') != COALESCE(fsa_town, '') OR COALESCE(locality, '') != COALESCE(fsa_locality, '')
              OR COALESCE(postcode, '') != COALESCE(fsa_postcode, ''))
       ORDER BY fsa_changed_at DESC LIMIT 1000`,
    ),
    env.DB.prepare(
      `SELECT slug, name, town, fsa_gone_at, published_at FROM venues
       WHERE fsa_gone_at IS NOT NULL AND fsa_gone_at != 'kept' AND status = 'active'
       ORDER BY fsa_gone_at DESC LIMIT 500`,
    ),
    env.DB.prepare(
      `SELECT MIN(town) AS name, town_slug AS slug, COUNT(*) AS count FROM venues
       WHERE status = 'active' AND checked_at IS NULL AND published_at IS NULL AND town_slug IS NOT NULL AND town_slug != ''
       GROUP BY town_slug ORDER BY count DESC LIMIT 100`,
    ),
  ]);
  return {
    changes: (changes.results as ChangeRow[]).flatMap((r) => {
      const fields = pendingFields(r);
      return fields.length
        ? [
            {
              slug: r.slug,
              name: r.name,
              town: r.town,
              published: Boolean(r.published_at),
              changedAt: r.fsa_changed_at,
              fields,
            },
          ]
        : [];
    }),
    gone: (
      gone.results as {
        slug: string;
        name: string;
        town: string | null;
        fsa_gone_at: string;
        published_at: string | null;
      }[]
    ).map((r) => ({
      slug: r.slug,
      name: r.name,
      town: r.town,
      since: r.fsa_gone_at,
      published: Boolean(r.published_at),
    })),
    unchecked: fresh.results as { name: string; slug: string; count: number }[],
  };
}

/** Company-style names ("Reading Leisure Ltd") aren't worth keeping as a previous name. */
const COMPANY = /\b(ltd|limited|plc|llp|llc|inc|t\/a|trading as)\b/i;

/**
 * POST /api/admin/review/:slug { accept: fields, keep: fields }: use the FSA's new value for the
 * accepted fields, keep ours for the others. Either way they're no longer waiting. Returns the
 * venue's (possibly new) address.
 */
export async function resolveChanges(
  env: Env,
  slug: string,
  body: { accept?: unknown; keep?: unknown },
): Promise<{ slug: string; accepted: ReviewField[]; kept: ReviewField[] }> {
  const list = (v: unknown): ReviewField[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v) || !v.every((f) => (FIELDS as string[]).includes(f)))
      throw new HttpError(400, "Invalid fields");
    return [...new Set(v as ReviewField[])];
  };
  const accept = list(body.accept);
  const keep = list(body.keep).filter((f) => !accept.includes(f));
  if (!accept.length && !keep.length) throw new HttpError(400, "Nothing to do");

  let current = slug;
  if (accept.length) {
    const before = await env.DB.prepare("SELECT id, name, fsa_name FROM venues WHERE slug = ?")
      .bind(slug)
      .first<{ id: number; name: string; fsa_name: string | null }>();
    if (!before) throw new HttpError(404, "We couldn't find that venue");
    current = await adminUpdateVenue(env, slug, { resetFields: accept });
    // A real rename: the old name becomes a previous name (shown on the pub page, and searchable).
    if (accept.includes("name") && before.fsa_name && before.name !== before.fsa_name && !COMPANY.test(before.name)) {
      await env.DB.prepare("INSERT OR IGNORE INTO venue_names (venue_id, name, source) VALUES (?, ?, 'rename')")
        .bind(before.id, before.name)
        .run();
    }
  }
  await env.DB.prepare(`UPDATE venues SET fsa_reviewed = ${seen([...accept, ...keep])} WHERE slug = ?`)
    .bind(current)
    .run();
  return { slug: current, accepted: accept, kept: keep };
}

/** POST /api/admin/review/:slug/gone { action: "close" | "keep_open" } for a pub the FSA no longer lists. */
export async function resolveGone(env: Env, slug: string, action: unknown): Promise<void> {
  if (action !== "close" && action !== "keep_open") throw new HttpError(400, "Unknown action");
  // Closing is the admin's decision, so later updates won't reopen it. "Keep open" is remembered
  // ('kept') until the FSA lists the pub again, so it isn't asked about at every update.
  const res = await env.DB.prepare(
    action === "close"
      ? `UPDATE venues SET status = 'closed', fsa_gone_at = NULL, admin_locked = 1, edited_fields = ${addEdited(["status"])},
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE slug = ?`
      : "UPDATE venues SET fsa_gone_at = 'kept' WHERE slug = ?",
  )
    .bind(slug)
    .run();
  if (!res.meta.changes) throw new HttpError(404, "We couldn't find that venue");
  await forgetPlaceLists(null);
}
