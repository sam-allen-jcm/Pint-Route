import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { AdminUserDetail, AdminUserRow } from "../../../shared/types";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { AdminLayout, MoreButton, shortDate } from "../../components/AdminLayout";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "admins", label: "Admins" },
  { value: "unverified", label: "Email not confirmed" },
  { value: "suspended", label: "Suspended" },
];

function Badges({ u }: { u: AdminUserRow }) {
  return (
    <>
      {u.role === "admin" && <span className="badge public">Admin</span>}
      {u.suspended && <span className="badge danger-badge">Suspended</span>}
      {!u.emailVerified && <span className="badge">Unconfirmed</span>}
      {u.twoFactor && <span className="badge">2-step</span>}
    </>
  );
}

/** /admin/users: accounts, searchable. */
export function AdminUsersPage() {
  const { isAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [rows, setRows] = useState<AdminUserRow[]>([]);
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
      const r = await api.adminUsers(p);
      setRows((list) => (page === 0 ? r.users : [...list, ...r.users]));
      setTotal(r.total);
      setNext(r.nextPage);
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

  const setParam = (key: string, value: string) => {
    const p = new URLSearchParams(params);
    if (value && value !== "all") p.set(key, value);
    else p.delete(key);
    setParams(p, { replace: true });
  };

  return (
    <AdminLayout title="Users" intro="Everyone with an account. Emails are private: never share them outside the team.">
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
            placeholder="Email, username or name"
            aria-label="Search users"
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
      {error && <p className="banner banner-error">{error}</p>}
      <p className="small muted">{total.toLocaleString()} account(s)</p>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Username</th>
              <th>Email</th>
              <th>Crawls</th>
              <th>Joined</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td>
                  <Link to={`/admin/users/${u.id}`}>@{u.username ?? "(none yet)"}</Link>
                  <div className="small muted">{u.name}</div>
                </td>
                <td className="admin-email">{u.email}</td>
                <td>{u.crawlCount}</td>
                <td>{shortDate(u.createdAt)}</td>
                <td>
                  <Badges u={u} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!busy && !rows.length && <p className="muted small">No users match.</p>}
      </div>
      <MoreButton next={next} busy={busy} onMore={() => next !== null && load(next)} />
    </AdminLayout>
  );
}

/** /admin/users/:id: one account, and what you can do about it. */
export function AdminUserPage() {
  const { isAdmin, user: me } = useAuth();
  const { id } = useParams();
  const navigate = useNavigate();
  const [u, setU] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rename, setRename] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const self = me?.id === Number(id);

  useEffect(() => {
    if (!isAdmin) return;
    api
      .adminUser(Number(id))
      .then(setU)
      .catch((err: Error) => setError(err.message));
  }, [isAdmin, id]);

  async function act(action: string, question: string | null, message: string, extra: Record<string, string> = {}) {
    if (question && !confirm(question)) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      setU(await api.adminUserAction(Number(id), action, extra));
      setDone(message);
      setRename(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!u) return;
    const typed = prompt(
      `This permanently deletes @${u.username}'s account, crawls and ratings. It can't be undone.\n\nType DELETE to confirm.`,
    );
    if (typed !== "DELETE") return;
    setBusy(true);
    try {
      await api.adminDeleteUser(u.id);
      navigate("/admin/users", { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  function submitRename(e: FormEvent) {
    e.preventDefault();
    if (rename) act("rename", null, "Username changed ✓", { username: rename.trim() });
  }

  return (
    <AdminLayout title={u ? `@${u.username ?? "(no username)"}` : "User"}>
      <p className="small">
        <Link to="/admin/users">‹ All users</Link>
      </p>
      {error && <p className="banner banner-error">{error}</p>}
      {done && <p className="success small">{done}</p>}
      {u && (
        <div className="stats-two">
          <section className="card stats-card">
            <h2 className="stats-h2">Account</h2>
            <p>
              <Badges u={u} />
            </p>
            <dl className="admin-dl">
              <dt>Name (private)</dt>
              <dd>{u.name}</dd>
              <dt>Email</dt>
              <dd className="admin-email">{u.email}</dd>
              <dt>Joined</dt>
              <dd>{shortDate(u.createdAt)}</dd>
              <dt>Terms accepted</dt>
              <dd>{u.termsVersion ?? "–"}</dd>
              <dt>Ratings given</dt>
              <dd>{u.ratingsGiven}</dd>
            </dl>

            {rename !== null ? (
              <form onSubmit={submitRename} className="admin-search">
                <input
                  value={rename}
                  onChange={(e) => setRename(e.target.value)}
                  maxLength={20}
                  aria-label="New username"
                />
                <button className="btn btn-small btn-primary" disabled={busy}>
                  Save
                </button>
                <button type="button" className="text-btn" onClick={() => setRename(null)}>
                  Cancel
                </button>
              </form>
            ) : (
              <div className="admin-actions">
                <button className="btn btn-small btn-ghost" onClick={() => setRename(u.username ?? "")} disabled={busy}>
                  Rename username
                </button>
                {!u.emailVerified && (
                  <button
                    className="btn btn-small btn-ghost"
                    onClick={() =>
                      act("verify_email", "Mark this email address as confirmed?", "Email marked as confirmed ✓")
                    }
                    disabled={busy}
                  >
                    Mark email confirmed
                  </button>
                )}
                <button
                  className="btn btn-small btn-ghost"
                  onClick={() =>
                    act("logout_everywhere", "Log this user out on every device?", "Logged out everywhere ✓")
                  }
                  disabled={busy}
                >
                  Log out everywhere
                </button>
                {!self &&
                  (u.role === "admin" ? (
                    <button
                      className="btn btn-small btn-ghost"
                      onClick={() => act("remove_admin", "Remove admin access?", "No longer an admin")}
                      disabled={busy}
                    >
                      Remove admin
                    </button>
                  ) : (
                    <button
                      className="btn btn-small btn-ghost"
                      onClick={() =>
                        act(
                          "make_admin",
                          `Give @${u.username} full admin access (users' emails, deleting accounts, editing pubs)?`,
                          "Now an admin ✓",
                        )
                      }
                      disabled={busy}
                    >
                      Make admin
                    </button>
                  ))}
                {!self &&
                  (u.suspended ? (
                    <button
                      className="btn btn-small btn-ghost"
                      onClick={() => act("unsuspend", null, "Unsuspended ✓")}
                      disabled={busy}
                    >
                      Unsuspend
                    </button>
                  ) : (
                    <button
                      className="btn btn-small btn-ghost danger-text"
                      onClick={() =>
                        act(
                          "suspend",
                          "Suspend this account? They're logged out, can't log in, and their public crawls leave the Community.",
                          "Suspended",
                        )
                      }
                      disabled={busy}
                    >
                      Suspend
                    </button>
                  ))}
                {!self && (
                  <button className="btn btn-small btn-danger" onClick={remove} disabled={busy}>
                    Delete account
                  </button>
                )}
              </div>
            )}
          </section>
          <section className="card stats-card">
            <h2 className="stats-h2">Crawls ({u.crawls.length})</h2>
            {u.crawls.length ? (
              <ul className="admin-list">
                {u.crawls.map((c) => (
                  <li key={c.slug} className="admin-list-row">
                    <span>
                      <Link to={`/c/${c.slug}`}>{c.name}</Link>
                      {c.isPublic && <span className="badge public">Public</span>}
                    </span>
                    <span className="small muted">
                      {c.stopCount} pubs · {shortDate(c.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">None.</p>
            )}
          </section>
        </div>
      )}
    </AdminLayout>
  );
}
