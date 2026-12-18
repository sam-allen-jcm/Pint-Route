import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { AdminOverview, AuditEntry } from "../../../shared/types";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { AdminLayout, dateTime, MoreButton, shortDate } from "../../components/AdminLayout";

const ACTION_LABELS: Record<string, string> = {
  "venue.edit": "Edited pub",
  "venue.add": "Added pub",
  "venue.add_google_find": "Added Google find",
  "venue.dismiss_google_find": "Dismissed Google find",
  "venue.bulk_approve": "Approved pubs",
  "venue.bulk_hide": "Hid pubs",
  "venue.bulk_show": "Showed pubs",
  "area.import": "Imported area",
  "area.auto_import": "Re-imported area automatically",
  "area.fsa_match": "Matched Google finds to FSA records",
  "area.overture": "Added pubs from Overture Maps",
  "area.auto_import_failed": "Automatic re-import failed",
  "venue.merge": "Merged rename/takeover",
  "venue.merge_dismiss": "Not a rename/takeover",
  "venue.report_resolve": "Resolved pub report",
  "venue.photo_add": "Added photo",
  "venue.photo_delete": "Deleted photo",
  "venue.photo_cover": "Changed cover photo",
  "area.google_check": "Google-checked area",
  "user.verify_email": "Confirmed user's email",
  "user.suspend": "Suspended user",
  "user.unsuspend": "Unsuspended user",
  "user.make_admin": "Made admin",
  "user.remove_admin": "Removed admin",
  "user.rename": "Renamed username",
  "user.logout_everywhere": "Logged user out everywhere",
  "user.delete": "Deleted user",
  "crawl.unpublish": "Unpublished crawl",
  "crawl.delete": "Deleted crawl",
  "report.resolve": "Resolved report",
};

function target(e: AuditEntry) {
  if (!e.targetId) return null;
  if (e.targetType === "venue") return <Link to={`/v/${e.targetId}`}>{e.targetId}</Link>;
  if (e.targetType === "user") return <Link to={`/admin/users/${e.targetId}`}>user #{e.targetId}</Link>;
  if (e.targetType === "crawl") return <Link to={`/c/${e.targetId}`}>{e.targetId}</Link>;
  return <span>{e.targetId}</span>;
}

export function AuditList({ entries, full = false }: { entries: AuditEntry[]; full?: boolean }) {
  if (!entries.length) return <p className="muted small">Nothing yet.</p>;
  return (
    <ul className="admin-list">
      {entries.map((e) => (
        <li key={e.id} className="admin-list-row">
          <span>
            <strong>{ACTION_LABELS[e.action] ?? e.action}</strong> {target(e)}
            {full && e.detail && <code className="admin-detail">{e.detail}</code>}
          </span>
          <span className="small muted">
            @{e.adminName} · {dateTime(e.createdAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Tile({ label, value, sub, to }: { label: string; value: number; sub?: string; to?: string }) {
  const body = (
    <>
      <span className="tile-value">{value.toLocaleString()}</span>
      <span className="tile-label">{label}</span>
      {sub && <span className="small muted">{sub}</span>}
    </>
  );
  return to ? (
    <Link to={to} className="tile admin-tile">
      {body}
    </Link>
  ) : (
    <div className="tile admin-tile">{body}</div>
  );
}

/** /admin: what's going on, and what needs attention. */
export function AdminOverviewPage() {
  const { isAdmin } = useAuth();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    api
      .adminOverview()
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, [isAdmin]);

  return (
    <AdminLayout title="Overview">
      {error && <p className="banner banner-error">{error}</p>}
      {!data ? (
        !error && <p className="muted">Loading…</p>
      ) : (
        <>
          {data.alerts.length > 0 && (
            <ul className="admin-alerts">
              {data.alerts.map((a) => (
                <li key={a.text} className={`banner ${a.level === "warn" ? "warn-banner" : ""}`}>
                  <Link to={a.link}>{a.text} ›</Link>
                </li>
              ))}
            </ul>
          )}
          <div className="tiles admin-tiles">
            <Tile
              label="Users"
              value={data.users.total}
              sub={`+${data.users.week} this week, +${data.users.today} today`}
              to="/admin/users"
            />
            <Tile label="Crawls" value={data.crawls.total} sub={`+${data.crawls.week} this week`} to="/admin/crawls" />
            <Tile
              label="Public crawls"
              value={data.crawls.public}
              sub={`${data.crawls.ratings} ratings`}
              to="/admin/crawls?filter=public"
            />
            <Tile label="Open reports" value={data.reports.open} to="/admin/crawls" />
            <Tile
              label="Pubs published"
              value={data.venues.listed}
              sub={`${data.venues.notListed} not published`}
              to="/admin/pubs?status=listed"
            />
            <Tile
              label="Edited by hand"
              value={data.venues.edited}
              sub={`${data.venues.hidden} hidden`}
              to="/admin/pubs?status=edited"
            />
            <Tile
              label="Areas imported"
              value={data.areas.imported}
              sub={`${data.areas.checked} Google-checked`}
              to="/admin/imports"
            />
            <Tile
              label="Unconfirmed emails"
              value={data.users.unverified}
              sub={`${data.users.suspended} suspended · ${data.users.admins} admin(s)`}
              to="/admin/users?filter=unverified"
            />
          </div>

          <div className="stats-two">
            <section className="card stats-card">
              <h2 className="stats-h2">Newest users</h2>
              <ul className="admin-list">
                {data.recentUsers.map((u) => (
                  <li key={u.id} className="admin-list-row">
                    <Link to={`/admin/users/${u.id}`}>@{u.username}</Link>
                    <span className="small muted">
                      {!u.emailVerified && "unconfirmed · "}
                      {shortDate(u.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="card stats-card">
              <h2 className="stats-h2">Newest crawls</h2>
              <ul className="admin-list">
                {data.recentCrawls.map((c) => (
                  <li key={c.slug} className="admin-list-row">
                    <span>
                      <Link to={`/c/${c.slug}`}>{c.name}</Link>
                      {c.isPublic && <span className="badge public">Public</span>}
                    </span>
                    <span className="small muted">
                      {c.owner ? `@${c.owner} · ` : ""}
                      {shortDate(c.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="card stats-card">
            <h2 className="stats-h2">Recent admin actions</h2>
            <AuditList entries={data.recentAdmin} />
            <Link to="/admin/log" className="small">
              Full activity log ›
            </Link>
          </section>
        </>
      )}
    </AdminLayout>
  );
}

/** /admin/log: every admin action (kept 2 years). */
export function AdminLogPage() {
  const { isAdmin } = useAuth();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [next, setNext] = useState<number | null>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(page: number) {
    setBusy(true);
    try {
      const r = await api.adminAudit(page);
      setEntries((list) => (page === 0 ? r.entries : [...list, ...r.entries]));
      setNext(r.nextPage);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (isAdmin) load(0);
  }, [isAdmin]);

  return (
    <AdminLayout
      title="Activity log"
      intro="Every change made from the admin dashboard, newest first. Kept for 2 years."
    >
      {error && <p className="banner banner-error">{error}</p>}
      <section className="card stats-card">
        <AuditList entries={entries} full />
        <MoreButton next={entries.length ? next : null} busy={busy} onMore={() => next !== null && load(next)} />
      </section>
    </AdminLayout>
  );
}
