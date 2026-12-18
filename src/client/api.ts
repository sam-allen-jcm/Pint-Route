import type {
  AdminCrawlRow,
  AdminOverview,
  AdminReport,
  AdminUserDetail,
  AdminUserRow,
  AdminVenueRow,
  AuditEntry,
  Crawl,
  CrawlRoute,
  Bounds,
  CitySuggestion,
  CommunityPage,
  CrawlRating,
  DiscoveryBox,
  FsaAuthority,
  GoogleCandidate,
  RegionSummary,
  TownsResult,
  VenueDetails,
  VenueMapResult,
  VenueSearchResult,
  VenuePhoto,
  VenueReport,
  MergeCandidate,
  Operator,
  CrawlSummary,
  CreatedCrawl,
  LatLng,
  PlaceDetails,
  PlaceHours,
  PlaceSummary,
  GoogleQuotaResponse,
  StatsResponse,
  Stop,
  User,
  MeetingInput,
  RejectReason,
  ReviewField,
  ReviewQueue,
} from "../shared/types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Machine-readable reason, e.g. "unverified". */
    public code?: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit & { editToken?: string | null } = {}): Promise<T> {
  const { editToken, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (rest.body) headers.set("Content-Type", "application/json");
  if (editToken) headers.set("X-Edit-Token", editToken);
  const res = await fetch(path, { ...rest, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`, data.code);
  return data as T;
}

export const api = {
  // ---- accounts (session cookie, sent automatically) ----
  me() {
    return request<{ user: User | null; isAdmin: boolean }>("/api/auth/me");
  },
  stats(days: number) {
    return request<StatsResponse>(`/api/admin/stats?days=${days}`);
  },
  googleQuotas() {
    return request<GoogleQuotaResponse>("/api/admin/google-quotas");
  },
  /** Anonymous usage count for something only the browser sees. Never blocks or throws. */
  trackEvent(event: "share_opened" | "share_link_shared" | "edit_link_copied" | "map_viewed" | "my_location_on") {
    fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event }),
      keepalive: true,
    }).catch(() => undefined);
  },
  register(name: string, email: string, password: string, username: string) {
    return request<{ user: User }>("/api/auth/register", {
      method: "POST",
      // The form won't submit until the age/terms box is ticked. A blank username gets one generated.
      body: JSON.stringify({ name, email, password, username: username.trim() || undefined, acceptTerms: true }),
    }).then((r) => r.user);
  },
  /** Either logs in (user) or, with two-step login on, returns a challenge for the code step. */
  login(email: string, password: string) {
    return request<{ user?: User; twoFactor?: boolean; challenge?: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  loginTwoFactor(challenge: string, code: string) {
    return request<{ user: User }>("/api/auth/login/2fa", {
      method: "POST",
      body: JSON.stringify({ challenge, code }),
    }).then((r) => r.user);
  },
  twoFactorSetup(password: string) {
    return request<{ secret: string; otpauth: string }>("/api/me/2fa/setup", {
      method: "POST",
      body: JSON.stringify({ password }),
    });
  },
  twoFactorEnable(code: string) {
    return request<{ recoveryCodes: string[] }>("/api/me/2fa/enable", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
  },
  twoFactorDisable(password: string, code: string) {
    return request<{ ok: true }>("/api/me/2fa/disable", { method: "POST", body: JSON.stringify({ password, code }) });
  },
  reportVenue(slug: string, reason: string, details: string) {
    return request<{ ok: true }>(`/api/venues/${slug}/report`, {
      method: "POST",
      body: JSON.stringify({ reason, details }),
    });
  },
  adminVenueReports(status: "open" | "resolved") {
    return request<{ reports: VenueReport[] }>(`/api/admin/venue-reports?status=${status}`).then((r) => r.reports);
  },
  adminResolveVenueReport(id: number, outcome: "dismissed" | "fixed" | "closed") {
    return request<{ ok: true }>(`/api/admin/venue-reports/${id}`, {
      method: "POST",
      body: JSON.stringify({ outcome }),
    });
  },
  adminMerges() {
    return request<{ merges: MergeCandidate[] }>("/api/admin/venues/merges").then((r) => r.merges);
  },
  adminResolveMerge(id: number, action: "merge" | "dismiss") {
    return request<{ slug: string | null }>(`/api/admin/venues/merges/${id}`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  },
  reportCrawl(slug: string, reason: string, details: string) {
    return request<{ ok: true }>(`/api/crawls/${slug}/report`, {
      method: "POST",
      body: JSON.stringify({ reason, details }),
    });
  },

  // ---- admin dashboard ----
  adminOverview() {
    return request<AdminOverview>("/api/admin/overview");
  },
  adminAudit(page = 0) {
    return request<{ entries: AuditEntry[]; nextPage: number | null }>(`/api/admin/audit?page=${page}`);
  },
  adminPubs(params: URLSearchParams) {
    return request<{ venues: AdminVenueRow[]; total: number; nextPage: number | null }>(`/api/admin/pubs?${params}`);
  },
  /** Admin → To review: FSA changes, pubs the FSA no longer lists, towns with unchecked pubs. */
  adminReview() {
    return request<ReviewQueue>("/api/admin/review");
  },
  /** Use the FSA's new value for `accept`, keep ours for `keep`. */
  adminResolveChanges(slug: string, accept: ReviewField[], keep: ReviewField[]) {
    return request<{ slug: string }>(`/api/admin/review/${slug}`, {
      method: "POST",
      body: JSON.stringify({ accept, keep }),
    });
  },
  adminResolveGone(slug: string, action: "close" | "keep_open") {
    return request<{ ok: true }>(`/api/admin/review/${slug}/gone`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  },
  adminTowns() {
    return request<{ towns: { name: string; slug: string; total: number; listed: number; checked: number }[] }>(
      "/api/admin/towns",
    ).then((r) => r.towns);
  },
  /** publish | keep_hidden | unpublish | uncheck; answers with the updated venue. */
  adminReviewVenue(
    slug: string,
    action: "publish" | "keep_hidden" | "unpublish" | "uncheck" | "reject" | "unreject",
    reason?: RejectReason,
  ) {
    return request<VenueDetails>(`/api/admin/venues/${slug}/review`, {
      method: "POST",
      body: JSON.stringify({ action, reason }),
    });
  },
  adminPublishConfirmed(townSlug: string) {
    return request<{ published: number }>(`/api/admin/towns/${townSlug}/publish-confirmed`, { method: "POST" });
  },
  adminAddPub(body: Record<string, string>) {
    return request<{ slug: string }>("/api/admin/pubs", { method: "POST", body: JSON.stringify(body) });
  },
  adminBulkPubs(
    slugs: string[],
    action:
      | "approve"
      | "hide"
      | "show"
      | "publish"
      | "keep_hidden"
      | "unpublish"
      | "close"
      | "reopen"
      | "reject"
      | "unreject",
    reason?: RejectReason,
  ) {
    return request<{ changed: number }>("/api/admin/pubs/bulk", {
      method: "POST",
      body: JSON.stringify({ slugs, action, reason }),
    });
  },
  adminUsers(params: URLSearchParams) {
    return request<{ users: AdminUserRow[]; total: number; nextPage: number | null }>(`/api/admin/users?${params}`);
  },
  adminUser(id: number) {
    return request<AdminUserDetail>(`/api/admin/users/${id}`);
  },
  adminUserAction(id: number, action: string, extra: Record<string, string> = {}) {
    return request<AdminUserDetail>(`/api/admin/users/${id}`, {
      method: "POST",
      body: JSON.stringify({ action, ...extra }),
    });
  },
  adminDeleteUser(id: number) {
    return request<{ ok: true }>(`/api/admin/users/${id}`, { method: "DELETE" });
  },
  adminCrawls(params: URLSearchParams) {
    return request<{ crawls: AdminCrawlRow[]; total: number; nextPage: number | null }>(`/api/admin/crawls?${params}`);
  },
  adminCrawlAction(slug: string, action: "unpublish" | "delete") {
    return request<{ ok: true }>(`/api/admin/crawls/${slug}`, { method: "POST", body: JSON.stringify({ action }) });
  },
  adminReports(status: "open" | "resolved") {
    return request<{ reports: AdminReport[] }>(`/api/admin/reports?status=${status}`).then((r) => r.reports);
  },
  adminResolveReport(id: number, outcome: "dismissed" | "unpublished" | "deleted") {
    return request<{ ok: true }>(`/api/admin/reports/${id}`, { method: "POST", body: JSON.stringify({ outcome }) });
  },
  forgotPassword(email: string) {
    return request<{ ok: true }>("/api/auth/forgot", { method: "POST", body: JSON.stringify({ email }) });
  },
  resetPassword(token: string, password: string) {
    return request<{ user: User | null; loginRequired?: boolean }>("/api/auth/reset", {
      method: "POST",
      body: JSON.stringify({ token, password }),
    }).then((r) => r.user);
  },
  verifyEmail(token: string) {
    return request<{ ok: true }>("/api/auth/verify", { method: "POST", body: JSON.stringify({ token }) });
  },
  resendVerification() {
    return request<{ ok: true; alreadyVerified?: boolean }>("/api/auth/resend-verification", { method: "POST" });
  },
  logout() {
    return request<{ ok: true }>("/api/auth/logout", { method: "POST" });
  },
  updateProfile(patch: { name?: string; username?: string }) {
    return request<{ user: User }>("/api/me", { method: "PATCH", body: JSON.stringify(patch) }).then((r) => r.user);
  },
  changePassword(currentPassword: string, newPassword: string) {
    return request<{ ok: true }>("/api/me/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
  changeEmail(password: string, email: string) {
    return request<{ user: User }>("/api/me/email", { method: "POST", body: JSON.stringify({ password, email }) }).then(
      (r) => r.user,
    );
  },
  async exportData(): Promise<Blob> {
    const res = await fetch("/api/me/export");
    if (!res.ok) throw new ApiError(res.status, "Couldn't download your data. Please try again.");
    return res.blob();
  },
  deleteAccount(password: string) {
    return request<{ ok: true }>("/api/me/delete", { method: "POST", body: JSON.stringify({ password }) });
  },
  /** Venue directory: by name/town/postcode (q) or near a point. Our own data, no Google calls. */
  searchVenues(opts: { q?: string; near?: LatLng | null; kind?: string; page?: number }) {
    const params = new URLSearchParams();
    if (opts.q) params.set("q", opts.q);
    if (opts.near) params.set("near", `${opts.near.lat.toFixed(4)},${opts.near.lng.toFixed(4)}`);
    if (opts.kind) params.set("kind", opts.kind);
    if (opts.page) params.set("page", String(opts.page));
    return request<VenueSearchResult>(`/api/venues?${params}`);
  },
  areaVenues(area: string, opts: { kind?: string; page?: number; all?: boolean } = {}) {
    const params = new URLSearchParams();
    if (opts.all) params.set("all", "1");
    if (opts.kind) params.set("kind", opts.kind);
    if (opts.page) params.set("page", String(opts.page));
    return request<VenueSearchResult>(`/api/venues/area/${encodeURIComponent(area)}?${params}`);
  },
  /** Venues on the visible part of a map. Rejects with code "zoom_in" when the map is too zoomed out. */
  venuesInBounds(b: { south: number; west: number; north: number; east: number }, kind = "") {
    const params = new URLSearchParams({ b: [b.south, b.west, b.north, b.east].map((n) => n.toFixed(4)).join(",") });
    if (kind) params.set("kind", kind);
    return request<VenueMapResult>(`/api/venues/in?${params}`);
  },
  venueRegions() {
    return request<{ regions: RegionSummary[] }>("/api/venues/regions").then((r) => r.regions);
  },
  /** Towns A–Z, everywhere or in one region (by its slug, e.g. "south-east"). */
  venueTowns(region?: string) {
    return request<TownsResult>(`/api/venues/towns${region ? `?region=${encodeURIComponent(region)}` : ""}`);
  },
  /** Admin: correct a venue (name, type, hidden). The correction survives re-imports. */
  adminUpdateVenue(slug: string, patch: Record<string, unknown>) {
    return request<VenueDetails>(`/api/admin/venues/${slug}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
  /** Admin: upload one photo (already resized and re-encoded by preparePhoto). */
  async uploadVenuePhoto(slug: string, photo: { large: Blob; small: Blob; width: number; height: number }) {
    const form = new FormData();
    form.append("large", photo.large, "large.jpg");
    form.append("small", photo.small, "small.jpg");
    form.append("width", String(photo.width));
    form.append("height", String(photo.height));
    const res = await fetch(`/api/admin/venues/${slug}/photos`, { method: "POST", body: form });
    const data = (await res.json().catch(() => ({}))) as { error?: string; photos?: VenuePhoto[] };
    if (!res.ok) throw new ApiError(res.status, data.error ?? `Upload failed (${res.status})`);
    return data.photos ?? [];
  },
  deleteVenuePhoto(id: number) {
    return request<{ photos: VenuePhoto[] }>(`/api/admin/photos/${id}`, { method: "DELETE" }).then((r) => r.photos);
  },
  makeCoverPhoto(id: number) {
    return request<{ photos: VenuePhoto[] }>(`/api/admin/photos/${id}/cover`, { method: "POST" }).then((r) => r.photos);
  },
  /** Opening hours from Google, only when they'll be shown (Google's most expensive request). */
  placeHours(ids: string[], purpose: "venue" | "crawl") {
    return request<{ hours: Record<string, PlaceHours> }>(
      `/api/places/hours?ids=${ids.map(encodeURIComponent).join(",")}&for=${purpose}`,
    ).then((r) => r.hours);
  },
  operators() {
    return request<{ operators: Operator[] }>("/api/operators").then((r) => r.operators);
  },
  getVenue(slug: string) {
    return request<VenueDetails>(`/api/venues/${slug}`);
  },
  fsaAuthorities() {
    return request<{ authorities: FsaAuthority[] }>("/api/admin/venues/authorities").then((r) => r.authorities);
  },
  discoveryPlan(authorityId: number) {
    return request<{ startedAt: string; cells: DiscoveryBox[] }>(
      `/api/admin/venues/discover/plan?authorityId=${authorityId}`,
    );
  },
  discoverCell(authorityId: number, cell: DiscoveryBox) {
    return request<{ found: number; matched: number; candidates: number; saturated: boolean }>(
      "/api/admin/venues/discover/cell",
      { method: "POST", body: JSON.stringify({ authorityId, cell }) },
    );
  },
  finishDiscovery(authorityId: number, startedAt: string) {
    return request<{ verified: number; hidden: number; candidates: number }>("/api/admin/venues/discover/finish", {
      method: "POST",
      body: JSON.stringify({ authorityId, startedAt }),
    });
  },
  /** Looks the next few Google finds up in the FSA's other categories; call until remaining is 0. */
  matchCandidates(authorityId: number) {
    return request<{
      checked: number;
      added: number;
      namesToCheck: number;
      linked: number;
      unmatched: number;
      remaining: number;
    }>("/api/admin/venues/candidates/match", { method: "POST", body: JSON.stringify({ authorityId }) });
  },
  /** Matches an area's Overture Maps places to our venues; the rest wait as finds. */
  overtureScan(authorityId: number) {
    return request<{ release: string; inArea: number; known: number; linked: number; finds: number }>(
      "/api/admin/venues/overture/scan",
      { method: "POST", body: JSON.stringify({ authorityId }) },
    );
  },
  /** Adds the next few Overture finds (hidden until published); call until remaining is 0. */
  overtureAdd(authorityId: number, release: string) {
    return request<{ checked: number; fromFsa: number; fromOverture: number; linked: number; remaining: number }>(
      "/api/admin/venues/overture/add",
      { method: "POST", body: JSON.stringify({ authorityId, release }) },
    );
  },
  googleCandidates(authorityId: number) {
    return request<{ candidates: GoogleCandidate[] }>(`/api/admin/venues/candidates?authorityId=${authorityId}`).then(
      (r) => r.candidates,
    );
  },
  addCandidate(placeId: string, name: string, postcode: string) {
    return request<{ slug: string }>(`/api/admin/venues/candidates/${placeId}`, {
      method: "POST",
      body: JSON.stringify({ name, postcode }),
    });
  },
  dismissCandidate(placeId: string) {
    return request<{ ok: true }>(`/api/admin/venues/candidates/${placeId}`, { method: "DELETE" });
  },
  importAuthority(authorityId: number) {
    return request<{
      name: string;
      fetched: number;
      added: number;
      updated: number;
      closed: number;
      total: number;
      possibleMerges: number;
    }>("/api/admin/venues/import", { method: "POST", body: JSON.stringify({ authorityId }) });
  },
  community(opts: { sort?: "top" | "new"; country?: string; q?: string; page?: number; limit?: number } = {}) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(opts)) if (v !== undefined && v !== "") params.set(k, String(v));
    return request<CommunityPage>(`/api/community?${params}`);
  },
  setPublic(slug: string, isPublic: boolean) {
    return request<Crawl>(`/api/crawls/${slug}/public`, { method: "PUT", body: JSON.stringify({ isPublic }) });
  },
  copyCrawl(slug: string) {
    return request<CreatedCrawl>(`/api/crawls/${slug}/copy`, { method: "POST" });
  },
  rateCrawl(slug: string, stars: number | null) {
    return request<CrawlRating>(`/api/crawls/${slug}/rating`, {
      method: "PUT",
      body: JSON.stringify({ stars }),
    });
  },
  myCrawls() {
    return request<{ crawls: CrawlSummary[] }>("/api/me/crawls").then((r) => r.crawls);
  },
  claimCrawls(crawls: { slug: string; editToken: string }[]) {
    return request<{ claimed: number }>("/api/me/claim", { method: "POST", body: JSON.stringify({ crawls }) });
  },

  searchPlaces(q: string, near: LatLng | null, bias: Bounds | null = null) {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (bias)
      params.set("bias", [bias.low.lat, bias.low.lng, bias.high.lat, bias.high.lng].map((n) => n.toFixed(4)).join(","));
    if (near) {
      params.set("lat", near.lat.toFixed(5));
      params.set("lng", near.lng.toFixed(5));
    }
    return request<{ places: PlaceSummary[] }>(`/api/places/search?${params}`).then((r) => r.places);
  },
  getPlaces(ids: string[]) {
    return request<{ places: Record<string, PlaceDetails> }>(
      `/api/places?ids=${ids.map(encodeURIComponent).join(",")}`,
    ).then((r) => r.places);
  },

  suggestCities(q: string, countryCode: string, sessionToken: string) {
    const params = new URLSearchParams({ q, country: countryCode, session: sessionToken });
    return request<{ cities: CitySuggestion[] }>(`/api/places/cities?${params}`).then((r) => r.cities);
  },
  createCrawl(
    name: string,
    where: {
      countryCode: string;
      cityPlaceId: string | null;
      sessionToken: string | null;
      startsAt: string | null;
      /** Omit to use the default (45 minutes). */
      minutesPerStop?: number;
    },
  ) {
    return request<CreatedCrawl>("/api/crawls", { method: "POST", body: JSON.stringify({ name, ...where }) });
  },
  getCrawl(slug: string, editToken: string | null) {
    return request<Crawl>(`/api/crawls/${slug}`, { editToken });
  },
  /** Any kind of place (for meeting points). */

  /** Any combination of crawl settings (meeting point, start time, …). */
  patchCrawl(
    slug: string,
    patch: { meeting?: MeetingInput | null; startsAt?: string | null },
    editToken: string | null,
  ) {
    return request<Crawl>(`/api/crawls/${slug}`, { method: "PATCH", body: JSON.stringify(patch), editToken });
  },
  updateSchedule(
    slug: string,
    schedule: { startsAt: string | null; minutesPerStop: number | null },
    editToken: string | null,
  ) {
    return request<Crawl>(`/api/crawls/${slug}`, { method: "PATCH", body: JSON.stringify(schedule), editToken });
  },
  updateCrawlArea(
    slug: string,
    where: { countryCode: string; cityPlaceId: string | null; sessionToken: string | null },
    editToken: string | null,
  ) {
    return request<Crawl>(`/api/crawls/${slug}`, { method: "PATCH", body: JSON.stringify(where), editToken });
  },
  renameCrawl(slug: string, name: string, editToken: string | null) {
    return request<Crawl>(`/api/crawls/${slug}`, { method: "PATCH", body: JSON.stringify({ name }), editToken });
  },
  deleteCrawl(slug: string, editToken: string | null) {
    return request<{ ok: true }>(`/api/crawls/${slug}`, { method: "DELETE", editToken });
  },
  /** Walking route through these stops, in this order (from the meeting point unless fromMeeting is false). */
  getRoute(slug: string, stopIds: number[], fromMeeting = true) {
    return request<CrawlRoute>(`/api/crawls/${slug}/route?stops=${stopIds.join(",")}${fromMeeting ? "" : "&meet=0"}`);
  },
  /** Adds one of our pubs ({ venueSlug }) or a Google place ({ placeId }). */
  addStop(slug: string, what: { venueSlug: string } | { placeId: string }, editToken: string | null) {
    return request<Stop>(`/api/crawls/${slug}/stops`, { method: "POST", body: JSON.stringify(what), editToken });
  },
  reorderStops(slug: string, stopIds: number[], editToken: string | null) {
    return request<Crawl>(`/api/crawls/${slug}/stops/order`, {
      method: "PUT",
      body: JSON.stringify({ stopIds }),
      editToken,
    });
  },
  updateStop(
    slug: string,
    stopId: number,
    patch: { visitedOn?: string | null; note?: string | null },
    editToken: string | null,
  ) {
    return request<Stop>(`/api/crawls/${slug}/stops/${stopId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
      editToken,
    });
  },
  removeStop(slug: string, stopId: number, editToken: string | null) {
    return request<{ ok: true }>(`/api/crawls/${slug}/stops/${stopId}`, { method: "DELETE", editToken });
  },
};
