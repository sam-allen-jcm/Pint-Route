import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { LatLng, VenueSearchResult } from "../../shared/types";
import { api } from "../api";
import { useAuth } from "../auth";
import { SiteFooter } from "../components/SiteFooter";
import { TopNav } from "../components/TopNav";
import { BrowsePlaces } from "../components/TownList";
import { VenueCard } from "../components/VenueCard";
import { ADMIN_KIND_FILTERS, KIND_FILTERS } from "../venues";

/** /pubs: choose your town (or search by name). /pubs/:area: every pub in that town. */
export function VenueSearchPage() {
  const { area } = useParams();
  return area ? <TownPubs area={area} /> : <FindPub />;
}

/** Straight-line distance in metres. Worked out on the phone: the location is never sent anywhere. */
function metres(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function getPosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Your browser can't share your location."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => reject(new Error("We couldn't get your location. Check your browser's location permission.")),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

// ---------- /pubs ----------

function FindPub() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const [draft, setDraft] = useState(q);
  const [locating, setLocating] = useState(false);
  const [result, setResult] = useState<VenueSearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setDraft(q), [q]);
  useEffect(() => {
    if (!q) {
      setResult(null);
      return;
    }
    let cancelled = false;
    setError(null);
    api
      .searchVenues({ q, kind: isAdmin ? (params.get("kind") ?? "") : "" })
      .then((r) => !cancelled && setResult(r))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [q, isAdmin, params]);

  /** Finds your town from the pubs nearest to you, then opens it with distances on. */
  async function useMyLocation() {
    setLocating(true);
    setError(null);
    try {
      const here = await getPosition();
      const r = await api.searchVenues({ near: here });
      const counts = new Map<string, number>();
      r.venues.slice(0, 8).forEach((v) => v.townSlug && counts.set(v.townSlug, (counts.get(v.townSlug) ?? 0) + 1));
      const town = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (!town) throw new Error("We haven't got any pubs near you yet. Choose a town instead.");
      navigate(`/pubs/${town}`, { state: { here } });
    } catch (err) {
      setError((err as Error).message);
      setLocating(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams(params);
    if (draft.trim()) next.set("q", draft.trim());
    else next.delete("q");
    setParams(next);
  }

  return (
    <main className="page narrow">
      <TopNav brand />
      <header className="community-header">
        <h1>Find a pub</h1>
        <p className="muted small">Choose your town to see every pub, bar and taproom in it.</p>
      </header>

      <BrowsePlaces />

      <button className="btn btn-ghost btn-block near-me-btn" onClick={useMyLocation} disabled={locating}>
        {locating ? "Finding you…" : "📍 Or use my location"}
      </button>
      {error && <p className="error small">{error}</p>}

      <section className="stack name-search">
        <h2 className="section-title">Or search by pub name</h2>
        <form className="search-bar" onSubmit={submit} role="search">
          <input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="e.g. The Nags Head, or a postcode"
            aria-label="Pub name or postcode"
            maxLength={80}
          />
          <button className="btn btn-primary">Search</button>
        </form>
        {result &&
          (result.venues.length ? (
            <ul className="crawl-list venue-list">
              {result.venues.map((v) => (
                <li key={v.slug}>
                  <VenueCard venue={v} showTown />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Nothing found. Try part of the name, or a postcode like RG14.</p>
          ))}
        <Link className="btn btn-ghost btn-block map-view-btn" to="/pubs/map">
          🗺️ Pub map
        </Link>
      </section>

      <p className="attribution venue-sources">
        Venue listings from the Food Standards Agency, under the Open Government Licence v3.0, checked against Google
        Maps.
      </p>
      <SiteFooter />
    </main>
  );
}

// ---------- /pubs/:area ----------

function TownPubs({ area }: { area: string }) {
  const { isAdmin } = useAuth();
  const routerState = useLocation().state as { here?: LatLng } | null;
  const [params, setParams] = useSearchParams();
  const kind = params.get("kind") ?? "";
  const [result, setResult] = useState<VenueSearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [here, setHere] = useState<LatLng | null>(routerState?.here ?? null);
  const [locating, setLocating] = useState(false);
  const [sort, setSort] = useState<"near" | "az">(routerState?.here ? "near" : "az");

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError(null);
    api
      .areaVenues(area, { kind, all: true })
      .then((r) => !cancelled && setResult(r))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [area, kind]);

  // If location is already allowed for this site, show distances straight away.
  useEffect(() => {
    if (here || !navigator.permissions?.query) return;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((p) => {
        if (p.state === "granted") getPosition().then(setHere, () => undefined);
      })
      .catch(() => undefined);
  }, [here]);

  async function showDistances() {
    setLocating(true);
    try {
      setHere(await getPosition());
      setSort("near");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLocating(false);
    }
  }

  const venues = useMemo(() => {
    const list = (result?.venues ?? []).map((v) => ({
      ...v,
      distanceMeters: here && v.location ? Math.round(metres(here, v.location)) : null,
    }));
    if (sort === "near" && here) list.sort((a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity));
    return list;
  }, [result, here, sort]);

  const setKind = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set("kind", value);
    else next.delete("kind");
    setParams(next, { replace: true });
  };

  return (
    <main className="page narrow">
      <TopNav brand />
      <header className="community-header">
        <p className="breadcrumbs small">
          <Link to="/pubs">Pubs</Link> ›
        </p>
        <h1>{result?.areaName ? `Pubs in ${result.areaName}` : result ? "Pubs" : "Loading…"}</h1>
        {result?.total !== undefined && (
          <p className="muted small">
            {result.total} {result.total === 1 ? "place" : "places"} · <Link to="/pubs">Choose another town</Link>
          </p>
        )}
      </header>

      <div className="town-tools">
        {here ? (
          <div className="segmented" role="group" aria-label="Sort">
            <button
              className={sort === "near" ? "on" : ""}
              aria-pressed={sort === "near"}
              onClick={() => setSort("near")}
            >
              Nearest
            </button>
            <button className={sort === "az" ? "on" : ""} aria-pressed={sort === "az"} onClick={() => setSort("az")}>
              A–Z
            </button>
          </div>
        ) : (
          <button className="btn btn-ghost btn-small" onClick={showDistances} disabled={locating}>
            {locating ? "Finding you…" : "📍 Show distances"}
          </button>
        )}
        {result && result.total ? (
          <Link className="btn btn-ghost btn-small" to={`/pubs/map?area=${encodeURIComponent(area)}`}>
            🗺️ Map
          </Link>
        ) : null}
      </div>

      <div className="chip-row" role="group" aria-label="Type of venue">
        {(isAdmin ? ADMIN_KIND_FILTERS : KIND_FILTERS).map((k) => (
          <button
            key={k.value}
            className={`chip ${kind === k.value ? "on" : ""}`}
            aria-pressed={kind === k.value}
            onClick={() => setKind(k.value)}
          >
            {k.label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      {!result && !error && <p className="muted">Loading pubs…</p>}
      {result && !venues.length && <p className="muted">Nothing here{kind ? " of that type" : ""} yet.</p>}
      {venues.length > 0 && (
        <ul className="crawl-list venue-list">
          {venues.map((v) => (
            <li key={v.slug}>
              <VenueCard venue={v} />
            </li>
          ))}
        </ul>
      )}
      {result?.nextPage !== null && result?.nextPage !== undefined && (
        <p className="muted small">Showing the first 500. Search by name or use the map to find the rest.</p>
      )}
      {here && <p className="muted small">Distances are worked out on your phone; your location isn't sent to us.</p>}

      <p className="attribution venue-sources">
        Venue listings from the Food Standards Agency, under the Open Government Licence v3.0, checked against Google
        Maps.
      </p>
      <SiteFooter />
    </main>
  );
}
