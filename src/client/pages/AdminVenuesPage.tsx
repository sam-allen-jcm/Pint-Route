import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type { DiscoveryBox, FsaAuthority, GoogleCandidate } from "../../shared/types";
import { api } from "../api";
import { useAuth } from "../auth";
import { TopNav } from "../components/TopNav";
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
  const { user, isAdmin } = useAuth();
  const [authorities, setAuthorities] = useState<FsaAuthority[] | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [findsFor, setFindsFor] = useState<FsaAuthority | null>(null);
  const stopRef = useRef(false);

  useEffect(() => {
    if (!isAdmin) return;
    api
      .fsaAuthorities()
      .then(setAuthorities)
      .catch((err: Error) => setError(err.message));
  }, [isAdmin]);

  const shown = useMemo(
    () => (authorities ?? []).filter((a) => a.name.toLowerCase().includes(filter.trim().toLowerCase())),
    [authorities, filter],
  );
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
        `${r.name}: ${r.total} FSA records (${r.added} new, ${r.updated} updated${r.closed ? `, ${r.closed} gone` : ""})`,
      );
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
      return true;
    } catch (err) {
      note(`${a.name}: Google check failed: ${(err as Error).message}`);
      return false;
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  async function runAll(onlyNew: boolean) {
    const queue = (authorities ?? []).filter((a) => !onlyNew || !a.importedAt || !a.discoveredAt);
    if (!queue.length) return;
    if (
      !window.confirm(`Import and Google-check ${queue.length} council areas? This takes a while; keep this page open.`)
    ) {
      return;
    }
    stopRef.current = false;
    setRunningAll(true);
    for (const a of queue) {
      if (stopRef.current) break;
      const ok = (await importOne(a)) && (await checkOne(a));
      if (!ok && !stopRef.current && !window.confirm(`${a.name} didn't finish. Carry on with the rest?`)) break;
    }
    setRunningAll(false);
  }

  if (user === undefined) return <main className="page center muted">Loading…</main>;
  if (!isAdmin) {
    return (
      <main className="page narrow center">
        <div className="empty">
          <h1>Not available</h1>
          <p className="muted">This page is only for the Pint Route team.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="page narrow">
      <TopNav brand />
      <header className="community-header">
        <h1>Pub database</h1>
        <p className="muted small">
          For each council area: <strong>Import</strong> loads its licensed premises from the Food Standards Agency,
          then <strong>Google check</strong> searches Google for every pub, bar, taproom and nightclub there. Only
          places Google confirms are listed; the rest are hidden. Each Google check costs roughly £1 in Google searches.{" "}
          <Link to="/pubs">See the directory ›</Link>
        </p>
        <p className="small">
          <strong>{imported.length}</strong> of {authorities?.length ?? "…"} areas imported ·{" "}
          <strong>{checked.length}</strong> checked with Google · <strong>{totalVenues.toLocaleString()}</strong> FSA
          records
        </p>
      </header>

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

      <label className="field admin-filter">
        <span>Find a council area</span>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="e.g. West Berkshire" />
      </label>

      {!authorities ? (
        !error && <p className="muted">Loading council areas from the Food Standards Agency…</p>
      ) : (
        <ul className="authority-list">
          {shown.map((a) => (
            <li key={a.id} className="account-row">
              <span className="account-row-label">
                {a.name}
                <small>
                  {a.importedAt ? `${a.venueCount} FSA records · imported ${date(a.importedAt)}` : "Not imported yet"}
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
    </main>
  );
}

/** Google finds with no FSA record: add them (typing the name and postcode) or dismiss them. */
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
        Google lists these as drinking places, but they have no Food Standards Agency record. Check each one: type its
        name and postcode to add it (we can't copy Google's details into our database), or dismiss it.
      </p>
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
