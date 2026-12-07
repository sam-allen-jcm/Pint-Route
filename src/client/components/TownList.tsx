import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { TownSummary } from "../../shared/types";
import { api } from "../api";

/** /pubs: every town that has listed pubs (once an admin has imported and checked its area). Tap one for its pubs. */
export function BrowsePlaces() {
  const [towns, setTowns] = useState<TownSummary[] | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .venueTowns()
      .then((r) => setTowns([...r.towns].sort((a, b) => a.name.localeCompare(b.name))))
      .catch((err: Error) => setError(err.message));
  }, []);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!towns || !f) return towns ?? [];
    return towns
      .filter((t) => t.name.toLowerCase().includes(f))
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(f)) - Number(!b.name.toLowerCase().startsWith(f)));
  }, [filter, towns]);

  if (error) return <p className="error small">{error}</p>;
  if (!towns) return <p className="muted small">Loading towns…</p>;
  if (!towns.length) return <p className="muted small">No towns yet: they appear here once an area is imported.</p>;

  return (
    <section className="stack town-section" aria-labelledby="browse-title">
      <h2 id="browse-title" className="section-title">
        Choose your town
      </h2>
      {towns.length > 12 && (
        <input
          type="search"
          className="town-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Type your town, e.g. Newbury"
          aria-label="Find a town"
        />
      )}
      {shown.length ? (
        <ul className="region-list">
          {shown.map((t) => (
            <li key={t.slug}>
              <Link to={`/pubs/${t.slug}`} className="crawl-link">
                <span className="crawl-link-text">
                  <span className="crawl-link-name">{t.name}</span>
                  <span className="crawl-link-detail">
                    {t.count.toLocaleString()} {t.count === 1 ? "pub" : "pubs"}
                  </span>
                </span>
                <span className="chev" aria-hidden>
                  ›
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">No towns match "{filter}" yet.</p>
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
