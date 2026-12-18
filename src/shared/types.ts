import type { OpeningHours } from "./hours";

// Types shared by the Worker API and the React client.

export type BusinessStatus =
  | "OPERATIONAL"
  | "CLOSED_TEMPORARILY"
  | "CLOSED_PERMANENTLY"
  | "BUSINESS_STATUS_UNSPECIFIED";

export interface LatLng {
  lat: number;
  lng: number;
}

/** A search result, fetched live from Places (never stored). */
export interface PlaceSummary {
  id: string;
  name: string;
  address: string;
  location: LatLng | null;
  businessStatus: BusinessStatus;
  typeLabel: string | null;
}

/**
 * Opening hours from Google. Fetched separately, and only when they're needed, because asking
 * Google for hours puts a request in its most expensive price tier.
 */
export interface PlaceHours {
  openNow: boolean | null;
  /** Today's opening hours line, e.g. "Monday: 11:00 AM – 11:00 PM" */
  todayHours: string | null;
  weekdayHours: string[];
  /** Structured opening hours, to check a future arrival time. */
  hours: OpeningHours | null;
}

/** Live place details, fetched from Places with short-lived caching only. */
export interface PlaceDetails extends PlaceSummary, PlaceHours {
  googleMapsUri: string | null;
  /** False until the hours have been fetched (GET /api/places/hours); until then the hours fields are empty. */
  hoursLoaded: boolean;
  /** Our own cover photo (thumbnail URL) when the place is a venue we've photographed. Never Google's. */
  photoUrl: string | null;
}

/** One of our own venue photos (served from R2 at /media/…). */
export interface VenuePhoto {
  id: number;
  url: string;
  thumb: string;
  width: number;
  height: number;
}

export interface Bounds {
  low: LatLng; // south-west
  high: LatLng; // north-east
}

/** The town/city (or country) a crawl is in, resolved live from Places. */
export interface Area {
  placeId: string;
  /** e.g. "Leeds, UK" or "United Kingdom" */
  name: string;
  center: LatLng;
  viewport: Bounds | null;
  /** True for a whole country (no town/city picked). */
  isCountry: boolean;
}

/**
 * Where the group meets before the first stop: one of our pubs, a pin dropped on the map and named
 * by the crawl's editor, or (older crawls) any Google place.
 */
export interface MeetingPoint {
  kind: "venue" | "pin" | "google";
  /** Google Place ID: Google meeting points, and venues we've linked to Google. */
  placeId: string | null;
  /** Our venue's address, for kind "venue". */
  venueSlug: string | null;
  name: string;
  address: string;
  location: LatLng | null;
  googleMapsUri: string | null;
}

/** PATCH /api/crawls/:slug { meeting }: set the meeting point to one of our pubs or a named pin. */
export type MeetingInput = { venueSlug: string } | { name: string; location: LatLng };

/** One of our venues on a crawl (our data: no Google call needed to show it). */
export interface StopVenue {
  slug: string;
  name: string;
  address: string;
  location: LatLng | null;
  /** Closed for good (or hidden by an admin). */
  closed: boolean;
  /** Our own cover photo (thumbnail URL), if we have one. */
  photoUrl: string | null;
}

/** RouteLeg.fromStopId for the leg from the meeting point to the first stop. */
export const MEETING_POINT_ID = 0;

/** A town/city suggestion while typing. */
export interface CitySuggestion {
  placeId: string;
  name: string;
  detail: string | null;
}

export interface Stop {
  id: number;
  /** Google Place ID, when the stop is (or is linked to) a Google place. */
  placeId: string | null;
  /** Our venue, when the stop is one of our published pubs. Its details then come from us, not Google. */
  venue: StopVenue | null;
  position: number;
  visitedOn: string | null;
  note: string | null;
}

export interface User {
  id: number;
  email: string;
  name: string;
  /** Public name, shown on crawls the user makes public. */
  username: string;
  /** False until the emailed verification link is used; shared links stay off until then. */
  emailVerified: boolean;
  /** "admin" for the Pint Route team (in the database), otherwise null. */
  role: string | null;
  /** Two-step login (authenticator app) is switched on. */
  twoFactor: boolean;
}

/** Star ratings on a public crawl. */
export interface RatingSummary {
  /** Average stars (1–5), or null with no ratings yet. */
  average: number | null;
  count: number;
}

/** Ratings as shown on a crawl's own page. */
export interface CrawlRating extends RatingSummary {
  /** The logged-in user's own stars, if they've rated it. */
  mine: number | null;
  /** The creator's own stars, if they've rated their crawl (it counts in the average). */
  byOwner: number | null;
}

/** A public crawl as listed in the Community area. */
export interface CommunityCrawl {
  slug: string;
  name: string;
  /** Creator's public username. */
  author: string;
  countryCode: string | null;
  /** Town or city name (fetched live from Google), if one was chosen. */
  areaName: string | null;
  stopCount: number;
  rating: RatingSummary;
  copyCount: number;
  publishedAt: string;
}

export interface CommunityPage {
  crawls: CommunityCrawl[];
  /** Pass back as ?page= for more. Null when there are no more. */
  nextPage: number | null;
}

/** Minimum pubs before a crawl can be made public. */
export const MIN_PUBLIC_STOPS = 2;

/** A crawl in the logged-in user's account list. */
export interface CrawlSummary {
  slug: string;
  name: string;
  stopCount: number;
  visitedCount: number;
  updatedAt: string;
  isPublic: boolean;
  rating: RatingSummary;
}

export interface Crawl {
  slug: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  stops: Stop[];
  /** True when the request carried a valid edit token or comes from the owner. */
  canEdit: boolean;
  /** True when the crawl belongs to the logged-in user. */
  isOwner: boolean;
  /** False while the owner hasn't verified their email: the share link doesn't work yet. */
  ownerVerified: boolean;
  /** True when the request's X-Edit-Token is this crawl's edit token. */
  hasValidToken: boolean;
  /** Listed in the Community area. Viewers who can't edit don't see notes or ticked-off dates. */
  isPublic: boolean;
  /** Creator's public username, for public crawls only. */
  author: string | null;
  /** Ratings (public crawls). */
  rating: CrawlRating;
  copyCount: number;
  /** ISO country code chosen when the crawl was created (null for older crawls). */
  countryCode: string | null;
  area: Area | null;
  meetingPoint: MeetingPoint | null;
  /** Local start date/time "YYYY-MM-DDTHH:MM", or null if not set. */
  startsAt: string | null;
  /**
   * Minutes spent at each stop. When set (with a start time), each stop shows an
   * estimated arrival; when null, stops show their opening hours for the day.
   */
  minutesPerStop: number | null;
}

export interface CreatedCrawl {
  slug: string;
  editToken: string;
}

export interface RouteLeg {
  /** MEETING_POINT_ID (0) for the leg from the meeting point. */
  fromStopId: number;
  toStopId: number;
  distanceMeters: number;
  durationSeconds: number;
  /** Encoded polyline (Google's format, also used by openrouteservice) */
  polyline: string | null;
  /**
   * True when the stops are so close that the route (which sticks to
   * official crossings) was replaced by the direct way across.
   */
  direct: boolean;
  /** True when no walking route could be found and this is a straight-line estimate. */
  estimate?: boolean;
}

export interface CrawlRoute {
  /**
   * Where the route came from. Google's routes may only be shown on Google's map; openrouteservice
   * (OpenStreetMap) routes and estimates are drawn on our own map.
   */
  source: "google" | "openrouteservice" | "estimate";
  legs: RouteLeg[];
  distanceMeters: number;
  durationSeconds: number;
}

export interface StatsResponse {
  /** YYYY-MM-DD, oldest first */
  days: string[];
  totals: { users: number; crawls: number; stops: number; visited: number; shared: number };
  /** Daily counts per event, aligned with `days`. */
  series: Record<string, number[]>;
  /** Google calls Pint Route made (cache misses only), by price tier, today and over the period. */
  googleCalls: { type: string; today: number; total: number }[];
  /** Requests for opening hours by where they came from ("venue" page or "crawl"), including cached ones. */
  hoursRequests: { type: string; today: number; total: number }[];
  /** What happened to crawls created in the period. */
  funnel: { created: number; withStop: number; withTwo: number; shared: number; visited: number };
  countries: { code: string; count: number }[];
  areas: { name: string; count: number }[];
}

/** Today's Google Maps Platform usage and daily limits, read live from Google Cloud Monitoring. */
export interface GoogleQuotaResponse {
  /** False until the GOOGLE_CLOUD_SA_KEY secret is added. */
  configured: boolean;
  /** Set when Google Cloud couldn't be read (permissions, API not enabled, …). */
  error?: string;
  projectId?: string;
  /** Google's day starts at midnight Pacific Time: this is that moment, as an ISO timestamp. */
  dayStart?: string;
  /** Daily limits, with how much of each has been used today. limit null = unlimited. */
  limits: { service: string; quota: string; limitName: string; limit: number | null; usedToday: number }[];
  /** Requests made today, per API method (including the browser's map loads). */
  requests: { service: string; method: string; count: number; errors: number }[];
}

// ---------- Venue directory ----------

/** "other": licensed but not a pub or bar (gyms, halls, caterers…); hidden unless asked for. */
export type VenueKind = "pub" | "bar" | "taproom" | "nightclub" | "club" | "other";

/** A venue in a list (our own data only; no Google calls). */
export interface VenueSummary {
  slug: string;
  name: string;
  kind: VenueKind;
  /** Other types it also is, e.g. a pub that's also a bar (never includes `kind`). */
  extraKinds: VenueKind[];
  /** Postal town or city, e.g. "Newbury". */
  town: string | null;
  /** For links to the town's page, e.g. "newbury". */
  townSlug: string | null;
  /** Village or district, e.g. "Chieveley". */
  locality: string | null;
  postcode: string | null;
  location: LatLng | null;
  /** From the searcher, when searching near a location. */
  distanceMeters: number | null;
  /** Town lists only: how many crawls it's on (for "Most popular"). */
  crawlCount?: number;
  /** Search results only: the old name that matched, e.g. "The Catherine Wheel". */
  formerName?: string;
  /** Town lists only: who runs it, when known. */
  operator?: { name: string; kind: "pub_company" | "brewery" | "independent" } | null;
}

/** Who runs a venue. */
export interface Operator {
  id: number;
  name: string;
  slug: string;
  kind: "pub_company" | "brewery" | "independent";
}

export interface VenueSearchResult {
  venues: VenueSummary[];
  /** Pass back as ?page= for more. Null when there are no more. */
  nextPage: number | null;
  /** For area pages: the area's display name, e.g. "Reading" or "RG1". */
  areaName?: string | null;
  /** For area pages: how many venues the area has in total. */
  total?: number;
  /** For area pages: a council area its venues are in (FSA name), for the county breadcrumb. */
  council?: string | null;
  /** For area pages: the box around the area's venues, to fit a map to. */
  bounds?: Bounds | null;
}

/** Venues inside a map's visible area. */
export interface VenueMapResult {
  venues: VenueSummary[];
  /** True when there were more than we send; zoom in to see them all. */
  truncated: boolean;
}

/** A venue's profile page. */
export interface VenueDetails extends Omit<VenueSummary, "distanceMeters"> {
  address: string;
  outcode: string | null;
  localAuthority: string | null;
  /** Where its name and address come from, for the credit line: the FSA, Overture Maps, or typed by our team. */
  dataSource: "fsa" | "overture" | "admin";
  /** Food hygiene rating from the Food Standards Agency (Open Government Licence). */
  hygiene: {
    rating: string;
    /** Inspection date. */
    date: string | null;
    /** When we last refreshed this venue from the FSA's data (it can be up to about a month old). */
    checked: string | null;
    url: string;
  } | null;
  /** Our own photos, cover first. */
  photos: VenuePhoto[];
  /** Names it has had before, newest first. */
  previousNames: string[];
  /** Pub company, brewery or independent, when known. */
  operator: Operator | null;
  /** Admins only. */
  admin?: VenueAdminInfo;
  /** For the "More pubs in <town>" link. */
  townSlug: string | null;
  region: string | null;
  /** Admins only see these as true: hidden from the directory, or corrected by hand. */
  hidden: boolean;
  adminLocked: boolean;
  /** Shown to the public (confirmed by Google or approved by an admin). */
  listed: boolean;
  /** Google Place ID, needed to add the venue to a crawl. */
  placeId: string | null;
  /** Public crawls that include this venue. */
  publicCrawls: { slug: string; name: string; author: string }[];
}

export interface RegionSummary {
  name: string;
  slug: string;
  /** Pubs, bars, taprooms and nightclubs (not clubs). */
  count: number;
  towns: number;
}

export interface TownSummary {
  name: string;
  slug: string;
  count: number;
  /** The council most of its venues are in, for grouping. */
  council: string | null;
}

export interface TownsResult {
  /** Set when the list is for one region. */
  region: RegionSummary | null;
  towns: TownSummary[];
}

/** Admin: a council area in the Food Standards Agency data, and our import status. */
export interface FsaAuthority {
  id: number;
  name: string;
  /** e.g. "South East", "Wales" (from the FSA). */
  region: string | null;
  importedAt: string | null;
  venueCount: number;
  /** When Google last checked which of the area's venues are pubs. */
  discoveredAt: string | null;
  /** Google finds with no FSA record, waiting for an admin. */
  candidates: number;
  /** When pubs and bars from Overture Maps were last added (null: never). */
  overtureAt: string | null;
}

export interface DiscoveryBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface GoogleCandidate {
  placeId: string;
  kind: string;
  /** Google's live details, to check the find (never stored). */
  place: PlaceDetails | null;
}

export const MAX_STOPS = 25;

// ---------- Admin dashboard ----------

export interface AuditEntry {
  id: number;
  adminName: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  detail: string | null;
  createdAt: string;
}

export interface AdminOverview {
  users: { total: number; today: number; week: number; unverified: number; suspended: number; admins: number };
  crawls: { total: number; week: number; public: number; ratings: number };
  venues: { listed: number; notListed: number; hidden: number; edited: number };
  areas: { imported: number; checked: number; finds: number };
  reports: { open: number };
  recentUsers: { id: number; username: string; createdAt: string; emailVerified: boolean }[];
  recentCrawls: { slug: string; name: string; owner: string | null; createdAt: string; isPublic: boolean }[];
  recentAdmin: AuditEntry[];
  /** Things needing attention, most important first. */
  alerts: { level: "warn" | "info"; text: string; link: string }[];
}

export interface AdminVenueRow {
  checkedAt: string | null;
  slug: string;
  name: string;
  kind: VenueKind;
  extraKinds: VenueKind[];
  town: string | null;
  locality: string | null;
  postcode: string | null;
  localAuthority: string | null;
  status: string;
  /** Shown to the public. */
  listed: boolean;
  verified: number | null;
  adminLocked: boolean;
  googleLinked: boolean;
  source: string;
  publishedAt: string | null;
  /** Tidied display address (street, village, town, postcode). */
  address: string;
  /** Pub company, brewery or independent. */
  operator: string | null;
  hygieneRating: string | null;
  /** The FSA changed it after it was checked. */
  changedSinceChecked: boolean;
  /** Set when an admin rejected it (status "hidden"): one of REJECT_REASONS, or null. */
  rejectReason: string | null;
}

export interface AdminUserRow {
  id: number;
  email: string;
  name: string;
  username: string | null;
  createdAt: string;
  emailVerified: boolean;
  role: string | null;
  suspended: boolean;
  twoFactor: boolean;
  crawlCount: number;
}

export interface AdminUserDetail extends AdminUserRow {
  termsVersion: string | null;
  crawls: { slug: string; name: string; isPublic: boolean; stopCount: number; createdAt: string }[];
  ratingsGiven: number;
}

export interface AdminCrawlRow {
  slug: string;
  name: string;
  owner: string | null;
  ownerId: number | null;
  isPublic: boolean;
  stopCount: number;
  ratingCount: number;
  sharedViews: number;
  openReports: number;
  createdAt: string;
}

export interface AdminReport {
  id: number;
  crawlSlug: string;
  crawlName: string;
  /** False if the crawl has since been deleted. */
  crawlExists: boolean;
  isPublic: boolean;
  reason: string;
  details: string | null;
  reporter: string | null;
  status: string;
  outcome: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export const REPORT_REASONS: Record<string, string> = {
  spam: "Spam or advertising",
  offensive: "Offensive or abusive",
  personal_info: "Someone's personal information",
  wrong_info: "Wrong or misleading",
  other: "Something else",
};

/** "Closed or changed?" on a pub page. */
export const VENUE_REPORT_REASONS: Record<string, string> = {
  closed: "It's closed down",
  renamed: "It has a new name or owner",
  wrong_details: "Address or details are wrong",
  not_a_pub: "It isn't a pub or bar",
  other: "Something else",
};

export interface VenueReport {
  id: number;
  venueSlug: string;
  venueName: string;
  /** active | closed | hidden, or null if the venue has since been removed. */
  venueStatus: string | null;
  reason: string;
  details: string | null;
  reporter: string | null;
  outcome: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** A venue that closed and a new FSA record at the same place: maybe a rename or takeover. */
export interface MergeCandidate {
  id: number;
  /** Metres apart, when both have a location. */
  distance: number | null;
  old: { slug: string; name: string; address: string; status: string; since: string };
  new: { slug: string; name: string; address: string; status: string; since: string };
}

/** Admins only: where a venue's details came from, for the pub editor. */
export interface VenueAdminInfo {
  /** active | hidden | closed */
  status: string;
  /** fsa (FSA pub list) | fsa_match (FSA, another category) | admin (added by hand) */
  source: string;
  /** 1 = listed by Google or an admin, 0 = Google didn't confirm it, null = not checked yet */
  verified: number | null;
  googleLinked: boolean;
  /** Fields an admin has changed: these are kept when the FSA data is updated. */
  edited: ("name" | "kind" | "address" | "town" | "locality" | "postcode" | "location" | "status")[];
  /** What the FSA itself has (refreshed on every update), or null if not known yet. */
  fsa: {
    name: string;
    address: string | null;
    town: string | null;
    locality: string | null;
    postcode: string | null;
    /** The FSA's map position (some FSA records have none). */
    location: LatLng | null;
  } | null;
  /** For a venue with no position: roughly where it should be (other venues in its postcode district). */
  mapCentre: LatLng | null;
  /** Why it was rejected (status "hidden"), if a reason was given. */
  rejectReason: string | null;
  checkedAt: string | null;
  checkedBy: string | null;
  /** When it was published (made public); null = not public. */
  publishedAt: string | null;
  /** When the FSA's details last changed (or it closed): later than checkedAt = worth another look. */
  fsaChangedAt: string | null;
}

/** A detail the FSA can change on a pub (Admin → To review). */
export type ReviewField = "name" | "address" | "town" | "locality" | "postcode";

/** GET /api/admin/review: everything waiting for an admin's decision about the pub directory. */
export interface ReviewQueue {
  /** Checked or published pubs whose details the FSA has changed since an admin last looked. */
  changes: {
    slug: string;
    name: string;
    town: string | null;
    published: boolean;
    changedAt: string | null;
    fields: { field: ReviewField; ours: string | null; fsa: string | null }[];
  }[];
  /** Checked or published pubs the FSA no longer lists. */
  gone: { slug: string; name: string; town: string | null; since: string; published: boolean }[];
  /** Towns with pubs nobody has checked yet. */
  unchecked: { name: string; slug: string; count: number }[];
}

/** Why a venue was rejected ("not for Pint Route"). Admins only. */
export const REJECT_REASONS = {
  members_club: "Members' or social club",
  restaurant: "Restaurant or café",
  hotel: "Hotel or B&B (no public bar)",
  adult: "Adult entertainment",
  shop: "Shop, off-licence or takeaway",
  venue: "Events venue, sports or leisure club",
  other: "Other",
} as const;
export type RejectReason = keyof typeof REJECT_REASONS;
