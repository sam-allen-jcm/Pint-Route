export interface Env {
  DB: D1Database;
  /** Secret: server-side key for Places API (New) and Routes API. */
  GOOGLE_PLACES_API_KEY: string;
  ASSETS: Fetcher;
  /** R2 bucket for our own venue photos (served at /media/*). */
  PHOTOS?: R2Bucket;
  /** Rate limiters for login/register (wrangler.jsonc "ratelimits"). */
  AUTH_EMAIL_LIMITER?: RateLimit;
  AUTH_IP_LIMITER?: RateLimit;
  /** Per-IP cap on Google-backed endpoints. */
  GOOGLE_LIMITER?: RateLimit;
  /** Per-account cap on creating crawls. */
  CREATE_LIMITER?: RateLimit;
  /** Secret: Resend API key for outgoing email. */
  RESEND_API_KEY?: string;
  /**
   * Secret (optional): a Google Cloud service-account key (the whole JSON file) with the
   * "Monitoring Viewer" role, so /stats can show live Google Maps usage and daily limits.
   */
  GOOGLE_CLOUD_SA_KEY?: string;
  /** Secret: comma-separated emails allowed to open the /stats dashboard. */
  ADMIN_EMAILS?: string;
  /** Public address of the app, used in emailed links, e.g. "https://pintroute.com". */
  APP_URL?: string;
  /** Sender for outgoing email, e.g. "Pint Route <noreply@pintroute.com>". */
  EMAIL_FROM?: string;
  /** Optional: base URL of the Google Places API for venue discovery (tests point it at a local copy). */
  GOOGLE_PLACES_BASE?: string;
  /** Optional: base URL of the Food Standards Agency ratings API (tests point it at a local copy). */
  FSA_API_BASE?: string;
  /**
   * Secret: openrouteservice API key (free account at openrouteservice.org), for walking routes on
   * crawls made of our own pubs. Without it those routes are straight-line estimates.
   */
  ORS_API_KEY?: string;
  /** Optional: base URL of openrouteservice (tests point it at a local copy). */
  ORS_API_BASE?: string;
  /** Local development only: "true" prints unsent emails to the console. */
  DEV_LOG_EMAILS?: string;
}
