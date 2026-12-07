import type { MeetingPoint, Stop } from "./types";

/**
 * Whether a crawl is drawn on our own map (MapLibre with OpenStreetMap) with openrouteservice
 * walking routes: every stop is one of our venues (with a location) and the meeting point, if
 * any, is ours too. Otherwise it uses Google's map and routes, because Google's terms only allow
 * Google places and routes on a Google map. The server uses the same rule to pick the route source.
 */
export function usesOwnMap(stops: Pick<Stop, "venue">[], meeting: Pick<MeetingPoint, "kind"> | null): boolean {
  return stops.every((s) => Boolean(s.venue?.location)) && meeting?.kind !== "google";
}

/** A key for a stop's place details: "v:<venue slug>" for our venues, else its Google Place ID. */
export function stopKey(stop: Pick<Stop, "id" | "venue" | "placeId">): string {
  return stop.venue ? `v:${stop.venue.slug}` : (stop.placeId ?? `stop:${stop.id}`);
}
