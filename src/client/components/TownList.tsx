import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { TownSummary } from "../../shared/types";
import { COUNTRIES, countyBySlug, countyOf, type County } from "../../shared/counties";
import { api } from "../api";

interface CountyRow {
  county: County | null;
  towns: TownSummary[];
  pubs: number;
}

const OTHER = "other";
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * /pubs: choose your county, then your town (?county=berkshire). Only places with listed pubs appear
 * (once an admin has imported, checked and published its area). Typing searches counties and towns at once.
 */
export function BrowsePlaces() {
  const [params, setParams] = useSearchParams();
  const [towns, setTowns] = useState<TownSummary[] | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const countySlug = params.get("county");

  useEffect(() => {
    api
      .venueTowns()
      .then((r) => setTowns([...r.towns].sort((a, b) => a.name.localeCompare(b.name))))
      .catch((err: Error) => setError(err.message));
  }, []);
  useEffect(() => setFilter(""), [countySlug]);

  /** Counties that have pubs, in country then A–Z order; councils we can't place go last under "Other". */
  const counties = useMemo(() => {
    const rows = new Map<string, CountyRow>();
    for (const t of towns ?? []) {
      const county = countyOf(t.council);
      const key = county?.slug ?? OTHER;
      const row = rows.get(key) ?? { county, towns: [], pubs: 0 };
      row.towns.push(t);
      row.pubs += t.count;
      rows.set(key, row);
    }
    const order = (r: CountyRow) => (r.county ? COUNTRIES.indexOf(r.county.country) : COUNTRIES.length);
    return [...rows.values()].sort(
      (a, b) => order(a) - order(b) || (a.county?.name ?? "").localeCompare(b.county?.name ?? ""),
    );
  }, [towns]);

  const chosen = countySlug ? (counties.find((r) => (r.county?.slug ?? OTHER) === countySlug) ?? null) : null;

  function choose(slug: string | null) {
    const next = new URLSearchParams(params);
    if (slug) next.set("county", slug);
    else next.delete("county");
    setParams(next);
  }

  if (error) return <p className="error small">{error}</p>;
  if (!towns) return <p className="muted small">Loading places…</p>;
  if (!towns.length) return <p className="muted small">No towns yet: they appear here once an area is imported.</p>;

  // A county in the address that has no pubs (yet), or a typo.
  if (countySlug && !chosen) {
    const known = countyBySlug(countySlug);
    return (
      <section className="stack town-section">
        <p className="muted small">
          {known ? `We haven't listed any pubs in ${known.name} yet.` : "We couldn't find that county."}
        </p>
        <button className="btn btn-ghost btn-block" onClick={() => choose(null)}>
          Choose another county
        </button>
      </section>
    );
  }

  if (chosen) {
    const name = chosen.county?.name ?? "other areas";
    const f = filter.trim().toLowerCase();
    const shown = f ? chosen.towns.filter((t) => t.name.toLowerCase().includes(f)) : chosen.towns;
    return (
      <section className="stack town-section" aria-labelledby="browse-title">
        <p className="breadcrumbs small">
          <button className="text-btn county-back" onClick={() => choose(null)}>
            ‹ All counties
          </button>
        </p>
        <h2 id="browse-title" className="section-title">
          Choose your town in {name}
        </h2>
        {chosen.towns.length > 12 && (
          <input
            type="search"
            className="town-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={`Type a town in ${name}`}
            aria-label="Find a town"
          />
        )}
        {shown.length ? (
          <PlaceList
            items={shown.map((t) => ({
              key: t.slug,
              to: `/pubs/${t.slug}`,
              name: t.name,
              detail: plural(t.count, "pub"),
            }))}
          />
        ) : (
          <p className="muted small">No towns match "{filter}".</p>
        )}
      </section>
    );
  }

  // Step 1: the counties. Typing a name also finds towns directly.
  const f = filter.trim().toLowerCase();
  const startsFirst = (a: string, b: string) =>
    Number(!a.toLowerCase().startsWith(f)) - Number(!b.toLowerCase().startsWith(f));
  const countyMatches = f ? counties.filter((r) => (r.county?.name ?? "Other").toLowerCase().includes(f)) : counties;
  const townMatches = f
    ? towns.filter((t) => t.name.toLowerCase().includes(f)).sort((a, b) => startsFirst(a.name, b.name))
    : [];
  const countries = new Set(counties.map((r) => r.county?.country ?? "Other"));
  const countyItem = (r: CountyRow) => ({
    key: r.county?.slug ?? OTHER,
    onClick: () => choose(r.county?.slug ?? OTHER),
    name: r.county?.name ?? "Other areas",
    detail: `${plural(r.towns.length, "town")} · ${plural(r.pubs, "pub")}`,
  });

  return (
    <section className="stack town-section" aria-labelledby="browse-title">
      <h2 id="browse-title" className="section-title">
        Choose your county
      </h2>
      <input
        type="search"
        className="town-filter"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Type your county or town"
        aria-label="Find a county or town"
      />
      {f ? (
        <>
          {countyMatches.length > 0 && <PlaceList items={countyMatches.map(countyItem)} />}
          {townMatches.length > 0 && (
            <>
              <h3 className="town-council">Towns</h3>
              <PlaceList
                items={townMatches.slice(0, 30).map((t) => ({
                  key: t.slug,
                  to: `/pubs/${t.slug}`,
                  name: t.name,
                  detail: [countyOf(t.council)?.name, plural(t.count, "pub")].filter(Boolean).join(" · "),
                }))}
              />
            </>
          )}
          {!countyMatches.length && !townMatches.length && (
            <p className="muted small">No counties or towns match "{filter}" yet.</p>
          )}
        </>
      ) : countries.size > 1 ? (
        [...countries].map((country) => (
          <div key={country}>
            <h3 className="town-council">{country}</h3>
            <PlaceList items={counties.filter((r) => (r.county?.country ?? "Other") === country).map(countyItem)} />
          </div>
        ))
      ) : (
        <PlaceList items={counties.map(countyItem)} />
      )}
    </section>
  );
}

interface PlaceItem {
  key: string;
  name: string;
  detail: string;
  to?: string;
  onClick?: () => void;
}

/** A list of tappable places: a county (opens its towns) or a town (opens its pubs). */
function PlaceList({ items }: { items: PlaceItem[] }) {
  const inner = (p: PlaceItem) => (
    <>
      <span className="crawl-link-text">
        <span className="crawl-link-name">{p.name}</span>
        <span className="crawl-link-detail">{p.detail}</span>
      </span>
      <span className="chev" aria-hidden>
        ›
      </span>
    </>
  );
  return (
    <ul className="region-list">
      {items.map((p) => (
        <li key={p.key}>
          {p.to ? (
            <Link to={p.to} className="crawl-link">
              {inner(p)}
            </Link>
          ) : (
            <button type="button" className="crawl-link place-button" onClick={p.onClick}>
              {inner(p)}
            </button>
          )}
        </li>
      ))}
    </ul>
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
