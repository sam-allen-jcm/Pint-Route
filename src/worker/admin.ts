// The admin control dashboard: overview, pubs, users, crawls and reports, all audited.

import type {
  AdminCrawlRow,
  AdminOverview,
  AdminReport,
  AdminUserDetail,
  AdminUserRow,
  AdminVenueRow,
  AuditEntry,
  User,
  VenueKind,
} from "../shared/types";
import { REJECT_REASONS, REPORT_REASONS } from "../shared/types";
import { usernameProblem } from "../shared/username";
import { formatVenueAddress } from "../shared/venueAddress";
import { deleteUserData } from "./account";
import { getUser, rateLimit } from "./auth";
import type { Env } from "./env";
import { HttpError } from "./http";
import { createAdminVenue } from "./venueDiscovery";
import { addEdited } from "./venueFields";
import { forgetPlaceLists } from "./venues";
import { reviewQueue, markReviewed } from "./venueReview";

const PAGE = 50;
const now = () => new Date().toISOString();
const page = (params: URLSearchParams) => Math.min(Math.max(Number(params.get("page")) || 0, 0), 200);

// ---------- audit log ----------

/** Records an admin action. Never throws: logging must not block the action itself. */
export async function audit(
  env: Env,
  admin: User,
  action: string,
  targetType: string | null,
  targetId: string | number | null,
  detail?: Record<string, unknown>,
): Promise<void> {
  try {
    await env.DB.prepare(
      "INSERT INTO admin_audit (admin_id, admin_name, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(
        admin.id,
        admin.username || admin.name,
        action,
        targetType,
        targetId === null ? null : String(targetId),
        detail ? JSON.stringify(detail).slice(0, 1000) : null,
      )
      .run();
  } catch (err) {
    console.error("audit log write failed", action, err);
  }
}

const toAudit = (r: {
  id: number;
  admin_name: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  detail: string | null;
  created_at: string;
}): AuditEntry => ({
  id: r.id,
  adminName: r.admin_name,
  action: r.action,
  targetType: r.target_type,
  targetId: r.target_id,
  detail: r.detail,
  createdAt: r.created_at,
});

/** GET /api/admin/audit?page= */
export async function listAudit(
  env: Env,
  params: URLSearchParams,
): Promise<{ entries: AuditEntry[]; nextPage: number | null }> {
  const p = page(params);
  const { results } = await env.DB.prepare("SELECT * FROM admin_audit ORDER BY id DESC LIMIT ? OFFSET ?")
    .bind(PAGE + 1, p * PAGE)
    .all<Parameters<typeof toAudit>[0]>();
  return { entries: results.slice(0, PAGE).map(toAudit), nextPage: results.length > PAGE ? p + 1 : null };
}

// ---------- overview ----------

/** GET /api/admin/overview. Also tidies old records (resolved reports after a year, audit after two). */
export async function overview(env: Env): Promise<AdminOverview> {
  const today = new Date().toISOString().slice(0, 10);
  const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const twoYearsAgo = new Date(Date.now() - 730 * 86_400_000).toISOString();
  const [counts, users, crawls, recent] = await env.DB.batch([
    env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM users WHERE created_at >= ?) AS users_today,
        (SELECT COUNT(*) FROM users WHERE created_at >= ?) AS users_week,
        (SELECT COUNT(*) FROM users WHERE email_verified_at IS NULL) AS unverified,
        (SELECT COUNT(*) FROM users WHERE suspended_at IS NOT NULL) AS suspended,
        (SELECT COUNT(*) FROM users WHERE role = 'admin') AS admins,
        (SELECT COUNT(*) FROM crawls) AS crawls,
        (SELECT COUNT(*) FROM crawls WHERE created_at >= ?) AS crawls_week,
        (SELECT COUNT(*) FROM crawls WHERE is_public = 1) AS public_crawls,
        (SELECT COUNT(*) FROM ratings) AS ratings,
        (SELECT COUNT(*) FROM venues WHERE ${LISTED}) AS listed,
        (SELECT COUNT(*) FROM venues WHERE status = 'active' AND NOT (${LISTED.replace("status = 'active' AND ", "")})) AS not_listed,
        (SELECT COUNT(*) FROM venues WHERE status != 'closed' AND checked_at IS NULL) AS to_check,
        (SELECT COUNT(*) FROM venues WHERE checked_at IS NOT NULL AND fsa_changed_at > checked_at) AS changed,
        (SELECT COUNT(*) FROM venues WHERE status = 'hidden') AS hidden,
        (SELECT COUNT(*) FROM venues WHERE admin_locked = 1) AS edited,
        (SELECT COUNT(*) FROM fsa_imports) AS imported,
        (SELECT COUNT(*) FROM fsa_imports WHERE discovered_at IS NOT NULL) AS checked,
        (SELECT COUNT(*) FROM google_candidates WHERE dismissed = 0) AS finds,
        (SELECT COUNT(*) FROM reports WHERE status = 'open') AS open_reports,
        (SELECT COUNT(*) FROM venue_reports WHERE status = 'open') AS venue_reports,
        (SELECT COUNT(*) FROM venue_merge_candidates WHERE status = 'open') AS merges,
        (SELECT COUNT(*) FROM venues WHERE status = 'active' AND verified IS NULL
           AND fsa_authority_id IN (SELECT authority_id FROM fsa_imports WHERE discovered_at IS NOT NULL)) AS new_unchecked`,
    ).bind(`${today}T00:00:00.000Z`, week, week),
    env.DB.prepare("SELECT id, username, created_at, email_verified_at FROM users ORDER BY id DESC LIMIT 8"),
    env.DB.prepare(
      `SELECT c.slug, c.name, c.created_at, c.is_public, u.username FROM crawls c
       LEFT JOIN users u ON u.id = c.owner_id ORDER BY c.id DESC LIMIT 8`,
    ),
    env.DB.prepare("SELECT * FROM admin_audit ORDER BY id DESC LIMIT 10"),
    // Housekeeping (see the Privacy Policy's retention section).
    env.DB.prepare("DELETE FROM reports WHERE status = 'resolved' AND resolved_at < ?").bind(yearAgo),
    env.DB.prepare("DELETE FROM venue_reports WHERE status = 'resolved' AND resolved_at < ?").bind(yearAgo),
    env.DB.prepare("DELETE FROM admin_audit WHERE created_at < ?").bind(twoYearsAgo),
    env.DB.prepare("DELETE FROM login_challenges WHERE expires_at < ?").bind(now()),
  ]);
  const c = counts.results[0] as Record<string, number>;
  const alerts: AdminOverview["alerts"] = [];
  if (c.open_reports)
    alerts.push({ level: "warn", text: `${c.open_reports} report(s) waiting`, link: "/admin/crawls" });
  // Everything about the pub directory that needs a decision lives in Admin → To review.
  const queue = await reviewQueue(env);
  const toReview = c.venue_reports + c.merges + queue.changes.length + queue.gone.length;
  if (toReview) {
    alerts.push({
      level: "warn",
      text: `${toReview} pub ${toReview === 1 ? "issue" : "issues"} to review (changes from the FSA, closures, takeovers, reports)`,
      link: "/admin/review",
    });
  }
  if (c.to_check) {
    alerts.push({
      level: "info",
      text: `${c.to_check} pub(s) waiting to be checked (not public until you publish them)`,
      link: "/admin/pubs",
    });
  }
  if (c.finds) alerts.push({ level: "info", text: `${c.finds} Google find(s) to check`, link: "/admin/imports" });
  if (c.imported > c.checked) {
    alerts.push({
      level: "info",
      text: `${c.imported - c.checked} imported area(s) not Google-checked yet (their pubs aren't public)`,
      link: "/admin/imports",
    });
  }
  return {
    users: {
      total: c.users,
      today: c.users_today,
      week: c.users_week,
      unverified: c.unverified,
      suspended: c.suspended,
      admins: c.admins,
    },
    crawls: { total: c.crawls, week: c.crawls_week, public: c.public_crawls, ratings: c.ratings },
    venues: { listed: c.listed, notListed: c.not_listed, hidden: c.hidden, edited: c.edited },
    areas: { imported: c.imported, checked: c.checked, finds: c.finds },
    reports: { open: c.open_reports },
    recentUsers: (
      users.results as { id: number; username: string | null; created_at: string; email_verified_at: string | null }[]
    ).map((u) => ({
      id: u.id,
      username: u.username ?? "(none yet)",
      createdAt: u.created_at,
      emailVerified: Boolean(u.email_verified_at),
    })),
    recentCrawls: (
      crawls.results as { slug: string; name: string; created_at: string; is_public: number; username: string | null }[]
    ).map((r) => ({
      slug: r.slug,
      name: r.name,
      owner: r.username,
      createdAt: r.created_at,
      isPublic: r.is_public === 1,
    })),
    recentAdmin: (recent.results as Parameters<typeof toAudit>[0][]).map(toAudit),
    alerts,
  };
}

// ---------- pubs ----------

/** Public: published by an admin, open, and a drinking place. */
const LISTED = "status = 'active' AND published_at IS NOT NULL AND kind NOT IN ('club', 'other')";

/** GET /api/admin/venues?q=&status=all|listed|unlisted|hidden|closed|edited&kind=&authority=&page= */
export async function adminVenues(
  env: Env,
  params: URLSearchParams,
): Promise<{ venues: AdminVenueRow[]; total: number; nextPage: number | null }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  if (q) {
    where.push("(name LIKE ? ESCAPE '\\\\' OR postcode LIKE ? ESCAPE '\\\\' OR town LIKE ? ESCAPE '\\\\')");
    const like = `%${q.replace(/[\\\\%_]/g, (ch) => `\\\\${ch}`)}%`;
    binds.push(like, like, like);
  }
  const status = params.get("status") ?? "all";
  if (status === "listed") where.push(LISTED);
  else if (status === "unlisted")
    where.push(`status = 'active' AND NOT (${LISTED.replace("status = 'active' AND ", "")})`);
  else if (status === "hidden") where.push("status = 'hidden'");
  else if (status === "closed") where.push("status = 'closed'");
  else if (status === "edited") where.push("admin_locked = 1");
  else if (status === "new") where.push("status = 'active' AND verified IS NULL");
  else if (status === "matched") where.push("source = 'fsa_match'");
  else if (status === "overture") where.push("source = 'overture'");
  else if (status === "unchecked") where.push("status != 'closed' AND checked_at IS NULL");
  else if (status === "checked") where.push("checked_at IS NOT NULL");
  else if (status === "changed") where.push("checked_at IS NOT NULL AND fsa_changed_at > checked_at");
  const town = params.get("town");
  if (town && /^[a-z0-9-]{1,60}$/.test(town)) {
    where.push("town_slug = ?"); // closed ones too: the table can filter them
    binds.push(town);
  }
  const kind = params.get("kind");
  if (kind && ["pub", "bar", "taproom", "nightclub", "club", "other"].includes(kind)) {
    where.push("kind = ?");
    binds.push(kind);
  }
  const authority = Number(params.get("authority"));
  if (Number.isInteger(authority) && authority > 0) {
    where.push("fsa_authority_id = ?");
    binds.push(authority);
  }
  const sql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const p = page(params);
  // A whole town at once, for going through it pub by pub.
  const size = params.get("all") === "1" ? 1000 : PAGE;
  const [count, rows] = await env.DB.batch([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM venues ${sql}`).bind(...binds),
    env.DB.prepare(
      `SELECT slug, name, kind, extra_kinds, address, town, locality, postcode, local_authority, status, verified,
              admin_locked, google_place_id, source, checked_at, published_at, fsa_changed_at, hygiene_rating, reject_reason,
              (SELECT o.name FROM operators o WHERE o.id = venues.operator_id) AS operator_name
       FROM venues ${sql} ORDER BY ltrim(replace(lower(name), 'the ', ''), ' ') LIMIT ? OFFSET ?`,
    ).bind(...binds, size + 1, p * size),
  ]);
  const list = rows.results as {
    slug: string;
    name: string;
    kind: VenueKind;
    extra_kinds: string | null;
    address: string;
    town: string | null;
    locality: string | null;
    postcode: string | null;
    local_authority: string | null;
    status: string;
    fsa_changed_at: string | null;
    hygiene_rating: string | null;
    operator_name: string | null;
    reject_reason: string | null;
    verified: number | null;
    admin_locked: number;
    google_place_id: string | null;
    source: string;
    checked_at: string | null;
    published_at: string | null;
  }[];
  return {
    total: (count.results[0] as { n: number }).n,
    nextPage: list.length > size ? p + 1 : null,
    venues: list.slice(0, size).map((v) => ({
      slug: v.slug,
      name: v.name,
      kind: v.kind,
      extraKinds: (v.extra_kinds ?? "").split(",").filter((k): k is VenueKind => Boolean(k) && k !== v.kind),
      town: v.town,
      locality: v.locality,
      postcode: v.postcode,
      localAuthority: v.local_authority,
      status: v.status,
      listed: v.status === "active" && Boolean(v.published_at) && !["club", "other"].includes(v.kind),
      verified: v.verified,
      adminLocked: v.admin_locked === 1,
      googleLinked: Boolean(v.google_place_id),
      source: v.source,
      checkedAt: v.checked_at,
      publishedAt: v.published_at,
      address: formatVenueAddress({
        name: v.name,
        address: v.address,
        locality: v.locality,
        town: v.town,
        postcode: v.postcode,
        localAuthority: v.local_authority,
      }),
      operator: v.operator_name,
      hygieneRating: v.hygiene_rating,
      rejectReason: v.reject_reason,
      changedSinceChecked: Boolean(v.checked_at && v.fsa_changed_at && v.fsa_changed_at > v.checked_at),
    })),
  };
}

/** GET /api/admin/towns: every town with venues (listed or not), and how many have been checked. */
export async function adminTowns(
  env: Env,
): Promise<{ name: string; slug: string; total: number; listed: number; checked: number }[]> {
  const { results } = await env.DB.prepare(
    `SELECT MIN(town) AS name, town_slug AS slug, COUNT(*) AS total,
            SUM(CASE WHEN ${LISTED} THEN 1 ELSE 0 END) AS listed,
            SUM(CASE WHEN checked_at IS NOT NULL THEN 1 ELSE 0 END) AS checked
     FROM venues WHERE status != 'closed' AND town_slug IS NOT NULL AND town_slug != ''
     GROUP BY town_slug ORDER BY total DESC, name`,
  ).all<{ name: string; slug: string; total: number; listed: number; checked: number }>();
  return results;
}

/** POST /api/admin/venues/bulk { slugs, action: approve | hide | show } */
export async function bulkVenues(
  env: Env,
  admin: User,
  body: { slugs?: unknown; action?: unknown; reason?: unknown },
): Promise<{ changed: number }> {
  const slugs = Array.isArray(body.slugs)
    ? body.slugs.filter((s): s is string => typeof s === "string").slice(0, 200)
    : [];
  if (!slugs.length) throw new HttpError(400, "Choose some venues first");
  // The same choices as checking one pub: publish, keep hidden (checked, not public), unpublish.
  if (body.action === "publish" || body.action === "keep_hidden" || body.action === "unpublish") {
    const at = now();
    const set =
      body.action === "publish"
        ? "published_at = COALESCE(published_at, ?1), published_by = COALESCE(published_by, ?2), checked_at = ?1, checked_by = ?2"
        : body.action === "keep_hidden"
          ? "published_at = NULL, published_by = NULL, checked_at = ?1, checked_by = ?2"
          : "published_at = NULL, published_by = NULL";
    // Closed venues, and ones that aren't a pub/bar/taproom/nightclub, can't be published.
    const only = body.action === "publish" ? "AND status != 'closed' AND kind NOT IN ('club', 'other')" : "";
    let changed = 0;
    for (let i = 0; i < slugs.length; i += 90) {
      const chunk = slugs.slice(i, i + 90);
      const res = await env.DB.prepare(
        `UPDATE venues SET ${set}, updated_at = ?1 WHERE slug IN (${chunk.map((_, j) => `?${j + 3}`).join(",")}) ${only}`,
      )
        .bind(at, admin.id, ...chunk)
        .run();
      changed += res.meta.changes ?? 0;
    }
    if (body.action !== "unpublish") {
      for (const slug of slugs) await markReviewed(env, slug).run();
    }
    await forgetPlaceLists(null);
    await audit(env, admin, `venue.bulk_${body.action}`, "venue", null, { count: changed, slugs: slugs.slice(0, 20) });
    return { changed };
  }
  // Rejected ("not for Pint Route", with a reason), or back in the running.
  if (body.action === "reject" || body.action === "unreject") {
    const reason = (body as { reason?: unknown }).reason;
    if (body.action === "reject" && (typeof reason !== "string" || !(reason in REJECT_REASONS))) {
      throw new HttpError(400, "Choose a reason");
    }
    const at = now();
    let changed = 0;
    for (let i = 0; i < slugs.length; i += 80) {
      const chunk = slugs.slice(i, i + 80);
      const marks = chunk.map(() => "?").join(",");
      const res = await (
        body.action === "reject"
          ? env.DB.prepare(
              `UPDATE venues SET status = 'hidden', reject_reason = ?, published_at = NULL, published_by = NULL,
               checked_at = ?, checked_by = ?, fsa_gone_at = NULL, admin_locked = 1,
               edited_fields = ${addEdited(["status"])}, updated_at = ? WHERE slug IN (${marks})`,
            ).bind(reason, at, admin.id, at, ...chunk)
          : env.DB.prepare(
              `UPDATE venues SET status = 'active', reject_reason = NULL, admin_locked = 1,
               edited_fields = ${addEdited(["status"])}, updated_at = ? WHERE status = 'hidden' AND slug IN (${marks})`,
            ).bind(at, ...chunk)
      ).run();
      changed += res.meta.changes ?? 0;
    }
    await forgetPlaceLists(null);
    await audit(env, admin, `venue.bulk_${body.action}`, "venue", null, {
      count: changed,
      ...(body.action === "reject" ? { reason } : {}),
      slugs: slugs.slice(0, 20),
    });
    return { changed };
  }
  // Closed for good, or open again (the admin's decision: later FSA updates leave it alone).
  if (body.action === "close" || body.action === "reopen") {
    let changed = 0;
    for (let i = 0; i < slugs.length; i += 90) {
      const chunk = slugs.slice(i, i + 90);
      const res = await env.DB.prepare(
        `UPDATE venues SET status = ${body.action === "close" ? "'closed'" : "'active'"}, fsa_gone_at = NULL,
           admin_locked = 1, edited_fields = ${addEdited(["status"])}, updated_at = ?
         WHERE slug IN (${chunk.map(() => "?").join(",")})`,
      )
        .bind(now(), ...chunk)
        .run();
      changed += res.meta.changes ?? 0;
    }
    await forgetPlaceLists(null);
    await audit(env, admin, `venue.bulk_${body.action}`, "venue", null, { count: changed, slugs: slugs.slice(0, 20) });
    return { changed };
  }
  const set =
    body.action === "approve" || body.action === "show"
      ? "status = 'active', verified = 1, kind = CASE WHEN kind IN ('club', 'other') THEN 'pub' ELSE kind END"
      : body.action === "hide"
        ? "status = 'hidden'"
        : null;
  if (!set) throw new HttpError(400, "Unknown action");
  let changed = 0;
  for (let i = 0; i < slugs.length; i += 90) {
    const chunk = slugs.slice(i, i + 90);
    const res = await env.DB.prepare(
      `UPDATE venues SET ${set}, admin_locked = 1, edited_fields = ${addEdited(body.action === "hide" ? ["status"] : ["status", "kind"])},
         updated_at = ? WHERE slug IN (${chunk.map(() => "?").join(",")})`,
    )
      .bind(now(), ...chunk)
      .run();
    changed += res.meta.changes ?? 0;
  }
  await forgetPlaceLists(null);
  await audit(env, admin, `venue.bulk_${String(body.action)}`, "venue", null, {
    count: changed,
    slugs: slugs.slice(0, 20),
  });
  return { changed };
}

/** POST /api/admin/venues { name, kind, address, town, locality, postcode }: add a pub by hand. */
export async function adminAddVenue(env: Env, admin: User, body: Record<string, unknown>): Promise<{ slug: string }> {
  const { slug } = await createAdminVenue(env, body);
  await audit(env, admin, "venue.add", "venue", slug, { name: body.name, postcode: body.postcode });
  return { slug };
}

// ---------- users ----------

interface UserDbRow {
  id: number;
  email: string;
  display_name: string;
  username: string | null;
  created_at: string;
  email_verified_at: string | null;
  role: string | null;
  suspended_at: string | null;
  totp_enabled_at: string | null;
  crawl_count: number;
}

const toAdminUser = (r: UserDbRow): AdminUserRow => ({
  id: r.id,
  email: r.email,
  name: r.display_name,
  username: r.username,
  createdAt: r.created_at,
  emailVerified: Boolean(r.email_verified_at),
  role: r.role,
  suspended: Boolean(r.suspended_at),
  twoFactor: Boolean(r.totp_enabled_at),
  crawlCount: r.crawl_count,
});

const USER_SELECT = `SELECT u.id, u.email, u.display_name, u.username, u.created_at, u.email_verified_at, u.role,
  u.suspended_at, u.totp_enabled_at, (SELECT COUNT(*) FROM crawls c WHERE c.owner_id = u.id) AS crawl_count FROM users u`;

/** GET /api/admin/users?q=&filter=all|admins|suspended|unverified&page= */
export async function adminUsers(
  env: Env,
  params: URLSearchParams,
): Promise<{ users: AdminUserRow[]; total: number; nextPage: number | null }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  if (q) {
    where.push("(u.email LIKE ? OR u.username LIKE ? OR u.display_name LIKE ?)");
    const like = `%${q.replace(/[%_]/g, "")}%`;
    binds.push(like, like, like);
  }
  const filter = params.get("filter");
  if (filter === "admins") where.push("u.role = 'admin'");
  else if (filter === "suspended") where.push("u.suspended_at IS NOT NULL");
  else if (filter === "unverified") where.push("u.email_verified_at IS NULL");
  const sql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const p = page(params);
  const [count, rows] = await env.DB.batch([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM users u ${sql}`).bind(...binds),
    env.DB.prepare(`${USER_SELECT} ${sql} ORDER BY u.id DESC LIMIT ? OFFSET ?`).bind(...binds, PAGE + 1, p * PAGE),
  ]);
  const list = rows.results as UserDbRow[];
  return {
    total: (count.results[0] as { n: number }).n,
    nextPage: list.length > PAGE ? p + 1 : null,
    users: list.slice(0, PAGE).map(toAdminUser),
  };
}

/** GET /api/admin/users/:id */
export async function adminUser(env: Env, id: number): Promise<AdminUserDetail> {
  const row = await env.DB.prepare(`${USER_SELECT} WHERE u.id = ?`).bind(id).first<UserDbRow>();
  if (!row) throw new HttpError(404, "User not found");
  const [crawls, extra] = await env.DB.batch([
    env.DB.prepare(
      `SELECT c.slug, c.name, c.is_public, c.created_at, (SELECT COUNT(*) FROM stops s WHERE s.crawl_id = c.id) AS stops
       FROM crawls c WHERE c.owner_id = ? ORDER BY c.id DESC LIMIT 100`,
    ).bind(id),
    env.DB.prepare(
      "SELECT terms_version, (SELECT COUNT(*) FROM ratings WHERE user_id = ?) AS ratings FROM users WHERE id = ?",
    ).bind(id, id),
  ]);
  const e = extra.results[0] as { terms_version: string | null; ratings: number };
  return {
    ...toAdminUser(row),
    termsVersion: e.terms_version,
    ratingsGiven: e.ratings,
    crawls: (
      crawls.results as { slug: string; name: string; is_public: number; created_at: string; stops: number }[]
    ).map((c) => ({
      slug: c.slug,
      name: c.name,
      isPublic: c.is_public === 1,
      stopCount: c.stops,
      createdAt: c.created_at,
    })),
  };
}

/**
 * POST /api/admin/users/:id { action, username? }
 * actions: verify_email | suspend | unsuspend | make_admin | remove_admin | rename | logout_everywhere
 */
export async function adminUserAction(
  env: Env,
  admin: User,
  id: number,
  body: Record<string, unknown>,
): Promise<AdminUserDetail> {
  const action = String(body.action ?? "");
  const self = id === admin.id;
  if (self && ["suspend", "remove_admin"].includes(action))
    throw new HttpError(400, "You can't do that to your own account");
  if (action === "suspend" && (await isAdminRow(env, id))) throw new HttpError(400, "Remove their admin access first");
  let detail: Record<string, unknown> | undefined;
  switch (action) {
    case "verify_email":
      await env.DB.prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?")
        .bind(now(), id)
        .run();
      break;
    case "suspend":
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET suspended_at = ? WHERE id = ?").bind(now(), id),
        env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
        // Their public crawls leave the Community while suspended.
        env.DB.prepare("UPDATE crawls SET is_public = 0, published_at = NULL WHERE owner_id = ?").bind(id),
      ]);
      break;
    case "unsuspend":
      await env.DB.prepare("UPDATE users SET suspended_at = NULL WHERE id = ?").bind(id).run();
      break;
    case "make_admin":
      await env.DB.prepare("UPDATE users SET role = 'admin' WHERE id = ?").bind(id).run();
      break;
    case "remove_admin":
      await env.DB.prepare("UPDATE users SET role = NULL WHERE id = ?").bind(id).run();
      break;
    case "logout_everywhere":
      await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
      break;
    case "rename": {
      const name = typeof body.username === "string" ? body.username.trim().replace(/^@/, "") : "";
      const problem = usernameProblem(name);
      if (problem) throw new HttpError(400, problem);
      const taken = await env.DB.prepare("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE AND id != ?")
        .bind(name, id)
        .first();
      if (taken) throw new HttpError(409, "That username is taken");
      const before = await env.DB.prepare("SELECT username FROM users WHERE id = ?")
        .bind(id)
        .first<{ username: string }>();
      await env.DB.prepare("UPDATE users SET username = ? WHERE id = ?").bind(name, id).run();
      detail = { from: before?.username, to: name };
      break;
    }
    default:
      throw new HttpError(400, "Unknown action");
  }
  await audit(env, admin, `user.${action}`, "user", id, detail);
  return adminUser(env, id);
}

async function isAdminRow(env: Env, id: number): Promise<boolean> {
  const row = await env.DB.prepare("SELECT role FROM users WHERE id = ?").bind(id).first<{ role: string | null }>();
  return row?.role === "admin";
}

/** DELETE /api/admin/users/:id: deletes the account and everything in it. */
export async function adminDeleteUser(env: Env, admin: User, id: number): Promise<void> {
  if (id === admin.id) throw new HttpError(400, "Delete your own account from My account");
  if (await isAdminRow(env, id)) throw new HttpError(400, "Remove their admin access first");
  const row = await env.DB.prepare("SELECT username FROM users WHERE id = ?")
    .bind(id)
    .first<{ username: string | null }>();
  if (!row) throw new HttpError(404, "User not found");
  await deleteUserData(env, id);
  await audit(env, admin, "user.delete", "user", id, { username: row.username });
}

// ---------- crawls and reports ----------

/** GET /api/admin/crawls?q=&filter=all|public|reported&page= */
export async function adminCrawls(
  env: Env,
  params: URLSearchParams,
): Promise<{ crawls: AdminCrawlRow[]; total: number; nextPage: number | null }> {
  const where: string[] = [];
  const binds: unknown[] = [];
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  if (q) {
    where.push("(c.name LIKE ? OR c.slug = ? OR u.username LIKE ?)");
    binds.push(`%${q.replace(/[%_]/g, "")}%`, q, `%${q.replace(/[%_]/g, "")}%`);
  }
  const filter = params.get("filter");
  if (filter === "public") where.push("c.is_public = 1");
  else if (filter === "reported")
    where.push("EXISTS (SELECT 1 FROM reports r WHERE r.crawl_id = c.id AND r.status = 'open')");
  const sql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const p = page(params);
  const [count, rows] = await env.DB.batch([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM crawls c LEFT JOIN users u ON u.id = c.owner_id ${sql}`).bind(...binds),
    env.DB.prepare(
      `SELECT c.slug, c.name, c.owner_id, c.is_public, c.shared_views, c.created_at, u.username,
              (SELECT COUNT(*) FROM stops s WHERE s.crawl_id = c.id) AS stops,
              (SELECT COUNT(*) FROM ratings r WHERE r.crawl_id = c.id) AS ratings,
              (SELECT COUNT(*) FROM reports r WHERE r.crawl_id = c.id AND r.status = 'open') AS reports
       FROM crawls c LEFT JOIN users u ON u.id = c.owner_id ${sql}
       ORDER BY c.id DESC LIMIT ? OFFSET ?`,
    ).bind(...binds, PAGE + 1, p * PAGE),
  ]);
  const list = rows.results as {
    slug: string;
    name: string;
    owner_id: number | null;
    is_public: number;
    shared_views: number;
    created_at: string;
    username: string | null;
    stops: number;
    ratings: number;
    reports: number;
  }[];
  return {
    total: (count.results[0] as { n: number }).n,
    nextPage: list.length > PAGE ? p + 1 : null,
    crawls: list.slice(0, PAGE).map((c) => ({
      slug: c.slug,
      name: c.name,
      owner: c.username,
      ownerId: c.owner_id,
      isPublic: c.is_public === 1,
      stopCount: c.stops,
      ratingCount: c.ratings,
      sharedViews: c.shared_views,
      openReports: c.reports,
      createdAt: c.created_at,
    })),
  };
}

async function deleteCrawlById(env: Env, crawlId: number) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ratings WHERE crawl_id = ?").bind(crawlId),
    env.DB.prepare("UPDATE reports SET crawl_id = NULL WHERE crawl_id = ?").bind(crawlId),
    env.DB.prepare("DELETE FROM stops WHERE crawl_id = ?").bind(crawlId),
    env.DB.prepare("DELETE FROM crawls WHERE id = ?").bind(crawlId),
  ]);
}

/** POST /api/admin/crawls/:slug { action: unpublish | delete } */
export async function adminCrawlAction(env: Env, admin: User, slug: string, action: unknown): Promise<void> {
  const crawl = await env.DB.prepare("SELECT id, name FROM crawls WHERE slug = ?")
    .bind(slug)
    .first<{ id: number; name: string }>();
  if (!crawl) throw new HttpError(404, "Crawl not found");
  if (action === "unpublish") {
    await env.DB.prepare("UPDATE crawls SET is_public = 0, published_at = NULL WHERE id = ?").bind(crawl.id).run();
  } else if (action === "delete") {
    await deleteCrawlById(env, crawl.id);
  } else {
    throw new HttpError(400, "Unknown action");
  }
  await audit(env, admin, `crawl.${action}`, "crawl", slug, { name: crawl.name });
}

/** POST /api/crawls/:slug/report { reason, details? }: anyone can report a crawl they can see. */
export async function createReport(
  request: Request,
  env: Env,
  slug: string,
  body: Record<string, unknown>,
): Promise<void> {
  const reason = String(body.reason ?? "");
  if (!REPORT_REASONS[reason]) throw new HttpError(400, "Choose a reason");
  const details = typeof body.details === "string" ? body.details.trim().slice(0, 500) || null : null;
  await rateLimit(request, env, "report", slug);
  const crawl = await env.DB.prepare("SELECT id, name FROM crawls WHERE slug = ?")
    .bind(slug)
    .first<{ id: number; name: string }>();
  if (!crawl) throw new HttpError(404, "Crawl not found");
  const reporter = await getUser(request, env);
  await env.DB.prepare(
    "INSERT INTO reports (crawl_id, crawl_slug, crawl_name, reason, details, reporter_id) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(crawl.id, slug, crawl.name, reason, details, reporter?.id ?? null)
    .run();
}

/** GET /api/admin/reports?status=open|resolved */
export async function adminReports(env: Env, params: URLSearchParams): Promise<AdminReport[]> {
  const status = params.get("status") === "resolved" ? "resolved" : "open";
  const { results } = await env.DB.prepare(
    `SELECT r.*, c.is_public, c.id AS live_id, u.username AS reporter
     FROM reports r LEFT JOIN crawls c ON c.id = r.crawl_id LEFT JOIN users u ON u.id = r.reporter_id
     WHERE r.status = ? ORDER BY r.id ${status === "open" ? "ASC" : "DESC"} LIMIT 100`,
  )
    .bind(status)
    .all<{
      id: number;
      crawl_slug: string;
      crawl_name: string;
      reason: string;
      details: string | null;
      status: string;
      outcome: string | null;
      created_at: string;
      resolved_at: string | null;
      is_public: number | null;
      live_id: number | null;
      reporter: string | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    crawlSlug: r.crawl_slug,
    crawlName: r.crawl_name,
    crawlExists: r.live_id !== null,
    isPublic: r.is_public === 1,
    reason: r.reason,
    details: r.details,
    reporter: r.reporter,
    status: r.status,
    outcome: r.outcome,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
  }));
}

/** POST /api/admin/reports/:id { outcome: dismissed | unpublished | deleted }: resolves it (and acts on the crawl). */
export async function resolveReport(env: Env, admin: User, id: number, outcome: unknown): Promise<void> {
  if (!["dismissed", "unpublished", "deleted"].includes(String(outcome))) throw new HttpError(400, "Unknown outcome");
  const report = await env.DB.prepare("SELECT crawl_id, crawl_slug FROM reports WHERE id = ?")
    .bind(id)
    .first<{ crawl_id: number | null; crawl_slug: string }>();
  if (!report) throw new HttpError(404, "Report not found");
  if (report.crawl_id !== null && outcome === "unpublished") {
    await env.DB.prepare("UPDATE crawls SET is_public = 0, published_at = NULL WHERE id = ?")
      .bind(report.crawl_id)
      .run();
  }
  if (report.crawl_id !== null && outcome === "deleted") await deleteCrawlById(env, report.crawl_id);
  // Resolve every open report about the same crawl together.
  await env.DB.prepare(
    "UPDATE reports SET status = 'resolved', outcome = ?, resolved_by = ?, resolved_at = ? WHERE crawl_slug = ? AND status = 'open'",
  )
    .bind(String(outcome), admin.id, now(), report.crawl_slug)
    .run();
  await audit(env, admin, "report.resolve", "crawl", report.crawl_slug, { outcome });
}
