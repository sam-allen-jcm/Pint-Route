// Walking routes for crawls made of our own venues, from openrouteservice (run by HeiGIT, using
// OpenStreetMap data). Only coordinates are sent: our venues' locations and dropped meeting-point
// pins. Each walk between two points is saved in D1 (walk_legs) and reused, so a pair of pubs is
// only asked for once every 90 days. Routes © openrouteservice.org by HeiGIT, map data
// © OpenStreetMap contributors (credited under the map).

import type { CrawlRoute, LatLng, RouteLeg } from "../shared/types";
import { decodePolyline, distanceMeters, encodePolyline, pathMeters } from "../shared/geo";
import type { Env } from "./env";
import { recordUsage } from "./usage";

// HeiGIT moved the API from api.openrouteservice.org (removed 24 Nov 2026); same paths and keys.
const ORS_DEFAULT_BASE = "https://api.heigit.org/openrouteservice";
const FRESH_DAYS = 90;
/** Saved legs older than this are deleted by the hourly upkeep. */
export const WALK_LEG_MAX_DAYS = 120;

const DIRECT_MAX_METERS = 200;
const DIRECT_DETOUR_RATIO = 2;
export const WALKING_SPEED = 1.3; // metres per second

type Leg = Omit<RouteLeg, "fromStopId" | "toStopId">;

/**
 * Walking routes stick to paths and crossings, so two pubs facing each other across a road can
 * get a long detour. When they're very close and the detour is more than double the direct
 * distance, use the direct way instead.
 */
export function preferDirect(from: LatLng, to: LatLng, leg: Leg): Leg {
  const straight = distanceMeters(from, to);
  if (straight > DIRECT_MAX_METERS || leg.distanceMeters <= straight * DIRECT_DETOUR_RATIO) return leg;
  const walked = Math.round(straight * 1.2); // allow for getting round things
  return {
    distanceMeters: walked,
    durationSeconds: Math.max(30, Math.round(walked / WALKING_SPEED)),
    polyline: encodePolyline([from, to]),
    direct: true,
  };
}

/** A straight-line guess, when no route can be found (no key set, the service is down, or a point is off the paths). */
function estimate(from: LatLng, to: LatLng): Leg {
  const walked = Math.round(distanceMeters(from, to) * 1.3);
  return {
    distanceMeters: walked,
    durationSeconds: Math.round(walked / WALKING_SPEED),
    polyline: encodePolyline([from, to]),
    direct: false,
    estimate: true,
  };
}

const pointKey = (p: LatLng) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

/** Asks openrouteservice for one walking route through `coords`, split into a leg per pair. */
async function orsLegs(env: Env, coords: LatLng[]): Promise<Leg[]> {
  // Tolerate a key pasted with spaces, a line break or a "Bearer " in front.
  const key = (env.ORS_API_KEY ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("ORS_API_KEY is not set");
  const base = (env.ORS_API_BASE || ORS_DEFAULT_BASE).replace(/\/+$/, "");
  const res = await fetch(`${base}/v2/directions/foot-walking`, {
    method: "POST",
    headers: {
      Authorization: key,
      "Content-Type": "application/json",
      Accept: "application/json, application/geo+json",
      "User-Agent": "PintRoute/1.0 (+https://pintroute.com)",
    },
    body: JSON.stringify({
      coordinates: coords.map((c) => [c.lng, c.lat]),
      instructions: true, // needed for the per-leg distances ("segments")
      instructions_format: "text",
      units: "m",
    }),
  });
  // Anonymous count by outcome (Admin → Stats), e.g. "openrouteservice" or "openrouteservice_403".
  await recordUsage(env, "route_call", res.ok ? "openrouteservice" : `openrouteservice_${res.status}`);
  if (!res.ok) throw new Error(`openrouteservice ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as {
    routes?: { geometry?: string; way_points?: number[]; segments?: { distance?: number; duration?: number }[] }[];
  };
  const route = data.routes?.[0];
  if (!route?.geometry || !route.way_points || route.way_points.length !== coords.length) {
    throw new Error("openrouteservice sent no usable route");
  }
  const path = decodePolyline(route.geometry);
  const wp = route.way_points;
  return coords.slice(0, -1).map((from, i) => {
    const part = path.slice(wp[i], wp[i + 1] + 1);
    const seg = route.segments?.[i];
    const meters = Math.round(seg?.distance ?? pathMeters(part));
    const leg: Leg = {
      distanceMeters: meters,
      durationSeconds: Math.round(seg?.duration ?? meters / WALKING_SPEED),
      polyline: encodePolyline(part.length > 1 ? part : [from, coords[i + 1]]),
      direct: false,
    };
    return preferDirect(from, coords[i + 1], leg);
  });
}

/**
 * The walking route through `points` in order. Saved legs are reused; runs of missing legs are
 * asked for in one request each. Legs that can't be routed become straight-line estimates.
 */
export async function openWalkingRoute(env: Env, points: { id: number; location: LatLng }[]): Promise<CrawlRoute> {
  if (points.length < 2) return { source: "openrouteservice", legs: [], distanceMeters: 0, durationSeconds: 0 };
  const pairs = points.slice(0, -1).map((p, i) => `${pointKey(p.location)}>${pointKey(points[i + 1].location)}`);
  const known = new Map<string, Leg>();

  // The same spot twice in a row (e.g. meeting at the first pub): nothing to walk.
  pairs.forEach((pair, i) => {
    if (pointKey(points[i].location) === pointKey(points[i + 1].location)) {
      known.set(pair, {
        distanceMeters: 0,
        durationSeconds: 0,
        polyline: encodePolyline([points[i].location]),
        direct: false,
      });
    }
  });

  const wanted = [...new Set(pairs.filter((p) => !known.has(p)))];
  if (wanted.length) {
    const cutoff = new Date(Date.now() - FRESH_DAYS * 86_400_000).toISOString();
    const { results } = await env.DB.prepare(
      `SELECT pair, distance_m, duration_s, polyline, direct FROM walk_legs
       WHERE pair IN (${wanted.map(() => "?").join(",")}) AND fetched_at > ?`,
    )
      .bind(...wanted, cutoff)
      .all<{ pair: string; distance_m: number; duration_s: number; polyline: string; direct: number }>();
    for (const r of results) {
      known.set(r.pair, {
        distanceMeters: r.distance_m,
        durationSeconds: r.duration_s,
        polyline: r.polyline,
        direct: r.direct === 1,
      });
    }
  }

  // Runs of consecutive legs still missing: one request per run.
  const runs: [number, number][] = [];
  pairs.forEach((pair, i) => {
    if (known.has(pair)) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  });
  for (const [start, end] of runs) {
    try {
      const legs = await orsLegs(
        env,
        points.slice(start, end + 2).map((p) => p.location),
      );
      const saves: D1PreparedStatement[] = [];
      legs.forEach((leg, j) => {
        const pair = pairs[start + j];
        known.set(pair, leg);
        saves.push(
          env.DB.prepare(
            `INSERT INTO walk_legs (pair, distance_m, duration_s, polyline, direct) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (pair) DO UPDATE SET distance_m = excluded.distance_m, duration_s = excluded.duration_s,
               polyline = excluded.polyline, direct = excluded.direct, fetched_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
          ).bind(pair, leg.distanceMeters, leg.durationSeconds, leg.polyline ?? "", leg.direct ? 1 : 0),
        );
      });
      if (saves.length) await env.DB.batch(saves);
    } catch (err) {
      console.error(`Walking route failed, using straight lines: ${(err as Error).message ?? err}`);
    }
  }

  const legs: RouteLeg[] = pairs.map((pair, i) => ({
    ...(known.get(pair) ?? estimate(points[i].location, points[i + 1].location)),
    fromStopId: points[i].id,
    toStopId: points[i + 1].id,
  }));
  return {
    source: legs.every((l) => l.estimate) ? "estimate" : "openrouteservice",
    legs,
    distanceMeters: legs.reduce((n, l) => n + l.distanceMeters, 0),
    durationSeconds: legs.reduce((n, l) => n + l.durationSeconds, 0),
  };
}
