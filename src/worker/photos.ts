// Our own venue photos: uploaded by admins, stored in R2, served at /media/*.
// The browser resizes and re-encodes each photo as a JPEG before upload, which drops camera
// metadata (including GPS). We also refuse any JPEG that still carries EXIF data.

import type { User, VenuePhoto } from "../shared/types";
import type { Env } from "./env";
import { HttpError } from "./http";

const MAX_LARGE = 4 * 1024 * 1024;
const MAX_SMALL = 600 * 1024;
const MAX_PHOTOS = 30;
const KEY_RE = /^venues\/\d{1,10}\/[a-z0-9]{16}-[ls]\.jpg$/;

function bucket(env: Env): R2Bucket {
  if (!env.PHOTOS) throw new HttpError(503, "Photo storage isn't set up yet (R2 bucket binding PHOTOS)");
  return env.PHOTOS;
}

const toPhoto = (r: {
  id: number;
  key_large: string;
  key_small: string;
  width: number;
  height: number;
}): VenuePhoto => ({
  id: r.id,
  url: `/media/${r.key_large}`,
  thumb: `/media/${r.key_small}`,
  width: r.width,
  height: r.height,
});

/** A venue's photos, cover first. */
export async function venuePhotos(env: Env, venueId: number): Promise<VenuePhoto[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, key_large, key_small, width, height FROM venue_photos WHERE venue_id = ? ORDER BY position, id",
  )
    .bind(venueId)
    .all<{ id: number; key_large: string; key_small: string; width: number; height: number }>();
  return results.map(toPhoto);
}

/** Cover thumbnails for venues linked to these Google places (crawl stop cards). */
export async function coversForPlaces(env: Env, placeIds: string[]): Promise<Map<string, string>> {
  if (!placeIds.length) return new Map();
  const { results } = await env.DB.prepare(
    `SELECT v.google_place_id AS place_id, p.key_small FROM venues v
     JOIN venue_photos p ON p.id = (SELECT id FROM venue_photos WHERE venue_id = v.id ORDER BY position, id LIMIT 1)
     WHERE v.google_place_id IN (${placeIds.map(() => "?").join(",")}) AND v.status = 'active'`,
  )
    .bind(...placeIds)
    .all<{ place_id: string; key_small: string }>();
  return new Map(results.map((r) => [r.place_id, `/media/${r.key_small}`]));
}

/** True for a JPEG that still has an EXIF block (camera details, often GPS). */
export function hasExif(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let i = 2;
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    if (marker === 0xda) return false; // start of image data: no more headers
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    // APP1 starting "Exif"
    if (
      marker === 0xe1 &&
      bytes[i + 4] === 0x45 &&
      bytes[i + 5] === 0x78 &&
      bytes[i + 6] === 0x69 &&
      bytes[i + 7] === 0x66
    ) {
      return true;
    }
    i += 2 + len;
  }
  return false;
}

async function jpegBytes(form: FormData, field: string, max: number): Promise<Uint8Array> {
  const file = form.get(field);
  if (!file || typeof file === "string") throw new HttpError(400, `Missing ${field} image`);
  if (file.size > max) throw new HttpError(413, "That photo is too large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new HttpError(400, "Photos must be JPEGs");
  }
  if (hasExif(bytes)) throw new HttpError(400, "That photo still has camera data in it. Please upload it again.");
  return bytes;
}

/** POST /api/admin/venues/:slug/photos (multipart: large, small, width, height) */
export async function uploadPhoto(request: Request, env: Env, admin: User, slug: string): Promise<VenuePhoto[]> {
  const r2 = bucket(env);
  const venue = await env.DB.prepare("SELECT id FROM venues WHERE slug = ?").bind(slug).first<{ id: number }>();
  if (!venue) throw new HttpError(404, "We couldn't find that venue");
  const count = await env.DB.prepare("SELECT COUNT(*) AS n, MAX(position) AS last FROM venue_photos WHERE venue_id = ?")
    .bind(venue.id)
    .first<{ n: number; last: number | null }>();
  if ((count?.n ?? 0) >= MAX_PHOTOS) throw new HttpError(400, `A venue can have up to ${MAX_PHOTOS} photos`);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError(400, "Upload a photo");
  }
  const large = await jpegBytes(form, "large", MAX_LARGE);
  const small = await jpegBytes(form, "small", MAX_SMALL);
  const width = Number(form.get("width"));
  const height = Number(form.get("height"));
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 4000)) {
    throw new HttpError(400, "Invalid photo size");
  }

  const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
  const keyLarge = `venues/${venue.id}/${id}-l.jpg`;
  const keySmall = `venues/${venue.id}/${id}-s.jpg`;
  const meta = { httpMetadata: { contentType: "image/jpeg" } };
  await Promise.all([r2.put(keyLarge, large, meta), r2.put(keySmall, small, meta)]);
  await env.DB.prepare(
    `INSERT INTO venue_photos (venue_id, key_large, key_small, width, height, position, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(venue.id, keyLarge, keySmall, width, height, (count?.last ?? -1) + 1, admin.id)
    .run();
  return venuePhotos(env, venue.id);
}

async function photoRow(env: Env, id: number) {
  const row = await env.DB.prepare("SELECT id, venue_id, key_large, key_small FROM venue_photos WHERE id = ?")
    .bind(id)
    .first<{ id: number; venue_id: number; key_large: string; key_small: string }>();
  if (!row) throw new HttpError(404, "Photo not found");
  return row;
}

/** DELETE /api/admin/photos/:id */
export async function deletePhoto(env: Env, id: number): Promise<{ venueId: number; photos: VenuePhoto[] }> {
  const row = await photoRow(env, id);
  await bucket(env).delete([row.key_large, row.key_small]);
  await env.DB.prepare("DELETE FROM venue_photos WHERE id = ?").bind(id).run();
  return { venueId: row.venue_id, photos: await venuePhotos(env, row.venue_id) };
}

/** POST /api/admin/photos/:id/cover: makes it the first photo. */
export async function makeCover(env: Env, id: number): Promise<{ venueId: number; photos: VenuePhoto[] }> {
  const row = await photoRow(env, id);
  await env.DB.prepare(
    "UPDATE venue_photos SET position = (SELECT MIN(position) FROM venue_photos WHERE venue_id = ?) - 1 WHERE id = ?",
  )
    .bind(row.venue_id, id)
    .run();
  return { venueId: row.venue_id, photos: await venuePhotos(env, row.venue_id) };
}

/** GET /media/venues/…: serves a photo from R2. */
export async function servePhoto(request: Request, env: Env, key: string): Promise<Response> {
  if (!KEY_RE.test(key)) return new Response("Not found", { status: 404 });
  const object = await bucket(env).get(key, { onlyIf: request.headers });
  if (!object) return new Response("Not found", { status: 404 });
  const headers = new Headers({
    "Content-Type": "image/jpeg",
    ETag: object.httpEtag,
    // A day, not forever: a deleted photo (e.g. someone asked to be removed) stops being served soon.
    "Cache-Control": "public, max-age=86400",
    "X-Content-Type-Options": "nosniff",
  });
  if (!("body" in object) || !object.body) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}
