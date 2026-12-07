import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { REPORT_REASONS, type AdminCrawlRow, type AdminReport } from "../../../shared/types";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { AdminLayout, dateTime, MoreButton, shortDate } from "../../components/AdminLayout";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "public", label: "Public" },
  { value: "reported", label: "Reported" },
];

/** /admin/crawls: reports to deal with, then every crawl. */
export function AdminCrawlsPage() {
  const { isAdmin } = useAuth();
  return (
    <AdminLayout
      title="Crawls & reports"
      intro="Reports come from the Report link on crawls. Resolved reports are deleted after 12 months."
    >
      {isAdmin && (
        <>
          <Reports />
          <Crawls />
        </>
      )}
    </AdminLayout>
  );
}

function Reports() {
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    setReports(null);
    api
      .adminReports(status)
      .then(setReports)
      .catch((err: Error) => setError(err.message));
  }, [status]);

  async function resolve(r: AdminReport, outcome: "dismissed" | "unpublished" | "deleted") {
    if (outcome === "deleted" && !confirm(`Delete "${r.crawlName}" permanently? The creator loses it.`)) return;
    setBusy(r.id);
    try {
      await api.adminResolveReport(r.id, outcome);
      // Every open report about that crawl is resolved together.
      setReports((list) => list?.filter((x) => x.crawlSlug !== r.crawlSlug) ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card stats-card">
      <div className="section-head">
        <h2 className="stats-h2">Reports</h2>
        <div className="segmented" role="group" aria-label="Reports">
          {(["open", "resolved"] as const).map((s) => (
            <button key={s} className={s === status ? "on" : ""} onClick={() => setStatus(s)}>
              {s === "open" ? "Open" : "Resolved"}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="error small">{error}</p>}
      {!reports ? (
        <p className="muted small">Loading…</p>
      ) : !reports.length ? (
        <p className="muted small">{status === "open" ? "Nothing to review 🎉" : "None yet."}</p>
      ) : (
        <ul className="admin-list">
          {reports.map((r) => (
            <li key={r.id} className="admin-report">
              <div>
                {r.crawlExists ? <Link to={`/c/${r.crawlSlug}`}>{r.crawlName}</Link> : <s>{r.crawlName}</s>}
                {r.isPublic && <span className="badge public">Public</span>}
                {!r.crawlExists && <span className="small muted"> (deleted)</span>}
              </div>
              <div className="small">
                <strong>{REPORT_REASONS[r.reason] ?? r.reason}</strong>
                {r.details && <> · “{r.details}”</>}
              </div>
              <div className="small muted">
                {r.reporter ? `@${r.reporter}` : "Someone not logged in"} · {dateTime(r.createdAt)}
                {r.outcome && ` · ${r.outcome}${r.resolvedAt ? ` ${shortDate(r.resolvedAt)}` : ""}`}
              </div>
              {status === "open" && (
                <div className="admin-actions">
                  <button
                    className="btn btn-small btn-ghost"
                    onClick={() => resolve(r, "dismissed")}
                    disabled={busy === r.id}
                  >
                    Dismiss
                  </button>
                  {r.crawlExists && r.isPublic && (
                    <button
                      className="btn btn-small btn-ghost"
                      onClick={() => resolve(r, "unpublished")}
                      disabled={busy === r.id}
                    >
                      Unpublish
                    </button>
                  )}
                  {r.crawlExists && (
                    <button
                      className="btn btn-small btn-danger"
                      onClick={() => resolve(r, "deleted")}
                      disabled={busy === r.id}
                    >
                      Delete crawl
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Crawls() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [rows, setRows] = useState<AdminCrawlRow[]>([]);
  const [total, setTotal] = useState(0);
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filter = params.get("filter") ?? "all";

  async function load(page: number) {
    setBusy(true);
    try {
      const p = new URLSearchParams(params);
      p.set("page", String(page));
      const r = await api.adminCrawls(p);
      setRows((list) => (page === 0 ? r.crawls : [...list, ...r.crawls]));
      setTotal(r.total);
      setNext(r.nextPage);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const setParam = (key: string, value: string) => {
    const p = new URLSearchParams(params);
    if (value && value !== "all") p.set(key, value);
    else p.delete(key);
    setParams(p, { replace: true });
  };

  async function act(c: AdminCrawlRow, action: "unpublish" | "delete") {
    const question =
      action === "delete"
        ? `Delete "${c.name}" permanently? The creator loses it.`
        : `Take "${c.name}" out of the Community?`;
    if (!confirm(question)) return;
    try {
      await api.adminCrawlAction(c.slug, action);
      setRows((list) =>
        action === "delete"
          ? list.filter((x) => x.slug !== c.slug)
          : list.map((x) => (x.slug === c.slug ? { ...x, isPublic: false } : x)),
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="card stats-card">
      <h2 className="stats-h2">All crawls</h2>
      <div className="admin-filters">
        <form
          className="admin-search"
          onSubmit={(e) => {
            e.preventDefault();
            setParam("q", q.trim());
          }}
        >
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name, link code or @username"
            aria-label="Search crawls"
          />
          <button className="btn btn-small btn-ghost">Search</button>
        </form>
        <div className="segmented" role="group" aria-label="Filter">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              className={f.value === filter ? "on" : ""}
              onClick={() => setParam("filter", f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="error small">{error}</p>}
      <p className="small muted">{total.toLocaleString()} crawl(s)</p>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Crawl</th>
              <th>Creator</th>
              <th>Pubs</th>
              <th>Views</th>
              <th>Made</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.slug}>
                <td>
                  <Link to={`/c/${c.slug}`}>{c.name}</Link>
                  {c.isPublic && <span className="badge public">Public</span>}
                  {c.openReports > 0 && <span className="badge danger-badge">{c.openReports} report(s)</span>}
                  {c.ratingCount > 0 && <div className="small muted">{c.ratingCount} rating(s)</div>}
                </td>
                <td>{c.ownerId ? <Link to={`/admin/users/${c.ownerId}`}>@{c.owner ?? c.ownerId}</Link> : "Guest"}</td>
                <td>{c.stopCount}</td>
                <td>{c.sharedViews}</td>
                <td>{shortDate(c.createdAt)}</td>
                <td className="admin-row-actions">
                  {c.isPublic && (
                    <button className="text-btn" onClick={() => act(c, "unpublish")}>
                      Unpublish
                    </button>
                  )}
                  <button className="text-btn danger" onClick={() => act(c, "delete")}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!busy && !rows.length && <p className="muted small">No crawls match.</p>}
      </div>
      <MoreButton next={next} busy={busy} onMore={() => next !== null && load(next)} />
    </section>
  );
}
