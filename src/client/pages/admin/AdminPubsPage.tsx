import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  REJECT_REASONS,
  VENUE_REPORT_REASONS,
  type AdminVenueRow,
  type RejectReason,
  type VenueReport,
} from "../../../shared/types";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { AdminLayout } from "../../components/AdminLayout";
import { KIND_LABELS } from "../../venues";

type Town = { name: string; slug: string; total: number; listed: number; checked: number };

function statusBadge(v: AdminVenueRow) {
  if (v.status === "hidden") return <span className="badge badge-rejected">Rejected</span>;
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
    // The whole town (or search) is loaded; the table's filters narrow it on the page.
    const p = new URLSearchParams();
    if (town) p.set("town", town);
    if (q) p.set("q", q);
    p.set("all", "1");
    api
      .adminPubs(p)
      .then((r) => setRows(r.venues))
      .catch((err: Error) => setError(err.message));
    // Only a new town or search reloads; filter changes don't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, listing, town, q]);

  /** Fetches the list (and the towns' progress) again after a change, keeping the table on screen. */
  async function reload() {
    const p = new URLSearchParams();
    if (town) p.set("town", town);
    if (q) p.set("q", q);
    p.set("all", "1");
    const [list, t] = await Promise.all([api.adminPubs(p), api.adminTowns()]);
    setRows(list.venues);
    setTowns(t);
  }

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
            <VenueTable rows={rows} context={context} showTown={!town} onChanged={reload} />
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
          Anything you've edited (marked <span className="src-tag src-you">You</span>) is never overwritten. Pubs you
          haven't checked follow the FSA; on pubs you've checked or published, the FSA's changes wait in{" "}
          <Link to="/admin/review">To review</Link> for you to accept or keep yours (hygiene ratings and map positions
          still update).
        </li>
        <li>
          <span className="src-tag src-google">Google</span> <strong>Google Maps</strong>: a suggestion of whether it's
          a pub, bar or nightclub, and the link we use to show opening hours. Only changes when you press{" "}
          <strong>Google check</strong> for an area in Imports. Opening hours are never stored: they're fetched live
          when someone asks.
        </li>
        <li>
          <span className="src-tag src-overture">Overture</span> <strong>Overture Maps</strong>: free open data on
          places (from Meta, Microsoft, Foursquare and others), used for pubs and bars the FSA doesn't list. It adds them
          hidden when you press <strong>Overture</strong> for an area in Imports (and again with each automatic monthly
          update once you have). They're messier than the FSA's: check the name and address before publishing. Pubs
          from Overture you haven't checked follow its updates; once you've checked or published one, it never changes
          by itself.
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
export function VenueReports({ onChanged }: { onChanged: () => void }) {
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

type Filter = {
  key: string;
  label: string;
  /** Used when the address doesn't say (rejected venues are left out unless asked for). */
  defaultValue?: string;
  options: { value: string; label: string; test: (v: AdminVenueRow) => boolean }[];
};

/** Kept hidden: checked, open, and not published (rejected ones are separate). */
const isHidden = (v: AdminVenueRow) => v.status === "active" && !v.listed && Boolean(v.checkedAt);

/** The table's filters. Each is kept in the address (?pub=yes&chk=no), so a filtered view can be bookmarked. */
const FILTERS: Filter[] = [
  {
    key: "open",
    label: "Trading",
    options: [
      { value: "yes", label: "Open", test: (v) => v.status !== "closed" },
      { value: "no", label: "Closed", test: (v) => v.status === "closed" },
    ],
  },
  {
    key: "pub",
    label: "Published",
    options: [
      { value: "yes", label: "Published", test: (v) => v.listed },
      { value: "no", label: "Not published", test: (v) => !v.listed },
    ],
  },
  {
    key: "hid",
    label: "Kept hidden",
    options: [
      { value: "yes", label: "Kept hidden", test: isHidden },
      { value: "no", label: "Not kept hidden", test: (v) => !isHidden(v) },
    ],
  },
  {
    key: "rej",
    label: "Rejected",
    defaultValue: "no",
    options: [
      { value: "no", label: "Not rejected", test: (v) => v.status !== "hidden" },
      { value: "yes", label: "Rejected", test: (v) => v.status === "hidden" },
      ...Object.entries(REJECT_REASONS).map(([value, label]) => ({
        value,
        label,
        test: (v: AdminVenueRow) => v.status === "hidden" && v.rejectReason === value,
      })),
    ],
  },
  {
    key: "chk",
    label: "Checked",
    options: [
      { value: "yes", label: "Checked", test: (v) => Boolean(v.checkedAt) },
      { value: "no", label: "Not checked", test: (v) => !v.checkedAt },
    ],
  },
  {
    key: "g",
    label: "Google says",
    options: [
      { value: "yes", label: "Drinking place", test: (v) => v.verified === 1 },
      { value: "no", label: "Not a pub", test: (v) => v.verified === 0 },
      { value: "none", label: "Not checked", test: (v) => v.verified === null },
    ],
  },
  {
    key: "kind",
    label: "Type",
    options: Object.entries(KIND_LABELS).map(([value, label]) => ({
      value,
      label,
      test: (v: AdminVenueRow) => v.kind === value,
    })),
  },
  {
    key: "more",
    label: "Other",
    options: [
      { value: "changed", label: "Changed since checked", test: (v) => v.changedSinceChecked },
      { value: "edited", label: "Edited by you", test: (v) => v.adminLocked },
      { value: "nolink", label: "No Google link", test: (v) => !v.googleLinked },
      { value: "matched", label: "Added by matching", test: (v) => v.source === "fsa_match" },
      { value: "overture", label: "From Overture (not in FSA)", test: (v) => v.source === "overture" },
    ],
  },
];

/** Older links used one ?status= filter: map those onto the new ones. */
const LEGACY: Record<string, Record<string, string>> = {
  listed: { pub: "yes" },
  unlisted: { pub: "no" },
  unchecked: { chk: "no" },
  checked: { chk: "yes" },
  changed: { more: "changed" },
  edited: { more: "edited" },
  new: { g: "none" },
  matched: { more: "matched" },
  hidden: { hid: "yes" },
};

function activeFilters(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = { ...(LEGACY[params.get("status") ?? ""] ?? {}) };
  for (const g of FILTERS) {
    const v = params.get(g.key);
    if (v && g.options.some((o) => o.value === v)) out[g.key] = v;
    else if (v !== "all" && g.defaultValue && !(g.key in out)) out[g.key] = g.defaultValue;
  }
  return out;
}

function matches(v: AdminVenueRow, active: Record<string, string>): boolean {
  return FILTERS.every((g) => {
    const want = active[g.key];
    return !want || (g.options.find((o) => o.value === want)?.test(v) ?? true);
  });
}

type SortKey = "name" | "kind" | "postcode" | "google" | "status" | "checked";

const statusRank = (v: AdminVenueRow) =>
  v.status === "closed" ? 5 : v.status === "hidden" ? 4 : v.listed ? 1 : v.checkedAt ? 3 : 2;
const googleLabel = (v: AdminVenueRow) =>
  v.verified === 1 ? "✓ Drinking place" : v.verified === 0 ? "✗ Not a pub" : "Not checked";

/**
 * A town's venues as a table: filter, sort, tick several and act on them together, or act on
 * one row (publish, keep hidden, unpublish, change its type, open the full editor).
 */
function VenueTable({
  rows,
  context,
  showTown,
  onChanged,
}: {
  rows: AdminVenueRow[];
  context: string;
  showTown: boolean;
  onChanged: () => Promise<void>;
}) {
  const [filter, setFilter] = useState("");
  const [params, setParams] = useSearchParams();
  const active = activeFilters(params);
  const setFilterParam = (key: string, value: string | null) => {
    const p = new URLSearchParams(params);
    p.delete("status"); // older links' single filter, now split into these
    for (const [k, v] of Object.entries(active)) p.set(k, v);
    // "All" for a filter with a default has to be said out loud.
    const hasDefault = FILTERS.find((g) => g.key === key)?.defaultValue;
    if (value) p.set(key, value);
    else if (hasDefault) p.set(key, "all");
    else p.delete(key);
    setParams(p, { replace: true });
  };
  const clearFilters = () => {
    const p = new URLSearchParams(params);
    p.delete("status");
    FILTERS.forEach((g) => p.delete(g.key));
    setParams(p, { replace: true });
  };
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const f = filter.trim().toLowerCase();
  const shown = rows
    .filter((v) => !f || `${v.name} ${v.address} ${v.operator ?? ""}`.toLowerCase().includes(f))
    .filter((v) => matches(v, active))
    .sort((a, b) => {
      const val = (v: AdminVenueRow): string | number => {
        switch (sort.key) {
          case "kind":
            return v.kind;
          case "postcode":
            return v.postcode ?? "";
          case "google":
            return v.verified ?? 0.5;
          case "status":
            return statusRank(v);
          case "checked":
            return v.checkedAt ?? "";
          default:
            return v.name.toLowerCase().replace(/^the /, "");
        }
      };
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  const allShownSelected = shown.length > 0 && shown.every((v) => selected.has(v.slug));

  function header(key: SortKey, label: string) {
    const on = sort.key === key;
    return (
      <th aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
        <button
          type="button"
          className="th-sort"
          onClick={() => setSort({ key, dir: on ? (sort.dir === 1 ? -1 : 1) : 1 })}
        >
          {label}
          {on ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
        </button>
      </th>
    );
  }

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const review = (v: AdminVenueRow, action: "publish" | "keep_hidden" | "unpublish") =>
    run(`${v.slug}:${action}`, () => api.adminReviewVenue(v.slug, action));
  const setKind = (v: AdminVenueRow, kind: string) =>
    run(`${v.slug}:kind`, () => api.adminUpdateVenue(v.slug, { kind }));

  async function bulk(
    action: "publish" | "keep_hidden" | "unpublish" | "close" | "reopen" | "reject" | "unreject",
    reason?: RejectReason,
  ) {
    const slugs = [...selected];
    const words = {
      publish: "Publish",
      keep_hidden: "Keep hidden",
      unpublish: "Unpublish",
      close: "Mark closed (comes off the site)",
      reopen: "Reopen",
      reject: `Reject as "${reason ? REJECT_REASONS[reason] : ""}"`,
      unreject: "Undo reject",
    }[action];
    if (!confirm(`${words}: ${slugs.length} ${slugs.length === 1 ? "pub" : "pubs"}?`)) return;
    await run(`bulk:${action}`, async () => {
      const { changed } = await api.adminBulkPubs(slugs, action, reason);
      if (action === "publish" && changed < slugs.length) {
        alert(
          `${changed} published. ${slugs.length - changed} skipped: closed, or not a pub/bar/taproom/nightclub (change the type first).`,
        );
      }
      setSelected(new Set());
    });
  }

  const toggle = (slug: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });

  return (
    <section className="venue-table-wrap">
      <div className="venue-filters" role="group" aria-label="Filters">
        {FILTERS.map((g) => (
          <div key={g.key} className="venue-filter">
            <span className="venue-filter-label small muted">{g.label}</span>
            <div className="chips">
              <button
                type="button"
                className={`chip ${active[g.key] ? "" : "on"}`}
                aria-pressed={!active[g.key]}
                onClick={() => setFilterParam(g.key, null)}
              >
                All
              </button>
              {g.options.map((o) => {
                const on = active[g.key] === o.value;
                const count = rows.filter(o.test).length;
                // Reject reasons nobody has used yet would only be clutter.
                if (g.key === "rej" && !["yes", "no"].includes(o.value) && !count && !on) return null;
                return (
                  <button
                    key={o.value}
                    type="button"
                    className={`chip ${on ? "on" : ""}`}
                    aria-pressed={on}
                    disabled={!count && !on}
                    onClick={() => setFilterParam(g.key, on ? null : o.value)}
                  >
                    {o.label} <span className="chip-count">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {Object.entries(active).some(([k, v]) => FILTERS.find((g) => g.key === k)?.defaultValue !== v) && (
          <button type="button" className="text-btn small" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>
      <div className="venue-table-tools">
        <input
          type="search"
          className="venue-table-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by name, address or owner"
          aria-label="Filter the table"
        />
        <span className="small muted">
          {shown.length} of {rows.length}
        </span>
        {selected.size > 0 && (
          <div className="venue-bulk" role="group" aria-label="Selected pubs">
            <strong className="small">{selected.size} selected</strong>
            <button className="btn btn-small btn-primary" disabled={busy !== null} onClick={() => bulk("publish")}>
              ✓ Publish
            </button>
            <button className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => bulk("keep_hidden")}>
              Keep hidden
            </button>
            <button className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => bulk("unpublish")}>
              Unpublish
            </button>
            <RejectButton disabled={busy !== null} onReject={(reason) => bulk("reject", reason)} />
            <button className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => bulk("unreject")}>
              Undo reject
            </button>
            <button className="btn btn-small btn-danger" disabled={busy !== null} onClick={() => bulk("close")}>
              Mark closed
            </button>
            <button className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => bulk("reopen")}>
              Reopen
            </button>
            <button className="text-btn small" onClick={() => setSelected(new Set())}>
              Clear
            </button>
          </div>
        )}
      </div>
      {error && <p className="error small">{error}</p>}
      <div className="table-scroll">
        <table className="venue-table">
          <thead>
            <tr>
              <th className="col-check">
                <input
                  type="checkbox"
                  aria-label="Select all shown"
                  checked={allShownSelected}
                  onChange={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      shown.forEach((v) => (allShownSelected ? next.delete(v.slug) : next.add(v.slug)));
                      return next;
                    })
                  }
                />
              </th>
              {header("name", "Name")}
              {header("kind", "Type")}
              {header("postcode", "Address")}
              {header("google", "Google says")}
              {header("status", "Status")}
              {header("checked", "Checked")}
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((v) => {
              const working = busy?.startsWith(`${v.slug}:`) ?? false;
              const publishable = v.status !== "closed" && !["club", "other"].includes(v.kind);
              return (
                <tr key={v.slug} className={selected.has(v.slug) ? "is-selected" : ""}>
                  <td className="col-check">
                    <input
                      type="checkbox"
                      aria-label={`Select ${v.name}`}
                      checked={selected.has(v.slug)}
                      onChange={() => toggle(v.slug)}
                    />
                  </td>
                  <td>
                    <Link to={`/admin/pubs/${v.slug}${context}`} className="venue-table-name">
                      {v.name}
                    </Link>
                    <div className="small muted">
                      {[v.operator, showTown ? v.town : null, v.hygieneRating && `Hygiene ${v.hygieneRating}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </td>
                  <td>
                    <select
                      className="select select-small"
                      value={v.kind}
                      disabled={working}
                      aria-label={`Type of ${v.name}`}
                      onChange={(e) => setKind(v, e.target.value)}
                    >
                      {Object.entries(KIND_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                    {v.extraKinds.length > 0 && (
                      <div className="small muted">+ {v.extraKinds.map((k) => KIND_LABELS[k]).join(", ")}</div>
                    )}
                  </td>
                  <td className="small">{v.address}</td>
                  <td className="small">
                    {googleLabel(v)}
                    {!v.googleLinked && <div className="muted">No Google link</div>}
                  </td>
                  <td>
                    {statusBadge(v)}
                    {v.status === "hidden" && v.rejectReason && (
                      <div className="small muted">{REJECT_REASONS[v.rejectReason as RejectReason]}</div>
                    )}
                    {v.changedSinceChecked && <div className="small warn-text">Changed since checked</div>}
                  </td>
                  <td className="small">
                    {v.checkedAt ? new Date(v.checkedAt).toLocaleDateString("en-GB") : <span className="muted">–</span>}
                  </td>
                  <td>
                    <div className="venue-row-actions">
                      {v.status === "hidden" ? (
                        <button
                          className="btn btn-small btn-ghost"
                          disabled={working}
                          onClick={() => run(`${v.slug}:unreject`, () => api.adminReviewVenue(v.slug, "unreject"))}
                        >
                          Undo reject
                        </button>
                      ) : v.status === "closed" ? (
                        <button
                          className="btn btn-small btn-ghost"
                          disabled={working}
                          onClick={() => run(`${v.slug}:reopen`, () => api.adminBulkPubs([v.slug], "reopen"))}
                        >
                          Reopen
                        </button>
                      ) : v.listed ? (
                        <button
                          className="btn btn-small btn-ghost"
                          disabled={working}
                          onClick={() => review(v, "unpublish")}
                        >
                          Unpublish
                        </button>
                      ) : (
                        <button
                          className="btn btn-small btn-primary"
                          disabled={working || !publishable}
                          title={publishable ? undefined : "Closed, or not a pub/bar/taproom/nightclub"}
                          onClick={() => review(v, "publish")}
                        >
                          Publish
                        </button>
                      )}
                      {!(v.checkedAt && !v.listed) && (
                        <button
                          className="btn btn-small btn-ghost"
                          disabled={working}
                          onClick={() => review(v, "keep_hidden")}
                        >
                          Keep hidden
                        </button>
                      )}
                      <Link className="btn btn-small btn-plain" to={`/admin/pubs/${v.slug}${context}`}>
                        Edit
                      </Link>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** "Reject as…": pick why it's not for Pint Route (members' club, restaurant…). */
export function RejectButton({ disabled, onReject }: { disabled?: boolean; onReject: (reason: RejectReason) => void }) {
  return (
    <select
      className="select select-small reject-select"
      value=""
      disabled={disabled}
      aria-label="Reject: not for Pint Route"
      onChange={(e) => {
        const reason = e.target.value as RejectReason;
        if (reason) onReject(reason);
      }}
    >
      <option value="">Reject as…</option>
      {Object.entries(REJECT_REASONS).map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}
