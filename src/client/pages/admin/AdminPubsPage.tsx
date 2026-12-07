import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  VENUE_REPORT_REASONS,
  type AdminVenueRow,
  type FsaAuthority,
  type VenueDetails,
  type VenueReport,
} from "../../../shared/types";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { AdminLayout, MoreButton } from "../../components/AdminLayout";
import { VenueAdminPanel } from "../../components/VenueAdminPanel";
import { KIND_LABELS, kindsLabel } from "../../venues";

const STATUSES = [
  { value: "all", label: "All" },
  { value: "listed", label: "Listed" },
  { value: "unlisted", label: "Not listed" },
  { value: "new", label: "New, not checked yet" },
  { value: "matched", label: "Added by matching (check names)" },
  { value: "hidden", label: "Hidden" },
  { value: "edited", label: "Edited by hand" },
  { value: "closed", label: "Closed" },
];

function statusOf(v: AdminVenueRow) {
  if (v.status === "hidden") return <span className="badge">Hidden</span>;
  if (v.status === "closed") return <span className="badge">Closed</span>;
  if (v.listed) return <span className="badge public">Listed</span>;
  return <span className="badge">Not listed</span>;
}

/** /admin/pubs: every venue in our database, with filters, bulk actions, inline editing and manual adds. */
export function AdminPubsPage() {
  const { isAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [rows, setRows] = useState<AdminVenueRow[]>([]);
  const [total, setTotal] = useState(0);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [areas, setAreas] = useState<FsaAuthority[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ slug: string; venue: VenueDetails | null } | null>(null);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const status = params.get("status") ?? "all";
  const kind = params.get("kind") ?? "";
  const authority = params.get("authority") ?? "";

  const setParam = (key: string, value: string) => {
    const p = new URLSearchParams(params);
    if (value && value !== "all") p.set(key, value);
    else p.delete(key);
    setParams(p, { replace: true });
  };

  async function load(page: number) {
    setBusy(true);
    setError(null);
    try {
      const p = new URLSearchParams(params);
      p.set("page", String(page));
      const r = await api.adminPubs(p);
      setRows((list) => (page === 0 ? r.venues : [...list, ...r.venues]));
      setTotal(r.total);
      setNext(r.nextPage);
      if (page === 0) setSelected(new Set());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (isAdmin) load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, params]);

  useEffect(() => {
    if (!isAdmin) return;
    api
      .fsaAuthorities()
      .then((list) => setAreas(list.filter((a) => a.importedAt)))
      .catch(() => undefined);
  }, [isAdmin]);

  function search(e: FormEvent) {
    e.preventDefault();
    setParam("q", q.trim());
  }

  function toggle(slug: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(slug)) n.delete(slug);
      else n.add(slug);
      return n;
    });
  }

  async function bulk(action: "approve" | "hide" | "show") {
    if (!selected.size) return;
    if (action === "hide" && !confirm(`Hide ${selected.size} venue(s) from the directory?`)) return;
    setBusy(true);
    try {
      const r = await api.adminBulkPubs([...selected], action);
      setMessage(`${r.changed} venue(s) updated ✓`);
      await load(0);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function edit(slug: string) {
    if (editing?.slug === slug) return setEditing(null);
    setEditing({ slug, venue: null });
    try {
      setEditing({ slug, venue: await api.getVenue(slug) });
    } catch (err) {
      setError((err as Error).message);
      setEditing(null);
    }
  }

  function saved(v: VenueDetails) {
    // A new name or town changes its address (slug), so match on the one it had.
    const before = editing?.slug ?? v.slug;
    setEditing({ slug: v.slug, venue: v });
    setRows((list) =>
      list.map((r) =>
        r.slug === before
          ? {
              ...r,
              slug: v.slug,
              name: v.name,
              kind: v.kind,
              extraKinds: v.extraKinds,
              town: v.town,
              locality: v.locality,
              postcode: v.postcode,
              listed: v.listed,
              status: v.hidden ? "hidden" : r.status === "hidden" ? "active" : r.status,
              adminLocked: true,
            }
          : r,
      ),
    );
  }

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.slug));

  return (
    <AdminLayout
      title="Pubs"
      intro={
        <>
          Everything in the Pint Route database. Edits are locked so re-imports keep them. Only <em>listed</em> venues
          are public. To bring in a whole council area, use <Link to="/admin/imports">Imports</Link>.
        </>
      }
    >
      {isAdmin && <VenueReports onChanged={() => load(0)} />}
      <div className="admin-filters">
        <form onSubmit={search} className="admin-search">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name, town or postcode"
            aria-label="Search pubs"
          />
          <button className="btn btn-small btn-ghost">Search</button>
        </form>
        <select
          className="select"
          value={status}
          onChange={(e) => setParam("status", e.target.value)}
          aria-label="Status"
        >
          {STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <select className="select" value={kind} onChange={(e) => setParam("kind", e.target.value)} aria-label="Type">
          <option value="">Any type</option>
          {Object.entries(KIND_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          className="select"
          value={authority}
          onChange={(e) => setParam("authority", e.target.value)}
          aria-label="Council area"
        >
          <option value="">All areas</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <button className="btn btn-primary btn-small" onClick={() => setAdding((v) => !v)}>
          {adding ? "Close" : "+ Add a pub"}
        </button>
      </div>

      {adding && (
        <AddPubForm
          onAdded={(slug) => {
            setAdding(false);
            setMessage("Added ✓ It's listed straight away.");
            setParam("q", "");
            edit(slug);
            load(0);
          }}
        />
      )}

      {error && <p className="banner banner-error">{error}</p>}
      {message && <p className="success small">{message}</p>}

      <div className="admin-bulk">
        <span className="small muted">
          {total.toLocaleString()} venue{total === 1 ? "" : "s"}
          {selected.size > 0 && ` · ${selected.size} selected`}
        </span>
        {selected.size > 0 && (
          <>
            <button className="btn btn-small btn-ghost" onClick={() => bulk("approve")} disabled={busy}>
              Approve / list
            </button>
            <button className="btn btn-small btn-ghost" onClick={() => bulk("hide")} disabled={busy}>
              Hide
            </button>
          </>
        )}
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.slug)))}
                />
              </th>
              <th>Name</th>
              <th>Type</th>
              <th>Town</th>
              <th>Postcode</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => (
              <PubRow
                key={v.slug}
                v={v}
                checked={selected.has(v.slug)}
                onToggle={() => toggle(v.slug)}
                onEdit={() => edit(v.slug)}
                editing={editing?.slug === v.slug ? (editing.venue ?? "loading") : null}
                onSaved={saved}
              />
            ))}
          </tbody>
        </table>
        {!busy && !rows.length && <p className="muted small">No venues match.</p>}
      </div>
      <MoreButton next={next} busy={busy} onMore={() => next !== null && load(next)} />
    </AdminLayout>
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

function PubRow({
  v,
  checked,
  onToggle,
  onEdit,
  editing,
  onSaved,
}: {
  v: AdminVenueRow;
  checked: boolean;
  onToggle: () => void;
  onEdit: () => void;
  editing: VenueDetails | "loading" | null;
  onSaved: (v: VenueDetails) => void;
}) {
  return (
    <>
      <tr className={editing ? "admin-open" : ""}>
        <td>
          <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Select ${v.name}`} />
        </td>
        <td>
          <Link to={`/v/${v.slug}`}>{v.name}</Link>
          {v.adminLocked && (
            <span className="small muted" title="Edited by hand">
              {" "}
              ✎
            </span>
          )}
          {v.source === "admin" && <span className="small muted"> (added)</span>}
          {v.locality && <div className="small muted">{v.locality}</div>}
        </td>
        <td>{kindsLabel(v.kind, v.extraKinds)}</td>
        <td>{v.town ?? "–"}</td>
        <td>{v.postcode ?? "–"}</td>
        <td>
          {statusOf(v)}
          {!v.googleLinked && v.status === "active" && <div className="small muted">not on Google</div>}
        </td>
        <td>
          <button className="text-btn" onClick={onEdit}>
            {editing ? "Close" : "Edit"}
          </button>
        </td>
      </tr>
      {editing && (
        <tr className="admin-edit-row">
          <td colSpan={7}>
            {editing === "loading" ? (
              <p className="muted small">Loading…</p>
            ) : (
              <VenueAdminPanel venue={editing} onSaved={onSaved} />
            )}
          </td>
        </tr>
      )}
    </>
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
