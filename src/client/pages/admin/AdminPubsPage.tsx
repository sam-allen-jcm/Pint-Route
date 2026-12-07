import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { VENUE_REPORT_REASONS, type AdminVenueRow, type VenueReport } from "../../../shared/types";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { AdminLayout } from "../../components/AdminLayout";
import { KIND_LABELS, kindsLabel } from "../../venues";

type Town = { name: string; slug: string; total: number; listed: number; checked: number };

const SHOW = [
  { value: "all", label: "All" },
  { value: "unchecked", label: "Not checked yet" },
  { value: "listed", label: "Published" },
  { value: "unlisted", label: "Not published" },
  { value: "changed", label: "Changed since you checked" },
  { value: "new", label: "Google hasn't checked yet" },
  { value: "matched", label: "Added by matching" },
  { value: "edited", label: "Edited by you" },
];

function statusBadge(v: AdminVenueRow) {
  if (v.status === "hidden") return <span className="badge">Hidden</span>;
  if (v.status === "closed") return <span className="badge">Closed</span>;
  if (v.listed) return <span className="badge public">Published</span>;
  return <span className="badge">{v.checkedAt ? "Kept hidden" : "Not published"}</span>;
}

/**
 * /admin/pubs: pick a town, then go through its pubs one at a time (/admin/pubs/:slug).
 * ?town=reading lists one town; ?q= searches every town; ?status= narrows either.
 */
export function AdminPubsPage() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const town = params.get("town");
  const q = params.get("q") ?? "";
  const show = params.get("status") ?? "all";
  const [search, setSearch] = useState(q);
  const [towns, setTowns] = useState<Town[] | null>(null);
  const [rows, setRows] = useState<AdminVenueRow[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listing = Boolean(town || q || params.get("status"));

  useEffect(() => {
    if (!isAdmin) return;
    api
      .adminTowns()
      .then(setTowns)
      .catch((err: Error) => setError(err.message));
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || !listing) return setRows(null);
    setRows(null);
    const p = new URLSearchParams(params);
    p.set("all", "1");
    api
      .adminPubs(p)
      .then((r) => setRows(r.venues))
      .catch((err: Error) => setError(err.message));
  }, [isAdmin, listing, params]);

  const setParam = (key: string, value: string) => {
    const p = new URLSearchParams(params);
    if (value && value !== "all") p.set(key, value);
    else p.delete(key);
    setParams(p, { replace: true });
  };

  const townInfo = towns?.find((t) => t.slug === town);
  const [publishing, setPublishing] = useState(false);
  // Google-confirmed pubs nobody has checked yet: the quick way to put a town live.
  const confirmed =
    rows?.filter(
      (r) =>
        !r.checkedAt && !r.listed && r.verified === 1 && r.status === "active" && !["club", "other"].includes(r.kind),
    ).length ?? 0;

  async function publishAllConfirmed() {
    if (!town || !confirm(`Publish ${confirmed} pubs in ${townInfo?.name ?? town} that Google confirmed?`)) return;
    setPublishing(true);
    try {
      await api.adminPublishConfirmed(town);
      const [list, t] = await Promise.all([api.adminPubs(new URLSearchParams({ town, all: "1" })), api.adminTowns()]);
      setRows(list.venues);
      setTowns(t);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPublishing(false);
    }
  }
  const firstUnchecked = rows?.find((r) => !r.checkedAt);
  const context = town ? `?town=${town}` : "";

  return (
    <AdminLayout title={townInfo ? `Pubs in ${townInfo.name}` : "Pubs"}>
      {error && <p className="banner banner-error">{error}</p>}
      {!listing && <DataSources />}
      {!listing && isAdmin && <VenueReports onChanged={() => undefined} />}

      <form
        className="admin-search"
        onSubmit={(e) => {
          e.preventDefault();
          const p = new URLSearchParams();
          if (search.trim()) p.set("q", search.trim());
          setParams(p);
        }}
      >
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Find a pub by name or postcode"
          aria-label="Find a pub"
        />
        <button className="btn btn-small btn-ghost">Search</button>
      </form>

      {!listing ? (
        <>
          <h2 className="stats-h2">Go through a town</h2>
          {!towns ? (
            <p className="muted small">Loading…</p>
          ) : (
            <ul className="region-list">
              {towns.map((t) => (
                <li key={t.slug}>
                  <Link to={`/admin/pubs?town=${t.slug}`} className="crawl-link">
                    <span className="crawl-link-text">
                      <span className="crawl-link-name">{t.name}</span>
                      <span className="crawl-link-detail">
                        {t.checked} of {t.total} checked · {t.listed} published
                      </span>
                      <span className="check-progress" aria-hidden>
                        <span style={{ width: `${Math.round((t.checked / Math.max(t.total, 1)) * 100)}%` }} />
                      </span>
                    </span>
                    <span className="chev" aria-hidden>
                      ›
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="small">
            <button className="text-btn" onClick={() => setAdding((v) => !v)}>
              {adding ? "Close" : "+ Add a pub that's missing"}
            </button>
          </p>
          {adding && <AddPubForm onAdded={(slug) => navigate(`/admin/pubs/${slug}`)} />}
        </>
      ) : (
        <>
          <p className="small">
            <Link to="/admin/pubs">‹ All towns</Link>
            {townInfo && (
              <span className="muted">
                {" "}
                · {townInfo.checked} of {townInfo.total} checked
              </span>
            )}
          </p>
          <div className="admin-filters">
            <label className="sort-select">
              <span className="small muted">Show</span>
              <select className="select" value={show} onChange={(e) => setParam("status", e.target.value)}>
                {SHOW.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            {firstUnchecked && (
              <Link className="btn btn-primary btn-small" to={`/admin/pubs/${firstUnchecked.slug}${context}`}>
                Start checking ›
              </Link>
            )}
          </div>
          {town && confirmed > 0 && (
            <p className="small muted">
              In a hurry?{" "}
              <button className="text-btn" onClick={publishAllConfirmed} disabled={publishing}>
                Publish the {confirmed} pubs Google confirmed
              </button>{" "}
              without checking each one (you can still check them later).
            </p>
          )}
          {!rows ? (
            <p className="muted small">Loading…</p>
          ) : !rows.length ? (
            <p className="muted small">Nothing here.</p>
          ) : (
            <ul className="crawl-list venue-list">
              {rows.map((v) => (
                <li key={v.slug}>
                  <Link to={`/admin/pubs/${v.slug}${context}`} className="crawl-link check-row">
                    <span
                      className={`check-mark ${v.checkedAt ? "done" : ""}`}
                      aria-label={v.checkedAt ? "Checked" : "Not checked"}
                    >
                      {v.checkedAt ? "✓" : ""}
                    </span>
                    <span className="crawl-link-text">
                      <span className="crawl-link-name">{v.name}</span>
                      <span className="crawl-link-detail">
                        {kindsLabel(v.kind, v.extraKinds)}
                        {v.locality && ` · ${v.locality}`}
                        {!town && v.town && ` · ${v.town}`} {statusBadge(v)}
                      </span>
                    </span>
                    <span className="chev" aria-hidden>
                      ›
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </AdminLayout>
  );
}

/** Plain-English explanation of where each piece of pub data comes from and what updates it. */
export function DataSources() {
  return (
    <details className="card stats-card data-sources">
      <summary>Where does the pub data come from?</summary>
      <ul>
        <li>
          <span className="src-tag src-fsa">FSA</span> <strong>Food Standards Agency</strong>: name, address, village,
          town, postcode, map position and hygiene rating. <strong>Updated automatically every 30 days.</strong>{" "}
          Anything you've edited (marked <span className="src-tag src-you">You</span>) is never overwritten; the rest
          follows the FSA.
        </li>
        <li>
          <span className="src-tag src-google">Google</span> <strong>Google Maps</strong>: a suggestion of whether it's
          a pub, bar or nightclub, and the link we use to show opening hours. Only changes when you press{" "}
          <strong>Google check</strong> for an area in Imports. Opening hours are never stored: they're fetched live
          when someone asks.
        </li>
        <li>
          <span className="src-tag src-you">You</span> <strong>Your edits</strong>: anything you change here, plus the
          owner, previous names and photos. Nothing automatic changes these.
        </li>
        <li>
          <strong>Only pubs you publish are public.</strong> New pubs from updates wait until you check them, and if the
          FSA changes a pub you've checked, it shows under Show → "Changed since you checked".
        </li>
      </ul>
    </details>
  );
}

/** "Closed or changed?" reports from pub pages. */
function VenueReports({ onChanged }: { onChanged: () => void }) {
  const [reports, setReports] = useState<VenueReport[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .adminVenueReports("open")
      .then(setReports)
      .catch((err: Error) => setError(err.message));
  }, []);

  async function resolve(r: VenueReport, outcome: "dismissed" | "fixed" | "closed") {
    if (outcome === "closed" && !confirm(`Mark ${r.venueName} as closed? It leaves the directory.`)) return;
    setBusy(r.id);
    try {
      await api.adminResolveVenueReport(r.id, outcome);
      // Every open report about that venue is resolved together.
      setReports((list) => list?.filter((x) => x.venueSlug !== r.venueSlug) ?? null);
      if (outcome === "closed") onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!reports?.length && !error) return null;
  return (
    <section className="card stats-card">
      <h2 className="stats-h2">Reports from visitors</h2>
      <p className="muted small">
        From "Closed or changed?" on pub pages. Open the pub to fix its details (then press Fixed), or mark it closed.
      </p>
      {error && <p className="error small">{error}</p>}
      <ul className="admin-list">
        {(reports ?? []).map((r) => (
          <li key={r.id} className="admin-report">
            <div>
              <Link to={`/v/${r.venueSlug}`}>{r.venueName}</Link>
              {r.venueStatus && r.venueStatus !== "active" && <span className="badge">{r.venueStatus}</span>}
            </div>
            <div className="small">
              <strong>{VENUE_REPORT_REASONS[r.reason] ?? r.reason}</strong>
              {r.details && <> · “{r.details}”</>}
            </div>
            <div className="small muted">
              {r.reporter ? `@${r.reporter}` : "Someone not logged in"} ·{" "}
              {new Date(r.createdAt).toLocaleDateString("en-GB")}
            </div>
            <div className="admin-actions">
              <button className="btn btn-small btn-ghost" onClick={() => resolve(r, "fixed")} disabled={busy === r.id}>
                Fixed
              </button>
              <button
                className="btn btn-small btn-ghost"
                onClick={() => resolve(r, "dismissed")}
                disabled={busy === r.id}
              >
                Dismiss
              </button>
              {r.venueStatus === "active" && (
                <button
                  className="btn btn-small btn-danger"
                  onClick={() => resolve(r, "closed")}
                  disabled={busy === r.id}
                >
                  Mark closed
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AddPubForm({ onAdded }: { onAdded: (slug: string) => void }) {
  const [f, setF] = useState({ name: "", kind: "pub", address: "", locality: "", town: "", postcode: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.adminAddPub(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])));
      onAdded(r.slug);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card stats-card stack" aria-label="Add a pub">
      <h2 className="stats-h2">Add a pub by hand</h2>
      <p className="small muted">
        For a pub missing from the Food Standards Agency data. Its map position comes from other venues with the same
        postcode, so it must be in an area you've already imported.
      </p>
      <div className="admin-row">
        <label className="field">
          <span>Name</span>
          <input value={f.name} onChange={set("name")} maxLength={100} required />
        </label>
        <label className="field">
          <span>Type</span>
          <select className="select" value={f.kind} onChange={set("kind")}>
            {Object.entries(KIND_LABELS)
              .filter(([k]) => k !== "club" && k !== "other")
              .map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Address</span>
        <input value={f.address} onChange={set("address")} maxLength={200} />
      </label>
      <div className="admin-row">
        <label className="field">
          <span>Village or area</span>
          <input value={f.locality} onChange={set("locality")} maxLength={60} />
        </label>
        <label className="field">
          <span>Town</span>
          <input value={f.town} onChange={set("town")} maxLength={60} />
        </label>
        <label className="field">
          <span>Postcode</span>
          <input value={f.postcode} onChange={set("postcode")} maxLength={10} required />
        </label>
      </div>
      {error && <p className="error small">{error}</p>}
      <button className="btn btn-primary btn-small" disabled={busy || !f.name.trim() || !f.postcode.trim()}>
        {busy ? "Adding…" : "Add pub"}
      </button>
    </form>
  );
}
