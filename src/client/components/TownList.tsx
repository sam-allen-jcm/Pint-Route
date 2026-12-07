import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { RegionSummary, TownSummary } from "../../shared/types";
import { api } from "../api";

/** /pubs with no search: regions to browse, plus a box to jump straight to any town. */
export function BrowsePlaces() {
  const [regions, setRegions] = useState<RegionSummary[] | null>(null);
  const [allTowns, setAllTowns] = useState<TownSummary[] | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .venueRegions()
      .then(setRegions)
      .catch((err: Error) => setError(err.message));
  }, []);

  // The full town list only loads once someone starts typing.
  useEffect(() => {
    if (!filter.trim() || allTowns) return;
    api
      .venueTowns()
      .then((r) => setAllTowns(r.towns))
      .catch((err: Error) => setError(err.message));
  }, [filter, allTowns]);

  const matches = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f || !allTowns) return [];
    return allTowns
      .filter((t) => t.name.toLowerCase().includes(f))
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(f)) - Number(!b.name.toLowerCase().startsWith(f)))
      .slice(0, 40);
  }, [filter, allTowns]);

  if (error) return <p className="error small">{error}</p>;
  if (!regions) return <p className="muted small">Loading places…</p>;
  if (!regions.length) return <p className="muted small">No places yet: pubs appear here once an area is imported.</p>;

  return (
    <section className="stack town-section" aria-labelledby="browse-title">
      <h2 id="browse-title" className="section-title">
        Choose your town
      </h2>
      <input
        type="search"
        className="town-filter"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Type your town or city, e.g. Newbury"
        aria-label="Find a town or city"
      />
      {filter.trim() ? (
        !allTowns ? (
          <p className="muted small">Loading towns…</p>
        ) : matches.length ? (
          <TownGrid towns={matches} />
        ) : (
          <p className="muted small">No towns match "{filter}" yet.</p>
        )
      ) : (
        <>
          <p className="muted small">Or pick a region:</p>
          <ul className="region-list">
            {regions.map((r) => (
              <li key={r.slug}>
                <Link to={`/pubs/region/${r.slug}`} className="crawl-link">
                  <span className="crawl-link-text">
                    <span className="crawl-link-name">{r.name}</span>
                    <span className="crawl-link-detail">
                      {r.towns} {r.towns === 1 ? "town" : "towns"} · {r.count.toLocaleString()}{" "}
                      {r.count === 1 ? "venue" : "venues"}
                    </span>
                  </span>
                  <span className="chev" aria-hidden>
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function TownGrid({ towns }: { towns: TownSummary[] }) {
  return (
    <ul className="town-list">
      {towns.map((t) => (
        <li key={t.slug}>
          <Link to={`/pubs/${t.slug}`}>
            {t.name} <span className="muted">({t.count})</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
