import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { COUNTRIES, countyBySlug, countyOf, type County } from "../../shared/counties";
import type { DiscoveryBox, FsaAuthority, GoogleCandidate, MergeCandidate } from "../../shared/types";
import { api } from "../api";
import { useAuth } from "../auth";
import { AdminLayout } from "../components/AdminLayout";
import { KIND_LABELS } from "../venues";

/** Google searches allowed per area in one check (each is a paid Nearby Search). */
const MAX_CELLS = 250;
/** Don't split cells smaller than about 250 m. */
const MIN_CELL_DEG = 0.0025;

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB");

/**
 * Admin: build the pub directory, one council area at a time.
 * 1. Import: load the area's licensed premises from the Food Standards Agency.
 * 2. Google check: search Google for every pub, bar, taproom and nightclub in the area, confirm the
 *    matching FSA records and hide the rest. Google finds with no FSA record are listed to add by hand.
 */
export function AdminVenuesPage() {
  const { isAdmin } = useAuth();
  const [authorities, setAuthorities] = useState<FsaAuthority[] | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [findsFor, setFindsFor] = useState<FsaAuthority | null>(null);
  const stopRef = useRef(false);
  const [mergeVersion, setMergeVersion] = useState(0);
  const [params, setParams] = useSearchParams();
  const countySlug = params.get("county");
  const county = countySlug === "other" ? null : countyBySlug(countySlug);
  const chooseCounty = (slug: string) => {
    const next = new URLSearchParams(params);
    if (slug) next.set("county", slug);
    else next.delete("county");
    setParams(next);
  };

  useEffect(() => {
    if (!isAdmin) return;
    api
      .fsaAuthorities()
      .then(setAuthorities)
      .catch((err: Error) => setError(err.message));
  }, [isAdmin]);

  /** Typing searches every area; otherwise the chosen county's areas. */
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const all = authorities ?? [];
    if (f) return all.filter((a) => a.name.toLowerCase().includes(f));
    if (!countySlug) return [];
    return all.filter((a) => (countyOf(a.name)?.slug ?? "other") === countySlug);
  }, [authorities, filter, countySlug]);

  /** Each county with its council areas and how far we've got with them. */
  const counties = useMemo(() => {
    const rows = new Map<string, { county: County | null; areas: FsaAuthority[] }>();
    for (const a of authorities ?? []) {
      const c = countyOf(a.name);
      const key = c?.slug ?? "other";
      const row = rows.get(key) ?? { county: c, areas: [] };
      row.areas.push(a);
      rows.set(key, row);
    }
    return [...rows.entries()]
      .sort((a, b) => (a[1].county?.name ?? "~").localeCompare(b[1].county?.name ?? "~"))
      .map(([slug, r]) => ({
        slug,
        name: r.county?.name ?? "Other areas",
        country: r.county?.country ?? "Other",
        areas: r.areas.length,
        imported: r.areas.filter((a) => a.importedAt).length,
        checked: r.areas.filter((a) => a.discoveredAt).length,
      }));
  }, [authorities]);
  const countyStatus = (c: { areas: number; imported: number; checked: number }) =>
    c.imported === 0
      ? `${c.areas} ${c.areas === 1 ? "area" : "areas"}, none imported`
      : `${c.imported} of ${c.areas} imported · ${c.checked} Google-checked`;
  const countyName = county?.name ?? (countySlug === "other" ? "Other areas" : null);
  const imported = (authorities ?? []).filter((a) => a.importedAt);
  const checked = imported.filter((a) => a.discoveredAt);
  const totalVenues = imported.reduce((n, a) => n + a.venueCount, 0);
  const note = (line: string) => setLog((l) => [line, ...l].slice(0, 30));
  const patch = (id: number, change: Partial<FsaAuthority>) =>
    setAuthorities((list) => list?.map((x) => (x.id === id ? { ...x, ...change } : x)) ?? null);

  async function importOne(a: FsaAuthority): Promise<boolean> {
    setBusy(a.id);
    setProgress(`${a.name}: importing from the Food Standards Agency…`);
    try {
      const r = await api.importAuthority(a.id);
      note(
        `${r.name}: ${r.total} FSA records (${r.added} new, ${r.updated} updated${r.closed ? `, ${r.closed} gone` : ""})` +
          (r.possibleMerges ? `; ${r.possibleMerges} possible rename(s) or takeover(s) to check above` : ""),
      );
      if (r.possibleMerges) setMergeVersion((v) => v + 1);
      patch(a.id, { importedAt: new Date().toISOString(), venueCount: r.total });
      return true;
    } catch (err) {
      note(`${a.name}: import failed: ${(err as Error).message}`);
      return false;
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  /** Searches the area cell by cell, splitting busy cells (Google returns at most 20 per search). */
  async function checkOne(a: FsaAuthority): Promise<boolean> {
    setBusy(a.id);
    try {
      const { startedAt, cells } = await api.discoveryPlan(a.id);
      const queue: DiscoveryBox[] = [...cells];
      let searches = 0;
      let found = 0;
      while (queue.length && searches < MAX_CELLS && !stopRef.current) {
        const cell = queue.shift()!;
        searches++;
        setProgress(`${a.name}: Google search ${searches} (${queue.length} to go)…`);
        const r = await api.discoverCell(a.id, cell);
        found += r.found;
        if (r.saturated && cell.north - cell.south > MIN_CELL_DEG) {
          const midLat = (cell.south + cell.north) / 2;
          const midLng = (cell.west + cell.east) / 2;
          queue.push(
            { south: cell.south, west: cell.west, north: midLat, east: midLng },
            { south: cell.south, west: midLng, north: midLat, east: cell.east },
            { south: midLat, west: cell.west, north: cell.north, east: midLng },
            { south: midLat, west: midLng, north: cell.north, east: cell.east },
          );
        }
      }
      if (queue.length) {
        note(`${a.name}: stopped after ${searches} Google searches; not finished, so nothing was hidden. Try again.`);
        return false;
      }
      const r = await api.finishDiscovery(a.id, startedAt);
      note(
        `${a.name}: Google confirmed ${r.verified} pubs/bars (${searches} searches), hid ${r.hidden} non-pubs` +
          (r.candidates ? `, ${r.candidates} Google finds to check` : ""),
      );
      patch(a.id, { discoveredAt: new Date().toISOString(), candidates: r.candidates });
      if (r.candidates) {
        // Many "finds" are pubs the FSA files as restaurants or hotels: look them up there.
        setProgress(`${a.name}: matching Google finds with other FSA records…`);
        const m = await matchAllFinds(a.id);
        note(
          `${a.name}: ${m.added + m.linked} Google finds matched to FSA records and listed; ${m.left} left to check by hand` +
            (m.namesToCheck ? `; ${companyNames(m.namesToCheck)} to check (Pubs → "Added by matching")` : ""),
        );
        patch(a.id, { candidates: m.left });
      }
      return true;
    } catch (err) {
      note(`${a.name}: Google check failed: ${(err as Error).message}`);
      return false;
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  /** Adds the pubs and bars Overture Maps knows that we don't (hidden until published). */
  async function overtureOne(a: FsaAuthority): Promise<boolean> {
    setBusy(a.id);
    setProgress(`${a.name}: matching Overture Maps places…`);
    try {
      const scan = await api.overtureScan(a.id);
      let fromFsa = 0;
      let fromOverture = 0;
      let left = scan.finds;
      for (let i = 0; i < 200 && !stopRef.current; i++) {
        setProgress(`${a.name}: adding Overture finds (${left} to go)…`);
        const r = await api.overtureAdd(a.id, scan.release);
        fromFsa += r.fromFsa;
        fromOverture += r.fromOverture;
        left = r.remaining;
        if (r.remaining === 0 || r.checked === 0) break;
      }
      const added = fromFsa + fromOverture;
      note(
        `${a.name}: Overture Maps has ${scan.inArea} pubs and bars here; ${scan.inArea - scan.finds} were already ours` +
          (added
            ? `. Added ${added} new (${fromFsa} found in the FSA under another category, ${fromOverture} from Overture), hidden until you publish them (Pubs → "New, not checked yet")`
            : ". Nothing new to add") +
          (left ? `. Stopped with ${left} still to add: press Overture again.` : ""),
      );
      if (!left) patch(a.id, { overtureAt: new Date().toISOString() });
      return left === 0;
    } catch (err) {
      note(`${a.name}: Overture failed: ${(err as Error).message}`);
      return false;
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  /** Imports and checks every area not done yet: in one county (by slug) or everywhere. */
  async function runAll(onlyNew: boolean, inCounty: string | null = null) {
    const queue = (authorities ?? []).filter(
      (a) =>
        (!onlyNew || !a.importedAt || !a.discoveredAt) &&
        (!inCounty || (countyOf(a.name)?.slug ?? "other") === inCounty),
    );
    if (!queue.length) return;
    if (
      !window.confirm(
        `Import and Google-check ${queue.length} council ${queue.length === 1 ? "area" : "areas"}? This takes a while; keep this page open.`,
      )
    ) {
      return;
    }
    stopRef.current = false;
    setRunningAll(true);
    for (const a of queue) {
      if (stopRef.current) break;
      // Overture before Google, so Google's check also confirms (and links) the pubs Overture added.
      const ok = (await importOne(a)) && (await overtureOne(a)) && (await checkOne(a));
      if (!ok && !stopRef.current && !window.confirm(`${a.name} didn't finish. Carry on with the rest?`)) break;
    }
    setRunningAll(false);
  }

  return (
    <AdminLayout title="Imports">
      <header className="admin-intro">
        <p className="muted small">
          For each council area: <strong>Import</strong> loads its licensed premises from the Food Standards Agency,{" "}
          <strong>Overture</strong> adds the pubs and bars the FSA doesn't list (from Overture Maps' free open data:
          pubs that don't serve food, bars filed under the kitchen's name), then <strong>Google check</strong> searches
          Google for every pub, bar, taproom and nightclub there and marks which are confirmed. Nothing goes public
          until you publish it. Each Google check costs roughly £1 in Google searches.{" "}
          <Link to="/pubs">See the directory ›</Link>
        </p>
        <p className="small">
          <strong>{imported.length}</strong> of {authorities?.length ?? "…"} areas imported ·{" "}
          <strong>{checked.length}</strong> checked with Google · <strong>{totalVenues.toLocaleString()}</strong> FSA
          records
        </p>
        <p className="small muted">
          Areas are re-imported from the Food Standards Agency automatically every 30 days. New venues found then aren't
          listed until you approve them (Pubs → "New, not checked yet") or run the area's Google check again.
        </p>
      </header>

      <p className="small muted" key={mergeVersion}>
        Possible renames and takeovers found by an import wait in <Link to="/admin/review">To review</Link>.
      </p>

      <div className="public-actions">
        <button
          className="btn btn-primary btn-small"
          onClick={() => runAll(true)}
          disabled={runningAll || busy !== null}
        >
          Import and check all remaining areas
        </button>
        {(runningAll || busy !== null) && (
          <button className="text-btn danger" onClick={() => (stopRef.current = true)}>
            Stop
          </button>
        )}
      </div>
      {progress && <p className="small import-progress">{progress}</p>}
      {error && <p className="error">{error}</p>}
      {log.length > 0 && (
        <ol className="import-log" aria-live="polite">
          {log.slice(0, 10).map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>
      )}

      {findsFor && (
        <GoogleFinds
          area={findsFor}
          onClose={() => setFindsFor(null)}
          onChange={(n) => patch(findsFor.id, { candidates: n })}
        />
      )}

      <div className="county-picker">
        <label className="field">
          <span>County</span>
          <select
            className="select"
            value={countySlug ?? ""}
            onChange={(e) => {
              setFilter("");
              chooseCounty(e.target.value);
            }}
          >
            <option value="">Choose a county…</option>
            {[...COUNTRIES, "Other"].map((country) => {
              const list = counties.filter((c) => c.country === country);
              return list.length ? (
                <optgroup key={country} label={country}>
                  {list.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name} ({c.imported}/{c.areas})
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </select>
        </label>
        <label className="field">
          <span>Or find a council area</span>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="e.g. West Berkshire"
          />
        </label>
      </div>

      {countyName && !filter.trim() && (
        <div className="public-actions">
          <h2 className="section-title">Council areas in {countyName}</h2>
          {shown.some((a) => !a.importedAt || !a.discoveredAt) && (
            <button
              className="btn btn-ghost btn-small"
              onClick={() => runAll(true, countySlug)}
              disabled={runningAll || busy !== null}
            >
              Import and check the rest of {countyName}
            </button>
          )}
        </div>
      )}

      {!authorities ? (
        !error && <p className="muted">Loading council areas from the Food Standards Agency…</p>
      ) : !countySlug && !filter.trim() ? (
        <>
          <p className="small muted">Choose a county to see its council areas (e.g. Berkshire for Reading).</p>
          {[...COUNTRIES, "Other"].map((country) => {
            const list = counties.filter((c) => c.country === country);
            return list.length ? (
              <section key={country}>
                <h3 className="town-council">{country}</h3>
                <ul className="authority-list">
                  {list.map((c) => (
                    <li key={c.slug}>
                      <button type="button" className="account-row county-row" onClick={() => chooseCounty(c.slug)}>
                        <span className="account-row-label">
                          {c.name}
                          <small>{countyStatus(c)}</small>
                        </span>
                        <span className="chev" aria-hidden>
                          ›
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null;
          })}
        </>
      ) : !shown.length ? (
        <p className="muted small">No council areas match "{filter}".</p>
      ) : (
        <ul className="authority-list">
          {shown.map((a) => (
            <li key={a.id} className="account-row">
              <span className="account-row-label">
                {a.name}
                {filter.trim() && <span className="muted"> · {countyOf(a.name)?.name ?? "Other"}</span>}
                <small>
                  {a.importedAt ? `${a.venueCount} FSA records · imported ${date(a.importedAt)}` : "Not imported yet"}
                  {a.importedAt && (a.overtureAt ? ` · Overture ${date(a.overtureAt)}` : " · no Overture yet")}
                  {a.importedAt &&
                    (a.discoveredAt ? ` · Google-checked ${date(a.discoveredAt)}` : " · not Google-checked")}
                </small>
              </span>
              <span className="authority-actions">
                <button className="text-btn" onClick={() => importOne(a)} disabled={busy !== null || runningAll}>
                  {busy === a.id && progress?.includes("importing")
                    ? "Importing…"
                    : a.importedAt
                      ? "Refresh"
                      : "Import"}
                </button>
                {a.importedAt && (
                  <button className="text-btn" onClick={() => overtureOne(a)} disabled={busy !== null || runningAll}>
                    {a.overtureAt ? "Overture again" : "Overture"}
                  </button>
                )}
                {a.importedAt && (
                  <button className="text-btn" onClick={() => checkOne(a)} disabled={busy !== null || runningAll}>
                    {a.discoveredAt ? "Re-check" : "Google check"}
                  </button>
                )}
                {a.candidates > 0 && (
                  <button className="text-btn" onClick={() => setFindsFor(a)}>
                    {a.candidates} finds
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </AdminLayout>
  );
}

/** Google finds with no FSA record: add them (typing the name and postcode) or dismiss them. */
/** Possible renames or takeovers: a venue closed and a new FSA record appeared at the same place. */
export function MergeCandidates() {
  const [merges, setMerges] = useState<MergeCandidate[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .adminMerges()
      .then(setMerges)
      .catch((err: Error) => setError(err.message));
  }, []);

  async function act(m: MergeCandidate, action: "merge" | "dismiss") {
    setBusy(m.id);
    setError(null);
    try {
      await api.adminResolveMerge(m.id, action);
      // Merging removes the new record, so drop any other pairs that used it or the old one.
      setMerges(
        (list) =>
          list?.filter(
            (x) => x.id !== m.id && (action === "dismiss" || (x.new.slug !== m.new.slug && x.old.slug !== m.old.slug)),
          ) ?? null,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!merges?.length && !error) return null;
  return (
    <section className="card stats-card">
      <h2 className="stats-h2">Possible renames or takeovers</h2>
      <p className="muted small">
        A venue has gone from the Food Standards Agency's register and a new one has appeared at the same place. If it's
        the same pub under a new name or owner, <strong>Merge</strong> keeps the old listing (its Google link, photos,
        types and crawl history) with the new record's details, and the old web address keeps working. Anything you
        edited on the old listing, such as a name you set, stays as you had it.
      </p>
      {error && <p className="error small">{error}</p>}
      <ul className="admin-list">
        {(merges ?? []).map((m) => (
          <li key={m.id} className="admin-report">
            <div className="merge-pair">
              <span>
                <span className="small muted">Closed: </span>
                <Link to={`/v/${m.old.slug}`}>{m.old.name}</Link>
                <span className="small muted"> · {m.old.address}</span>
              </span>
              <span>
                <span className="small muted">New: </span>
                <Link to={`/v/${m.new.slug}`}>{m.new.name}</Link>
                <span className="small muted"> · {m.new.address}</span>
              </span>
              {m.distance !== null && <span className="small muted">{m.distance} m apart</span>}
            </div>
            <div className="admin-actions">
              <button className="btn btn-small btn-primary" onClick={() => act(m, "merge")} disabled={busy === m.id}>
                Merge
              </button>
              <button className="btn btn-small btn-ghost" onClick={() => act(m, "dismiss")} disabled={busy === m.id}>
                Different places
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const companyNames = (n: number) => (n === 1 ? "1 has a company-style name" : `${n} have company-style names`);

/** Runs the FSA match over every unchecked Google find in an area, a few at a time. */
async function matchAllFinds(
  authorityId: number,
  onProgress?: (done: number, remaining: number) => void,
): Promise<{ added: number; linked: number; left: number; namesToCheck: number }> {
  let added = 0;
  let namesToCheck = 0;
  let linked = 0;
  let unmatched = 0;
  let done = 0;
  for (let i = 0; i < 100; i++) {
    const r = await api.matchCandidates(authorityId);
    added += r.added;
    namesToCheck += r.namesToCheck;
    linked += r.linked;
    unmatched += r.unmatched;
    done += r.checked;
    onProgress?.(done, r.remaining);
    if (!r.remaining || !r.checked) break;
  }
  return { added, linked, left: unmatched, namesToCheck };
}

function GoogleFinds({
  area,
  onClose,
  onChange,
}: {
  area: FsaAuthority;
  onClose: () => void;
  onChange: (n: number) => void;
}) {
  const [finds, setFinds] = useState<GoogleCandidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .googleCandidates(area.id)
      .then(setFinds)
      .catch((err: Error) => setError(err.message));
  }, [area.id]);

  const [matching, setMatching] = useState<string | null>(null);

  async function match() {
    setMatching("Starting…");
    setError(null);
    try {
      const m = await matchAllFinds(area.id, (done, remaining) => setMatching(`Checked ${done}, ${remaining} to go…`));
      setMatching(
        `Done: ${m.added + m.linked} matched and listed.` +
          (m.namesToCheck ? ` ${companyNames(m.namesToCheck)}: check in Pubs → "Added by matching".` : ""),
      );
      const list = await api.googleCandidates(area.id);
      setFinds(list);
      onChange(list.length);
    } catch (err) {
      setError((err as Error).message);
      setMatching(null);
    }
  }

  const remove = (placeId: string) =>
    setFinds((list) => {
      const next = list?.filter((f) => f.placeId !== placeId) ?? null;
      onChange(next?.length ?? 0);
      return next;
    });

  return (
    <section className="card venue-card" aria-label={`Google finds in ${area.name}`}>
      <div className="section-head">
        <h2 className="section-title">Google finds in {area.name}</h2>
        <button className="text-btn" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="muted small">
        Google lists these as drinking places, but they have no Food Standards Agency pub record. Many are pubs the FSA
        files as restaurants or hotels: <strong>Match with FSA records</strong> finds and lists those automatically. For
        the rest, type the name and postcode to add it (we can't copy Google's details into our database), or dismiss
        it.
      </p>
      <div className="public-actions">
        <button
          className="btn btn-primary btn-small"
          onClick={match}
          disabled={Boolean(matching) && !matching?.startsWith("Done")}
        >
          Match with FSA records
        </button>
        {matching && <span className="small muted">{matching}</span>}
      </div>
      {error && <p className="error small">{error}</p>}
      {!finds ? (
        <p className="muted small">Loading…</p>
      ) : finds.length === 0 ? (
        <p className="muted small">Nothing left to check.</p>
      ) : (
        <ul className="authority-list">
          {finds.map((f) => (
            <GoogleFind key={f.placeId} find={f} onDone={() => remove(f.placeId)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function GoogleFind({ find, onDone }: { find: GoogleCandidate; onDone: () => void }) {
  const [name, setName] = useState("");
  const [postcode, setPostcode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.addCandidate(find.placeId, name, postcode);
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function dismiss() {
    setBusy(true);
    await api.dismissCandidate(find.placeId).catch(() => undefined);
    onDone();
  }

  return (
    <li className="google-find">
      <p className="small">
        <strong>{find.place?.name ?? "Unknown place"}</strong> ·{" "}
        {KIND_LABELS[find.kind as keyof typeof KIND_LABELS] ?? find.kind}
        <br />
        <span className="muted">{find.place?.address}</span>{" "}
        {find.place?.googleMapsUri && (
          <a className="small-link" href={find.place.googleMapsUri} target="_blank" rel="noreferrer">
            Google Maps ↗
          </a>
        )}
      </p>
      <form className="google-find-form" onSubmit={add}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name"
          aria-label="Name"
          maxLength={100}
        />
        <input
          value={postcode}
          onChange={(e) => setPostcode(e.target.value)}
          placeholder="Postcode"
          aria-label="Postcode"
          maxLength={9}
        />
        <button className="btn btn-primary btn-small" disabled={busy || !name.trim() || !postcode.trim()}>
          Add
        </button>
        <button type="button" className="text-btn" onClick={dismiss} disabled={busy}>
          Dismiss
        </button>
      </form>
      {error && <p className="error small">{error}</p>}
    </li>
  );
}
