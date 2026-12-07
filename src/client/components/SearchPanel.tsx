import { useState, type FormEvent } from "react";
import { distanceMeters } from "../../shared/geo";
import type { Area, LatLng, PlaceSummary, VenueSummary } from "../../shared/types";
import { MAX_STOPS } from "../../shared/types";
import { api } from "../api";
import { formatDistance } from "../format";

interface Props {
  /** The crawl's town/country; text searches prefer results there. */
  area: Area | null;
  /** The crawl's last stop (or its meeting point): results are measured, sorted and biased from there. */
  from: { name: string; location: LatLng | null; kind: "last stop" | "meeting point" } | null;
  /** What's already on the crawl: Google Place IDs and "v:<venue slug>" for our pubs. */
  added: Set<string>;
  stopCount: number;
  onAdd: (what: { venueSlug: string } | { placeId: string }) => Promise<void>;
}

function getPosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Location isn't available in this browser"));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) =>
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED ? "Location permission was denied" : "Couldn't get your location",
          ),
        ),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

/** Where result distances are measured from, and how to describe it. */
interface Origin {
  location: LatLng;
  label: string; // "you" or a pub name
}

type Result = PlaceSummary & { distance: number | null };
type VenueResult = VenueSummary & { distance: number | null };

/**
 * Finding pubs to add. Our own pub directory (checked pubs) comes first; Google Maps is the
 * fallback for places we don't list yet. A crawl made only of our pubs gets our own map and
 * free walking routes; one with any Google place uses Google's map.
 */
export function SearchPanel({ area, from, added, stopCount, onAdd }: Props) {
  const [query, setQuery] = useState("");
  const [near, setNear] = useState<LatLng | null>(null);
  const [venues, setVenues] = useState<VenueResult[] | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);
  const [lastSearch, setLastSearch] = useState<{ q: string; measureFrom: Origin | null } | null>(null);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [hidden, setHidden] = useState(0);
  const [loading, setLoading] = useState<"text" | "near" | "google" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  async function run(q: string, gps: LatLng | null, mode: "text" | "near") {
    setLoading(mode);
    setError(null);
    // "Near me" measures from the user. Otherwise measure from the last stop
    // (the next pub is walked to from there), falling back to the user.
    const lastStop = from?.location ? { location: from.location, label: from.name } : null;
    const you = gps ? { location: gps, label: "you" } : null;
    const measureFrom = mode === "near" ? you : (lastStop ?? you);
    setOrigin(measureFrom);
    setLastSearch({ q, measureFrom });
    setResults(null);
    let found: VenueResult[] = [];
    try {
      const res = await api.searchVenues({ q: q || undefined, near: measureFrom?.location ?? null });
      found = res.venues.map((v) => ({
        ...v,
        distance:
          v.distanceMeters ?? (measureFrom && v.location ? distanceMeters(measureFrom.location, v.location) : null),
      }));
    } catch {
      // Our directory had a problem: fall through to Google.
    }
    setVenues(found);
    if (found.length) {
      setLoading(null);
      return;
    }
    // Nothing in our directory (e.g. a town we haven't checked yet): try Google Maps.
    await runGoogle(q, measureFrom, mode);
  }

  async function runGoogle(q: string, measureFrom: Origin | null, mode: "text" | "near" | "google") {
    setLoading(mode);
    setError(null);
    try {
      // Bias the search towards that point, else towards the crawl's town.
      const places = await api.searchPlaces(
        q,
        measureFrom?.location ?? null,
        measureFrom ? null : (area?.viewport ?? null),
      );
      // Hide anything that isn't trading (closed for good, or temporarily).
      const open = places.filter((p) => p.businessStatus === "OPERATIONAL");
      const withDistance: Result[] = open.map((p) => ({
        ...p,
        distance: measureFrom && p.location ? distanceMeters(measureFrom.location, p.location) : null,
      }));
      if (measureFrom) withDistance.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
      setHidden(places.length - open.length);
      setResults(withDistance);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(null);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (query.trim()) run(query.trim(), near, "text");
  }

  async function nearMe() {
    setLoading("near");
    setError(null);
    try {
      const pos = await getPosition();
      setNear(pos);
      await run(query.trim(), pos, "near");
    } catch (err) {
      setError((err as Error).message);
      setLoading(null);
    }
  }

  async function add(key: string, what: { venueSlug: string } | { placeId: string }) {
    setAdding(key);
    try {
      await onAdd(what);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAdding(null);
    }
  }

  const full = stopCount >= MAX_STOPS;

  return (
    <section className="stack">
      <form onSubmit={submit} className="search-bar" role="search">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Pubs, bars, taprooms, breweries…"
          aria-label="Search pubs, bars, taprooms and breweries"
          enterKeyHint="search"
        />
        <button className="btn btn-primary" disabled={!query.trim() || loading !== null}>
          {loading === "text" ? "…" : "Search"}
        </button>
      </form>
      <button type="button" className="btn btn-ghost btn-block" onClick={nearMe} disabled={loading !== null}>
        📍{" "}
        {loading === "near"
          ? "Finding pubs near you…"
          : query.trim()
            ? `"${query.trim()}" near me`
            : "Pubs, bars & breweries near me"}
      </button>
      {from?.location ? (
        <p className="muted small">
          Closest to {from.name} (your {from.kind}) first.
        </p>
      ) : near ? (
        <p className="muted small">Results are biased towards your current location.</p>
      ) : (
        area && <p className="muted small">Searching around {area.name}.</p>
      )}
      {error && <p className="error">{error}</p>}
      {full && <p className="notice">This crawl has the maximum of {MAX_STOPS} stops. Remove one to add more.</p>}

      {venues && venues.length > 0 && (
        <>
          <h3 className="results-heading">From the Pint Route pub guide</h3>
          <ul className="results">
            {venues.map((v) => {
              const key = `v:${v.slug}`;
              const isAdded = added.has(key);
              return (
                <li key={key} className="result">
                  <div className="result-text">
                    <div className="result-name">{v.name}</div>
                    <div className="result-meta">
                      {[v.locality, v.town, v.postcode].filter((x, i, all) => x && all.indexOf(x) === i).join(", ")}
                    </div>
                    {v.distance !== null && origin && (
                      <div className="result-distance">
                        📍 {formatDistance(v.distance)} from {origin.label}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`btn ${isAdded ? "btn-done" : "btn-primary"} btn-small`}
                    disabled={isAdded || full || adding !== null}
                    onClick={() => add(key, { venueSlug: v.slug })}
                  >
                    {isAdded ? "Added ✓" : adding === key ? "…" : "+ Add"}
                  </button>
                </li>
              );
            })}
          </ul>
          {!results && lastSearch && (
            <button
              type="button"
              className="btn btn-plain btn-block small"
              disabled={loading !== null}
              onClick={() => runGoogle(lastSearch.q, lastSearch.measureFrom, "google")}
            >
              {loading === "google" ? "Searching Google Maps…" : "Can't see it? Search Google Maps too"}
            </button>
          )}
        </>
      )}

      {results && (
        <>
          {venues?.length === 0 && (
            <p className="muted small">
              None of the pubs we've checked match, so these come from Google Maps. Crawls with a Google Maps place use
              Google's map.
            </p>
          )}
          <h3 className="results-heading">From Google Maps</h3>
          {results.length === 0 ? (
            <p className="muted">Nothing open found. Try another search.</p>
          ) : (
            <ul className="results">
              {results.map((p) => {
                const isAdded = added.has(p.id);
                return (
                  <li key={p.id} className="result">
                    <div className="result-text">
                      <div className="result-name">{p.name}</div>
                      <div className="result-meta">
                        {p.typeLabel && <span className="tag">{p.typeLabel}</span>} {p.address}
                      </div>
                      {p.distance !== null && origin && (
                        <div className="result-distance">
                          📍 {formatDistance(p.distance)} from {origin.label}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className={`btn ${isAdded ? "btn-done" : "btn-primary"} btn-small`}
                      disabled={isAdded || full || adding !== null}
                      onClick={() => add(p.id, { placeId: p.id })}
                    >
                      {isAdded ? "Added ✓" : adding === p.id ? "…" : "+ Add"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {hidden > 0 && (
            <p className="muted small">
              {hidden} closed {hidden === 1 ? "venue" : "venues"} hidden.
            </p>
          )}
          <p className="attribution">Pub details from Google Maps</p>
        </>
      )}
    </section>
  );
}
