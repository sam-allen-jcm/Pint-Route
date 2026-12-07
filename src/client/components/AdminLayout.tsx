import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { useAuth } from "../auth";

const TABS = [
  { to: "/admin", label: "Overview", end: true },
  { to: "/admin/review", label: "To review" },
  { to: "/admin/pubs", label: "Pubs" },
  { to: "/admin/imports", label: "Imports" },
  { to: "/admin/users", label: "Users" },
  { to: "/admin/crawls", label: "Crawls & reports" },
  { to: "/stats", label: "Stats" },
  { to: "/admin/log", label: "Activity log" },
];

/** The admin dashboard frame: brand, tabs, and a check that the viewer is an admin. */
export function AdminLayout({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  const { user, isAdmin } = useAuth();
  if (user === undefined) return <main className="page center muted">Loading…</main>;
  if (!isAdmin) {
    return (
      <main className="page narrow center">
        <div className="empty">
          <h1>Not available</h1>
          <p className="muted">This page is only for the Pint Route team.</p>
          <Link className="btn btn-primary" to={user ? "/" : `/login?next=${encodeURIComponent(location.pathname)}`}>
            {user ? "Back to Pint Route" : "Log in"}
          </Link>
        </div>
      </main>
    );
  }
  return (
    <main className="page stats admin-page">
      <header className="admin-top">
        <Link to="/" className="auth-brand">
          🍺 Pint Route
        </Link>
        <span className="admin-who small muted">
          Admin · @{user?.username}
          {!user?.twoFactor && (
            <>
              {" · "}
              <Link to="/account#security" className="warn-text">
                Turn on two-step login
              </Link>
            </>
          )}
        </span>
      </header>
      <nav className="admin-tabs" aria-label="Admin">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => (isActive ? "on" : "")}>
            {t.label}
          </NavLink>
        ))}
      </nav>
      <h1 className="admin-title">{title}</h1>
      {intro && <div className="muted small admin-intro">{intro}</div>}
      {children}
    </main>
  );
}

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" });
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** "Load more" pagination for the admin lists. */
export function MoreButton({ next, onMore, busy }: { next: number | null; onMore: () => void; busy: boolean }) {
  if (next === null) return null;
  return (
    <button className="btn btn-ghost btn-small admin-more" onClick={onMore} disabled={busy}>
      {busy ? "Loading…" : "Load more"}
    </button>
  );
}
