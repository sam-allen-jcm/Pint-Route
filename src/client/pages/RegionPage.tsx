import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { TownsResult } from "../../shared/types";
import { api, ApiError } from "../api";
import { SiteFooter } from "../components/SiteFooter";
import { TopNav } from "../components/TopNav";
import { TownGrid } from "../components/TownList";
import { NotFound } from "./NotFound";

/** /pubs/region/:region: every town in a region, grouped by council area. */
export function RegionPage() {
  const { region = "" } = useParams();
  const [data, setData] = useState<TownsResult | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    setData(null);
    api
      .venueTowns(region)
      .then(setData)
      .catch((err: Error) => setError(err));
  }, [region]);

  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const byCouncil = new Map<string, TownsResult["towns"]>();
    for (const t of data?.towns ?? []) {
      if (f && !t.name.toLowerCase().includes(f)) continue;
      const key = t.council ?? "Other";
      byCouncil.set(key, [...(byCouncil.get(key) ?? []), t]);
    }
    return [...byCouncil.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [data, filter]);

  if (error) {
    return (
      <NotFound
        message={error instanceof ApiError && error.status === 404 ? "We couldn't find that region." : error.message}
      />
    );
  }

  return (
    <main className="page narrow">
      <TopNav brand />
      <header className="community-header">
        <p className="breadcrumbs small">
          <Link to="/pubs">Pubs</Link> ›
        </p>
        <h1>{data?.region ? `Pubs in ${data.region.name}` : "Pubs"}</h1>
        {data?.region && (
          <p className="muted small">
            {data.region.towns} {data.region.towns === 1 ? "town" : "towns"} · {data.region.count.toLocaleString()}{" "}
            venues
          </p>
        )}
      </header>
      {!data ? (
        <p className="muted">Loading towns…</p>
      ) : (
        <>
          {data.towns.length > 12 && (
            <input
              type="search"
              className="town-filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter towns"
              aria-label="Filter towns"
            />
          )}
          {groups.map(([council, towns]) => (
            <section key={council} className="town-group">
              <h2 className="town-council">{council}</h2>
              <TownGrid towns={towns} />
            </section>
          ))}
          {!groups.length && <p className="muted small">No towns match "{filter}".</p>}
        </>
      )}
      <SiteFooter />
    </main>
  );
}
