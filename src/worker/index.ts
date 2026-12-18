import { MAX_STOPS, MEETING_POINT_ID, type Bounds, type LatLng } from "../shared/types";
import {
  forgotPassword,
  getUser,
  login,
  loginTwoFactor,
  logout,
  register,
  requireUser,
  resendVerification,
  resetPassword,
  verifyEmail,
} from "./auth";
import {
  addStop,
  claimCrawls,
  listMyCrawls,
  createCrawl,
  deleteCrawl,
  getCrawl,
  getStopsForRoute,
  removeStop,
  updateCrawl,
  reorderStops,
  updateStop,
  copyCrawl,
  listCommunity,
  rateCrawl,
  setPublic,
} from "./crawls";
import {
  changeEmail,
  changePassword,
  deleteAccount,
  disableTwoFactor,
  enableTwoFactor,
  exportData,
  startTwoFactor,
  updateProfile,
} from "./account";
import {
  adminAddVenue,
  adminCrawlAction,
  adminCrawls,
  adminDeleteUser,
  adminReports,
  adminUser,
  adminUserAction,
  adminUsers,
  adminTowns,
  adminVenues,
  audit,
  bulkVenues,
  createReport,
  listAudit,
  overview,
  resolveReport,
} from "./admin";
import type { Env } from "./env";
import { openWalkingRoute } from "./walking";
import { markReviewed, markTownReviewed, resolveChanges, resolveGone, reviewQueue } from "./venueReview";
import { getPlace, getPlaceHours, isPlaceId, searchPlaces, suggestCities, walkingRoute } from "./google";
import { HttpError, json, readJson } from "./http";
import { getStats, isAdmin, requireAdmin } from "./stats";
import { getGoogleQuotas } from "./googleCloud";
import {
  addCandidate,
  type Box,
  discoverCell,
  discoveryPlan,
  dismissCandidate,
  finishDiscovery,
  listCandidates,
} from "./venueDiscovery";
import {
  adminUpdateVenue,
  areaVenues,
  getVenue,
  listAuthorities,
  listOperators,
  publishConfirmed,
  reviewVenue,
  listRegions,
  listTowns,
  searchVenues,
  venuesInBounds,
} from "./venues";
import { crawlPage } from "./sharePreview";
import { matchCandidates } from "./venueMatch";
import { addOvertureFinds, overtureMeta, scanOverture } from "./overture";
import {
  createVenueReport,
  listMergeCandidates,
  listVenueReports,
  refreshArea,
  resolveMerge,
  resolveVenueReport,
  scheduledUpkeep,
} from "./venueUpkeep";
import { coversForPlaces, deletePhoto, makeCover, servePhoto, uploadPhoto } from "./photos";
import { CLIENT_EVENTS, recordUsage } from "./usage";

const SLUG = "([a-z0-9]{6,32})";

function parseNear(url: URL): LatLng | null {
  const lat = url.searchParams.get("lat");
  const lng = url.searchParams.get("lng");
  if (lat === null || lng === null) return null;
  const near = { lat: Number(lat), lng: Number(lng) };
  if (!Number.isFinite(near.lat) || !Number.isFinite(near.lng) || Math.abs(near.lat) > 90 || Math.abs(near.lng) > 180) {
    throw new HttpError(400, "Invalid location");
  }
  return near;
}

/** "south,west,north,east" → Bounds */
function parseBounds(param: string | null): Bounds | null {
  if (!param) return null;
  const n = param.split(",").map(Number);
  const [s, w, no, e] = n;
  if (n.length !== 4 || !n.every(Number.isFinite) || Math.abs(s) > 90 || Math.abs(no) > 90 || s > no) {
    throw new HttpError(400, "Invalid bias");
  }
  if (Math.abs(w) > 180 || Math.abs(e) > 180) throw new HttpError(400, "Invalid bias");
  return { low: { lat: s, lng: w }, high: { lat: no, lng: e } };
}

async function handleApi(request: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method;
  let m: RegExpMatchArray | null;
  // Anonymous daily counts (see usage.ts); written after the response is sent.
  const track = (event: string, detail = "") => ctx.waitUntil(recordUsage(env, event, detail));

  // ---- Places (live from Google, short-lived cache) ----
  // Anything that may call Google is rate-limited per IP to protect the API bill.
  const googleBacked =
    path.startsWith("/api/places") ||
    path.startsWith("/api/venues") ||
    path === "/api/community" ||
    /^\/api\/crawls\/[a-z0-9]+\/(route|stops)$/.test(path);
  if (googleBacked && env.GOOGLE_LIMITER) {
    const ip = request.headers.get("CF-Connecting-IP") ?? "local";
    if (!(await env.GOOGLE_LIMITER.limit({ key: ip })).success) {
      throw new HttpError(429, "You're going a bit fast. Please wait a moment and try again.");
    }
  }
  if (path === "/api/places/search" && method === "GET") {
    const q = (url.searchParams.get("q") ?? "").slice(0, 120);
    const places = await searchPlaces(env, q, parseNear(url), parseBounds(url.searchParams.get("bias")));
    track(q ? "search" : "search_near_me");
    return json({ places });
  }
  if (path === "/api/places/cities" && method === "GET") {
    const q = (url.searchParams.get("q") ?? "").slice(0, 80);
    const country = (url.searchParams.get("country") ?? "").toUpperCase();
    const session = url.searchParams.get("session");
    const sessionToken = session && /^[A-Za-z0-9_-]{8,64}$/.test(session) ? session : null;
    return json({ cities: await suggestCities(env, q, country, sessionToken) });
  }
  if (path === "/api/places/hours" && method === "GET") {
    // Opening hours are Google's most expensive request, so they're asked for separately and only when shown.
    const ids = (url.searchParams.get("ids") ?? "").split(",").filter(Boolean);
    if (!ids.length || ids.length > MAX_STOPS || !ids.every(isPlaceId)) throw new HttpError(400, "Invalid ids");
    const purpose = url.searchParams.get("for");
    track("hours_requested", purpose === "venue" || purpose === "crawl" ? purpose : "other");
    const results = await Promise.allSettled(ids.map((id) => getPlaceHours(env, id)));
    const hours = Object.fromEntries(results.flatMap((r, i) => (r.status === "fulfilled" ? [[ids[i], r.value]] : [])));
    return json({ hours }, { headers: { "Cache-Control": "private, max-age=120" } });
  }
  if (path === "/api/places" && method === "GET") {
    const ids = (url.searchParams.get("ids") ?? "").split(",").filter(Boolean);
    if (ids.length > MAX_STOPS || !ids.every(isPlaceId)) throw new HttpError(400, "Invalid ids");
    const [results, covers] = await Promise.all([
      Promise.allSettled(ids.map((id) => getPlace(env, id))),
      coversForPlaces(env, ids),
    ]);
    const places = Object.fromEntries(
      results.flatMap((r, i) =>
        r.status === "fulfilled" ? [[ids[i], { ...r.value, photoUrl: covers.get(ids[i]) ?? null }]] : [],
      ),
    );
    return json({ places }, { headers: { "Cache-Control": "private, max-age=120" } });
  }

  // ---- Accounts ----
  if (path === "/api/auth/register" && method === "POST") {
    const res = await register(request, env, ctx, await readJson(request));
    track("signup");
    return res;
  }
  if (path === "/api/auth/login" && method === "POST") {
    try {
      const res = await login(request, env, await readJson(request));
      track("login");
      return res;
    } catch (err) {
      if (err instanceof HttpError && err.status === 401) track("login_failed");
      throw err;
    }
  }
  if (path === "/api/auth/login/2fa" && method === "POST") {
    const res = await loginTwoFactor(request, env, await readJson(request));
    track("login");
    return res;
  }
  if (path === "/api/auth/logout" && method === "POST") return logout(request, env);
  if (path === "/api/auth/me" && method === "GET") {
    const user = await getUser(request, env);
    return json({ user, isAdmin: isAdmin(user, env) });
  }
  if (path === "/api/auth/forgot" && method === "POST") {
    const res = await forgotPassword(request, env, ctx, await readJson(request));
    track("password_reset_requested");
    return res;
  }
  if (path === "/api/auth/verify" && method === "POST") {
    const res = await verifyEmail(env, await readJson(request));
    track("email_verified");
    return res;
  }
  if (path === "/api/auth/resend-verification" && method === "POST") {
    const res = await resendVerification(request, env, ctx);
    track("verification_resent");
    return res;
  }
  if (path === "/api/auth/reset" && method === "POST") {
    const res = await resetPassword(env, await readJson(request));
    track("password_reset_completed");
    return res;
  }
  if (path === "/api/me/crawls" && method === "GET") {
    const user = await requireUser(request, env);
    return json({ crawls: await listMyCrawls(env, user.id) });
  }
  if (path === "/api/me" && method === "PATCH") {
    const body = await readJson(request);
    const res = await updateProfile(request, env, body);
    if ("username" in body) track("username_changed");
    return res;
  }
  if (path === "/api/me/password" && method === "POST") {
    const res = await changePassword(request, env, ctx, await readJson(request));
    track("password_changed");
    return res;
  }
  if (path === "/api/me/email" && method === "POST") {
    const res = await changeEmail(request, env, ctx, await readJson(request));
    track("email_changed");
    return res;
  }
  if (path === "/api/me/export" && method === "GET") {
    track("data_exported");
    return exportData(request, env);
  }
  if (path === "/api/me/delete" && method === "POST") {
    const res = await deleteAccount(request, env, ctx, await readJson(request));
    track("account_deleted");
    return res;
  }
  if (path === "/api/me/2fa/setup" && method === "POST") return startTwoFactor(request, env, await readJson(request));
  if (path === "/api/me/2fa/enable" && method === "POST") {
    const res = await enableTwoFactor(request, env, await readJson(request));
    track("two_factor_enabled");
    return res;
  }
  if (path === "/api/me/2fa/disable" && method === "POST") {
    const res = await disableTwoFactor(request, env, await readJson(request));
    track("two_factor_disabled");
    return res;
  }
  // ---- Venue directory ----
  if (path === "/api/venues" && method === "GET") {
    track(url.searchParams.has("near") ? "venue_search_near_me" : "venue_search");
    return json(await searchVenues(env, url.searchParams), { headers: { "Cache-Control": "no-store" } });
  }
  if (path === "/api/venues/in" && method === "GET") {
    return json(await venuesInBounds(env, url.searchParams), { headers: { "Cache-Control": "no-store" } });
  }
  if (path === "/api/operators" && method === "GET") {
    return json({ operators: await listOperators(env) }, { headers: { "Cache-Control": "public, max-age=60" } });
  }
  if (path === "/api/venues/regions" && method === "GET") {
    return json({ regions: await listRegions(env) }, { headers: { "Cache-Control": "public, max-age=60" } });
  }
  if (path === "/api/venues/towns" && method === "GET") {
    const region = url.searchParams.get("region");
    return json(await listTowns(env, region && /^[a-z0-9-]{1,60}$/.test(region) ? region : null), {
      headers: { "Cache-Control": "public, max-age=60" },
    });
  }
  if ((m = path.match(/^\/api\/venues\/area\/([^/]{1,80})$/)) && method === "GET") {
    track("venue_area_viewed");
    return json(await areaVenues(env, m[1], url.searchParams), { headers: { "Cache-Control": "no-store" } });
  }
  if ((m = path.match(/^\/api\/venues\/([a-z0-9-]{1,100})\/report$/)) && method === "POST") {
    await createVenueReport(request, env, m[1], await readJson(request));
    track("venue_reported");
    return json({ ok: true }, { status: 201 });
  }
  if (path === "/api/admin/venues/merges" && method === "GET") {
    await requireAdmin(request, env);
    return json({ merges: await listMergeCandidates(env) });
  }
  if ((m = path.match(/^\/api\/admin\/venues\/merges\/(\d{1,12})$/)) && method === "POST") {
    const admin = await requireAdmin(request, env);
    return json(await resolveMerge(env, admin, Number(m[1]), (await readJson(request)).action));
  }
  if ((m = path.match(/^\/api\/venues\/([a-z0-9-]{1,100})$/)) && method === "GET") {
    track("venue_viewed");
    const viewer = await getUser(request, env);
    return json(await getVenue(env, m[1], isAdmin(viewer, env)), { headers: { "Cache-Control": "no-store" } });
  }
  if ((m = path.match(/^\/api\/admin\/venues\/([a-z0-9-]{1,100})$/)) && method === "PATCH") {
    const admin = await requireAdmin(request, env);
    const body = await readJson(request);
    const slug = await adminUpdateVenue(env, m[1], body);
    // The editor shows the FSA's version of each field, so editing counts as having seen it.
    await markReviewed(env, slug).run();
    await audit(env, admin, "venue.edit", "venue", slug, slug === m[1] ? body : { ...body, previousSlug: m[1] });
    return json(await getVenue(env, slug, true));
  }
  // ---- Admin: Google decides what's a pub ----
  if ((m = path.match(/^\/api\/admin\/venues\/([a-z0-9-]{1,100})\/review$/)) && method === "POST") {
    const admin = await requireAdmin(request, env);
    const body = await readJson(request);
    const action = body.action;
    await reviewVenue(env, admin.id, m[1], action, body.reason);
    if (action === "publish" || action === "keep_hidden") await markReviewed(env, m[1]).run();
    await audit(
      env,
      admin,
      `venue.${String(action)}`,
      "venue",
      m[1],
      body.reason ? { reason: body.reason } : undefined,
    );
    return json(await getVenue(env, m[1], true));
  }
  // ---- Admin: To review ----
  if (path === "/api/admin/review" && method === "GET") {
    await requireAdmin(request, env);
    return json(await reviewQueue(env));
  }
  if ((m = path.match(/^\/api\/admin\/review\/([a-z0-9-]{1,100})$/)) && method === "POST") {
    const admin = await requireAdmin(request, env);
    const result = await resolveChanges(env, m[1], await readJson(request));
    await audit(env, admin, "venue.review_changes", "venue", result.slug, {
      accepted: result.accepted,
      kept: result.kept,
      ...(result.slug === m[1] ? {} : { previousSlug: m[1] }),
    });
    return json(result);
  }
  if ((m = path.match(/^\/api\/admin\/review\/([a-z0-9-]{1,100})\/gone$/)) && method === "POST") {
    const admin = await requireAdmin(request, env);
    const action = (await readJson(request)).action;
    await resolveGone(env, m[1], action);
    await audit(env, admin, action === "close" ? "venue.close" : "venue.keep_open", "venue", m[1]);
    return json({ ok: true });
  }
  if ((m = path.match(/^\/api\/admin\/towns\/([a-z0-9-]{1,60})\/publish-confirmed$/)) && method === "POST") {
    const admin = await requireAdmin(request, env);
    const published = await publishConfirmed(env, admin.id, m[1]);
    await markTownReviewed(env, m[1]).run();
    await audit(env, admin, "town.publish_confirmed", "town", m[1], { published });
    return json({ published });
  }
  if ((m = path.match(/^\/api\/admin\/venues\/([a-z0-9-]{1,100})\/photos$/)) && method === "POST") {
    const admin = await requireAdmin(request, env);
    const photos = await uploadPhoto(request, env, admin, m[1]);
    await audit(env, admin, "venue.photo_add", "venue", m[1]);
    return json({ photos }, { status: 201 });
  }
  if ((m = path.match(/^\/api\/admin\/photos\/(\d{1,12})(\/cover)?$/))) {
    const admin = await requireAdmin(request, env);
    const id = Number(m[1]);
    if (method === "DELETE" && !m[2]) {
      const r = await deletePhoto(env, id);
      await audit(env, admin, "venue.photo_delete", "venue_id", r.venueId, { photo: id });
      return json({ photos: r.photos });
    }
    if (method === "POST" && m[2]) {
      const r = await makeCover(env, id);
      await audit(env, admin, "venue.photo_cover", "venue_id", r.venueId, { photo: id });
      return json({ photos: r.photos });
    }
  }
  if (path === "/api/admin/venues/discover/plan" && method === "GET") {
    await requireAdmin(request, env);
    return json(await discoveryPlan(env, Number(url.searchParams.get("authorityId"))));
  }
  if (path === "/api/admin/venues/discover/cell" && method === "POST") {
    await requireAdmin(request, env);
    const body = await readJson(request);
    const c = body.cell as Record<string, unknown> | undefined;
    const cell =
      c && ["south", "west", "north", "east"].every((k) => typeof c[k] === "number") ? (c as unknown as Box) : null;
    if (!cell) throw new HttpError(400, "Invalid cell");
    return json(await discoverCell(env, Number(body.authorityId), cell));
  }
  if (path === "/api/admin/venues/discover/finish" && method === "POST") {
    const admin = await requireAdmin(request, env);
    const body = await readJson(request);
    const result = await finishDiscovery(env, Number(body.authorityId), String(body.startedAt ?? ""));
    await audit(
      env,
      admin,
      "area.google_check",
      "area",
      Number(body.authorityId),
      result as unknown as Record<string, unknown>,
    );
    track("venues_discovered");
    return json(result);
  }
  if (path === "/api/admin/venues/candidates/match" && method === "POST") {
    const admin = await requireAdmin(request, env);
    const authorityId = Number((await readJson(request)).authorityId);
    if (!Number.isInteger(authorityId) || authorityId <= 0) throw new HttpError(400, "Invalid council area");
    const r = await matchCandidates(env, authorityId);
    if (r.added || r.linked)
      await audit(env, admin, "area.fsa_match", "area", authorityId, { added: r.added, linked: r.linked });
    return json(r);
  }
  if (path === "/api/admin/venues/overture" && method === "GET") {
    await requireAdmin(request, env);
    const meta = await overtureMeta(env);
    return json({ release: meta?.release ?? null, places: meta?.places ?? 0 });
  }
  if (path === "/api/admin/venues/overture/scan" && method === "POST") {
    await requireAdmin(request, env);
    const authorityId = Number((await readJson(request)).authorityId);
    if (!Number.isInteger(authorityId) || authorityId <= 0) throw new HttpError(400, "Invalid council area");
    return json(await scanOverture(env, authorityId));
  }
  if (path === "/api/admin/venues/overture/add" && method === "POST") {
    const admin = await requireAdmin(request, env);
    const body = await readJson(request);
    const authorityId = Number(body.authorityId);
    if (!Number.isInteger(authorityId) || authorityId <= 0) throw new HttpError(400, "Invalid council area");
    const r = await addOvertureFinds(env, authorityId, typeof body.release === "string" ? body.release : undefined);
    if (r.fromFsa || r.fromOverture || r.linked)
      await audit(env, admin, "area.overture", "area", authorityId, {
        fromFsa: r.fromFsa,
        fromOverture: r.fromOverture,
        linked: r.linked,
      });
    return json(r);
  }
  if (path === "/api/admin/venues/candidates" && method === "GET") {
    await requireAdmin(request, env);
    return json({ candidates: await listCandidates(env, Number(url.searchParams.get("authorityId"))) });
  }
  if ((m = path.match(/^\/api\/admin\/venues\/candidates\/([A-Za-z0-9_-]{10,400})$/))) {
    const admin = await requireAdmin(request, env);
    if (method === "POST") {
      const body = await readJson(request);
      const added = await addCandidate(env, m[1], body);
      await audit(env, admin, "venue.add_google_find", "venue", (added as { slug?: string }).slug ?? m[1], {
        name: body.name,
      });
      return json(added, { status: 201 });
    }
    if (method === "DELETE") {
      await dismissCandidate(env, m[1]);
      await audit(env, admin, "venue.dismiss_google_find", "place", m[1]);
      return json({ ok: true });
    }
  }
  if (path === "/api/admin/venues/authorities" && method === "GET") {
    await requireAdmin(request, env);
    return json({ authorities: await listAuthorities(env) });
  }
  if (path === "/api/admin/venues/import" && method === "POST") {
    const admin = await requireAdmin(request, env);
    const body = await readJson(request);
    const result = await refreshArea(env, Number(body.authorityId));
    await audit(
      env,
      admin,
      "area.import",
      "area",
      Number(body.authorityId),
      result as unknown as Record<string, unknown>,
    );
    track("venues_imported");
    return json(result);
  }
  if (path === "/api/community" && method === "GET") {
    return json(await listCommunity(env, url.searchParams), { headers: { "Cache-Control": "no-store" } });
  }
  if (path === "/api/me/claim" && method === "POST") {
    const user = await requireUser(request, env);
    return json({ claimed: await claimCrawls(env, user.id, await readJson(request)) });
  }

  // ---- Admin dashboard ----
  if (
    path.startsWith("/api/admin/") &&
    !path.startsWith("/api/admin/venues/") &&
    path !== "/api/admin/stats" &&
    path !== "/api/admin/google-quotas"
  ) {
    const res = await adminRoute(request, env, url, path, method);
    if (res) return res;
  }
  if ((m = path.match(new RegExp(`^/api/crawls/${SLUG}/report$`))) && method === "POST") {
    await createReport(request, env, m[1], await readJson(request));
    track("crawl_reported");
    return json({ ok: true }, { status: 201 });
  }

  // ---- Usage stats ----
  if (path === "/api/events" && method === "POST") {
    // Things only the browser sees (e.g. sharing). Unknown names are ignored.
    const body = await readJson(request);
    if (typeof body.event === "string" && CLIENT_EVENTS.has(body.event)) track(body.event);
    return new Response(null, { status: 204 });
  }
  if (path === "/api/admin/stats" && method === "GET") {
    await requireAdmin(request, env);
    const days = [7, 30, 90].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 30;
    return json(await getStats(env, days));
  }
  if (path === "/api/admin/google-quotas" && method === "GET") {
    await requireAdmin(request, env);
    return json(await getGoogleQuotas(env));
  }

  // ---- Crawls (D1) ----
  if (path === "/api/crawls" && method === "POST") {
    const body = await readJson(request);
    const creator = await getUser(request, env);
    if (creator && env.CREATE_LIMITER && !(await env.CREATE_LIMITER.limit({ key: String(creator.id) })).success) {
      throw new HttpError(429, "That's a lot of crawls! Please wait a minute before creating another.");
    }
    const created = await createCrawl(request, env, body);
    track("crawl_created", typeof body.countryCode === "string" ? body.countryCode.toUpperCase() : "");
    if (body.cityPlaceId) track("crawl_created_with_town");
    if (body.startsAt) track("crawl_created_with_start_time");
    if (await getUser(request, env)) track("crawl_created_logged_in");
    return json(created, { status: 201 });
  }
  if ((m = path.match(new RegExp(`^/api/crawls/${SLUG}$`)))) {
    const slug = m[1];
    if (method === "GET") {
      const crawl = await getCrawl(request, env, slug);
      if (!crawl.canEdit) {
        // Opened via a shared link by someone who can't edit it.
        track("shared_view");
        ctx.waitUntil(
          env.DB.prepare("UPDATE crawls SET shared_views = shared_views + 1 WHERE slug = ?")
            .bind(slug)
            .run()
            .catch(() => undefined),
        );
      }
      return json(crawl);
    }
    if (method === "PATCH") {
      const body = await readJson(request);
      await updateCrawl(request, env, slug, body);
      if ("name" in body) track("crawl_renamed");
      if ("countryCode" in body) track("crawl_area_changed");
      if ("meeting" in body || "meetPlaceId" in body) {
        const set = (body.meeting ?? body.meetPlaceId) as { venueSlug?: string } | null;
        track(set ? (set.venueSlug ? "meeting_point_pub" : "meeting_point_pin") : "meeting_point_removed");
      }
      if ("startsAt" in body) track(body.startsAt ? "start_time_set" : "start_time_cleared");
      return json(await getCrawl(request, env, slug));
    }
    if (method === "DELETE") {
      await deleteCrawl(request, env, slug);
      track("crawl_deleted");
      return json({ ok: true });
    }
  }
  if ((m = path.match(new RegExp(`^/api/crawls/${SLUG}/public$`))) && method === "PUT") {
    const body = await readJson(request);
    const { byAdmin, name } = await setPublic(request, env, m[1], body);
    if (byAdmin) await audit(env, byAdmin, "crawl.unpublish", "crawl", m[1], { name });
    track(body.isPublic ? "crawl_published" : "crawl_unpublished");
    return json(await getCrawl(request, env, m[1]));
  }
  if ((m = path.match(new RegExp(`^/api/crawls/${SLUG}/copy$`))) && method === "POST") {
    const copier = await getUser(request, env);
    if (copier && env.CREATE_LIMITER && !(await env.CREATE_LIMITER.limit({ key: String(copier.id) })).success) {
      throw new HttpError(429, "That's a lot of crawls! Please wait a minute before copying another.");
    }
    const created = await copyCrawl(request, env, m[1]);
    track("crawl_copied");
    return json(created, { status: 201 });
  }
  if ((m = path.match(new RegExp(`^/api/crawls/${SLUG}/rating$`))) && method === "PUT") {
    const rater = await getUser(request, env);
    if (rater && env.CREATE_LIMITER && !(await env.CREATE_LIMITER.limit({ key: `rate:${rater.id}` })).success) {
      throw new HttpError(429, "Please wait a minute before rating again.");
    }
    const rating = await rateCrawl(request, env, m[1], await readJson(request));
    track("crawl_rated");
    return json(rating);
  }
  if ((m = path.match(new RegExp(`^/api/crawls/${SLUG}/route$`))) && method === "GET") {
    const param = url.searchParams.get("stops");
    const order = param === null ? null : param.split(",").filter(Boolean).map(Number);
    if (order && (order.length > MAX_STOPS || !order.every(Number.isInteger)))
      throw new HttpError(400, "Invalid stops");
    // No browser caching: the route changes whenever stops change (the Worker
    // still caches Google's answer per place sequence).
    const { meeting, stops, ownMap } = await getStopsForRoute(env, m[1], order, request);
    // The walk starts at the meeting point, if there is one, unless the group is
    // already under way (?meet=0, when skipping pubs they've been to).
    const fromMeeting = meeting && stops.length && url.searchParams.get("meet") !== "0";
    const waypoints = [
      ...(fromMeeting ? [{ id: MEETING_POINT_ID, placeId: meeting.placeId, location: meeting.location }] : []),
      ...stops.map((s) => ({ id: s.id, placeId: s.placeId, location: s.venue?.location ?? null })),
    ];
    // Crawls made of our own pubs (and pins) get openrouteservice routes for our own map;
    // anything with a Google place uses Google's routes on Google's map.
    if (ownMap && waypoints.every((w) => w.location)) {
      return json(
        await openWalkingRoute(
          env,
          waypoints.map((w) => ({ id: w.id, location: w.location! })),
        ),
      );
    }
    return json(await walkingRoute(env, waypoints));
  }
  if ((m = path.match(new RegExp(`^/api/crawls/${SLUG}/stops$`))) && method === "POST") {
    const stop = await addStop(request, env, m[1], await readJson(request));
    track("stop_added");
    return json(stop, { status: 201 });
  }
  if ((m = path.match(new RegExp(`^/api/crawls/${SLUG}/stops/order$`))) && method === "PUT") {
    await reorderStops(request, env, m[1], await readJson(request));
    track("stops_reordered");
    return json(await getCrawl(request, env, m[1]));
  }
  if ((m = path.match(new RegExp(`^/api/crawls/${SLUG}/stops/(\\d+)$`)))) {
    const stopId = Number(m[2]);
    if (method === "PATCH") {
      const body = await readJson(request);
      const stop = await updateStop(request, env, m[1], stopId, body);
      if ("visitedOn" in body) track(body.visitedOn ? "stop_visited" : "stop_unvisited");
      if ("note" in body) track("note_saved");
      return json(stop);
    }
    if (method === "DELETE") {
      await removeStop(request, env, m[1], stopId);
      track("stop_removed");
      return json({ ok: true });
    }
  }

  throw new HttpError(404, "Not found");
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    // Shared crawl links: put the crawl's name into the link preview tags.
    const crawlPath = url.pathname.match(/^\/c\/([a-z0-9]{6,32})\/?$/);
    if (crawlPath && request.method === "GET") return crawlPage(request, env, crawlPath[1]);
    // Our venue photos, from R2.
    if (url.pathname.startsWith("/media/") && (request.method === "GET" || request.method === "HEAD")) {
      try {
        return await servePhoto(request, env, url.pathname.slice("/media/".length));
      } catch {
        return new Response("Not found", { status: 404 });
      }
    }
    // The Overture extract (public/data/overture) is for the Worker only (it lists unchecked places).
    if (url.pathname.startsWith("/data/")) return new Response("Not found", { status: 404 });
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await handleApi(request, env, ctx, url);
    } catch (err) {
      if (err instanceof HttpError) {
        return json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, { status: err.status });
      }
      console.error(err);
      return json({ error: "Something went wrong" }, { status: 500 });
    }
  },
  // Hourly (wrangler.jsonc "triggers"): re-imports one area whose FSA data is over 30 days old.
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(scheduledUpkeep(env));
  },
} satisfies ExportedHandler<Env>;

/** The /api/admin/* dashboard endpoints (everything except the venue import tools and stats). */
async function adminRoute(
  request: Request,
  env: Env,
  url: URL,
  path: string,
  method: string,
): Promise<Response | null> {
  const admin = await requireAdmin(request, env);
  const params = url.searchParams;
  let m: RegExpMatchArray | null;
  if (path === "/api/admin/overview" && method === "GET")
    return json(await overview(env), { headers: { "Cache-Control": "no-store" } });
  if (path === "/api/admin/audit" && method === "GET") return json(await listAudit(env, params));
  if (path === "/api/admin/pubs" && method === "GET") return json(await adminVenues(env, params));
  if (path === "/api/admin/towns" && method === "GET") return json({ towns: await adminTowns(env) });
  if (path === "/api/admin/pubs" && method === "POST")
    return json(await adminAddVenue(env, admin, await readJson(request)), { status: 201 });
  if (path === "/api/admin/pubs/bulk" && method === "POST")
    return json(await bulkVenues(env, admin, await readJson(request)));
  if (path === "/api/admin/users" && method === "GET") return json(await adminUsers(env, params));
  if ((m = path.match(/^\/api\/admin\/users\/(\d{1,12})$/))) {
    const id = Number(m[1]);
    if (method === "GET") return json(await adminUser(env, id));
    if (method === "POST") return json(await adminUserAction(env, admin, id, await readJson(request)));
    if (method === "DELETE") {
      await adminDeleteUser(env, admin, id);
      return json({ ok: true });
    }
  }
  if (path === "/api/admin/crawls" && method === "GET") return json(await adminCrawls(env, params));
  if ((m = path.match(new RegExp(`^/api/admin/crawls/${SLUG}$`))) && method === "POST") {
    await adminCrawlAction(env, admin, m[1], (await readJson(request)).action);
    return json({ ok: true });
  }
  if (path === "/api/admin/reports" && method === "GET") return json({ reports: await adminReports(env, params) });
  if (path === "/api/admin/venue-reports" && method === "GET")
    return json({ reports: await listVenueReports(env, params) });
  if ((m = path.match(/^\/api\/admin\/venue-reports\/(\d{1,12})$/)) && method === "POST") {
    await resolveVenueReport(env, admin, Number(m[1]), (await readJson(request)).outcome);
    return json({ ok: true });
  }
  if ((m = path.match(/^\/api\/admin\/reports\/(\d{1,12})$/)) && method === "POST") {
    await resolveReport(env, admin, Number(m[1]), (await readJson(request)).outcome);
    return json({ ok: true });
  }
  return null;
}
