import { useEffect, useState } from "react";
import type { GoogleQuotaResponse, StatsResponse } from "../../shared/types";
import { api } from "../api";
import { AdminLayout } from "../components/AdminLayout";
import { useAuth } from "../auth";
import { countries } from "../countries";

const RANGES = [7, 30, 90] as const;

/** Daily charts: one metric each (small multiples, one hue). */
const CHARTS: { title: string; events: string[] }[] = [
  { title: "Crawls created", events: ["crawl_created"] },
  { title: "Pubs added", events: ["stop_added"] },
  { title: "Pubs ticked off", events: ["stop_visited"] },
  { title: "Shared crawls opened", events: ["shared_view"] },
  { title: "Searches", events: ["search", "search_near_me"] },
  { title: "Sign-ups", events: ["signup_total"] },
];

/** Friendly names for the events table. */
const EVENT_LABELS: Record<string, string> = {
  google_call: "Google calls (all types)",
  hours_requested: "Opening hours requested",
  crawl_created: "Crawl created",
  crawl_created_with_town: "Crawl created with a town",
  crawl_created_logged_in: "Crawl created while logged in",
  crawl_renamed: "Crawl renamed",
  crawl_area_changed: "Crawl town changed",
  crawl_deleted: "Crawl deleted",
  meeting_point_set: "Meeting point set",
  crawl_created_with_start_time: "Crawl created with a start time",
  start_time_set: "Start time set/changed",
  start_time_cleared: "Start time removed",
  meeting_point_removed: "Meeting point removed",
  stop_added: "Pub added",
  stop_removed: "Pub removed",
  stops_reordered: "Pubs reordered",
  stop_visited: "Pub ticked off",
  stop_unvisited: "Pub un-ticked",
  note_saved: "Note saved",
  search: "Search (typed)",
  search_near_me: "Search (near me)",
  shared_view: "Shared crawl opened",
  share_opened: "Share sheet opened",
  share_link_shared: "Share link sent/copied",
  edit_link_copied: "Private edit link copied",
  map_viewed: "Map tab opened",
  my_location_on: '"Show my location" turned on',
  signup: "Sign-up",
  signup_total: "New accounts",
  login: "Log in",
  venue_search: "Pub search (typed)",
  venue_search_near_me: "Pub search (near me)",
  venue_area_viewed: "Area page viewed",
  venue_viewed: "Pub page viewed",
  venues_imported: "Council area imported",
  email_verified: "Email confirmed",
  crawl_published: "Crawl made public",
  crawl_unpublished: "Crawl made private",
  crawl_copied: "Public crawl copied",
  crawl_rated: "Crawl rated",
  username_changed: "Username changed",
  password_changed: "Password changed",
  email_changed: "Email changed",
  data_exported: "Data downloaded",
  account_deleted: "Account deleted",
  verification_resent: "Confirmation email re-sent",
  login_failed: "Failed log in",
  password_reset_requested: "Password reset requested",
  password_reset_completed: "Password reset completed",
};

const fmt = (n: number) => n.toLocaleString();
const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

function sumSeries(stats: StatsResponse, events: string[]): number[] {
  return stats.days.map((_, i) => events.reduce((n, e) => n + (stats.series[e]?.[i] ?? 0), 0));
}

export function StatsPage() {
  const { isAdmin } = useAuth();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    setError(null);
    api
      .stats(days)
      .then((s) => !cancelled && setStats(s))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [days, isAdmin]);

  const countryName = new Map(countries().map((c) => [c.code, c.name]));

  return (
    <AdminLayout title="Usage stats">
      <header className="stats-header">
        <p className="muted small">
          Anonymous counts of what people do in the app. Visitors, page views and traffic sources are in{" "}
          <a href="https://dash.cloudflare.com/?to=/:account/web-analytics" target="_blank" rel="noreferrer">
            Cloudflare Web Analytics
          </a>
          .
        </p>
        <div className="segmented" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <button key={r} className={r === days ? "on" : ""} aria-pressed={r === days} onClick={() => setDays(r)}>
              {r} days
            </button>
          ))}
        </div>
      </header>

      {error && <p className="error">{error}</p>}
      {!stats ? (
        !error && <p className="muted">Loading stats…</p>
      ) : (
        <>
          <section aria-label="All-time totals">
            <h2 className="stats-h2">All time</h2>
            <div className="tiles">
              <Tile label="Accounts" value={stats.totals.users} />
              <Tile label="Crawls" value={stats.totals.crawls} />
              <Tile label="Pubs added" value={stats.totals.stops} />
              <Tile label="Pubs ticked off" value={stats.totals.visited} />
              <Tile label="Crawls opened via a share link" value={stats.totals.shared} />
            </div>
          </section>

          <GoogleUsage />
          <GoogleCalls stats={stats} days={days} />

          <section className="card stats-card">
            <h2 className="stats-h2">What happens to new crawls</h2>
            <p className="muted small">Crawls created in the last {days} days, and how far they got.</p>
            <Funnel
              steps={[
                ["Created", stats.funnel.created],
                ["Added a pub", stats.funnel.withStop],
                ["Added 2+ pubs", stats.funnel.withTwo],
                ["Opened by someone else", stats.funnel.shared],
                ["Ticked off a pub", stats.funnel.visited],
              ]}
            />
          </section>

          <section aria-label="Daily activity">
            <h2 className="stats-h2">Daily activity</h2>
            <div className="chart-grid">
              {CHARTS.map((c) => (
                <DailyChart key={c.title} title={c.title} days={stats.days} values={sumSeries(stats, c.events)} />
              ))}
            </div>
          </section>

          <div className="stats-two">
            <section className="card stats-card">
              <h2 className="stats-h2">Top countries</h2>
              <p className="muted small">New crawls, last {days} days</p>
              <RankTable
                rows={stats.countries.map((c) => [countryName.get(c.code) ?? c.code, c.count])}
                empty="No crawls yet"
              />
            </section>
            <section className="card stats-card">
              <h2 className="stats-h2">Top towns</h2>
              <p className="muted small">New crawls with a town chosen, last {days} days</p>
              <RankTable rows={stats.areas.map((a) => [a.name, a.count])} empty="No towns chosen yet" />
            </section>
          </div>

          <section className="card stats-card">
            <h2 className="stats-h2">All events</h2>
            <p className="muted small">Totals for the last {days} days</p>
            <RankTable
              rows={Object.entries(stats.series)
                .filter(([e]) => e !== "signup_total") // same as "Sign-up"
                .map(([e, v]) => [EVENT_LABELS[e] ?? e, v.reduce((a, b) => a + b, 0)] as [string, number])
                .sort((a, b) => b[1] - a[1])}
              empty="Nothing recorded yet"
            />
          </section>
        </>
      )}
    </AdminLayout>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-value">{fmt(value)}</div>
    </div>
  );
}

function Funnel({ steps }: { steps: [string, number][] }) {
  const top = steps[0][1];
  return (
    <ol className="funnel">
      {steps.map(([label, value]) => {
        const pct = top ? Math.round((value / top) * 100) : 0;
        return (
          <li key={label} className="funnel-row">
            <span className="funnel-label">{label}</span>
            <span className="funnel-track">
              <span
                className="funnel-bar"
                style={{ width: `${top ? Math.max((value / top) * 100, value ? 1.5 : 0) : 0}%` }}
              />
              <span className="funnel-value">
                {fmt(value)}
                {label !== steps[0][0] && top > 0 && <span className="muted"> · {pct}%</span>}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Single-series column chart with a hover/tap readout. */
function DailyChart({ title, days, values }: { title: string; days: string[]; values: number[] }) {
  const [active, setActive] = useState<number | null>(null);
  const total = values.reduce((a, b) => a + b, 0);
  const max = Math.max(...values, 0);
  const scale = max || 1;
  return (
    <figure className="card chart">
      <figcaption>
        <span className="chart-title">{title}</span>
        <span className="chart-readout" aria-live="polite">
          {active === null ? (
            <>
              <strong>{fmt(total)}</strong> total
            </>
          ) : (
            <>
              {dayLabel(days[active])}: <strong>{fmt(values[active])}</strong>
            </>
          )}
        </span>
      </figcaption>
      <div className="chart-plot" onMouseLeave={() => setActive(null)}>
        <span className="chart-max">{fmt(max)}</span>
        <div className="chart-cols">
          {values.map((v, i) => (
            <button
              key={days[i]}
              type="button"
              className={`col ${active === i ? "on" : ""}`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(i)}
              aria-label={`${dayLabel(days[i])}: ${v}`}
            >
              <span className="col-bar" style={{ height: v ? `${Math.max((v / scale) * 100, 3)}%` : 0 }} />
            </button>
          ))}
        </div>
      </div>
      <div className="chart-axis">
        <span>{dayLabel(days[0])}</span>
        <span>{dayLabel(days[days.length - 1])}</span>
      </div>
    </figure>
  );
}

/** Google calls we made, by price tier: shows where the Google bill comes from. */
function GoogleCalls({ stats, days }: { stats: StatsResponse; days: number }) {
  const where: Record<string, string> = { venue: "Pub pages (tapped)", crawl: "Crawls", other: "Other" };
  return (
    <section className="card stats-card">
      <h2 className="stats-h2">Google calls by type</h2>
      <p className="muted small">
        Calls Pint Route made to Google (not counting repeats served from our short cache), today and over the last{" "}
        {days} days. "Details: hours" is Google's most expensive tier; the browser's map loads aren't included (see
        Google Maps today).
      </p>
      {stats.googleCalls.length ? (
        <table className="rank-table">
          <thead>
            <tr>
              <th>Type</th>
              <th className="num">Today</th>
              <th className="num">{days} days</th>
            </tr>
          </thead>
          <tbody>
            {stats.googleCalls.map((r) => (
              <tr key={r.type}>
                <td>{r.type}</td>
                <td className="num">{fmt(r.today)}</td>
                <td className="num">{fmt(r.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted small">Nothing recorded yet (counting started with this version).</p>
      )}
      {stats.hoursRequests.length > 0 && (
        <>
          <h3 className="stats-h3">Who asked for opening hours</h3>
          <table className="rank-table">
            <tbody>
              {stats.hoursRequests.map((r) => (
                <tr key={r.type}>
                  <td>{where[r.type] ?? r.type}</td>
                  <td className="num">{fmt(r.today)} today</td>
                  <td className="num">{fmt(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function RankTable({ rows, empty }: { rows: [string, number][]; empty: string }) {
  if (!rows.length) return <p className="muted small">{empty}</p>;
  return (
    <table className="rank-table">
      <tbody>
        {rows.map(([name, count]) => (
          <tr key={name}>
            <td>{name}</td>
            <td className="num">{fmt(count)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Today's Google Maps usage against the daily limits set in Google Cloud. */
function GoogleUsage() {
  const [data, setData] = useState<GoogleQuotaResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .googleQuotas()
      .then((d) => !cancelled && setData(d))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  const resets = data?.dayStart
    ? new Date(new Date(data.dayStart).getTime() + 86_400_000).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

  return (
    <section className="card stats-card">
      <h2 className="stats-h2">Google Maps today</h2>
      {error ? (
        <p className="error small">{error}</p>
      ) : !data ? (
        <p className="muted small">Checking Google Cloud…</p>
      ) : !data.configured && !data.error ? (
        <p className="muted small">
          Not connected yet. Add a Google Cloud service-account key as the <code>GOOGLE_CLOUD_SA_KEY</code> secret (see
          the README) to see live usage and daily limits here.
        </p>
      ) : data.error && !data.dayStart ? (
        <p className="error small">{data.error}</p>
      ) : (
        <>
          {data.error && <p className="error small">{data.error}</p>}
          <p className="muted small">
            Live from Google Cloud (project <code>{data.projectId}</code>, refreshed every 5 minutes). Google's day
            resets at midnight Pacific Time{resets && <> ({resets} your time)</>}.
          </p>
          <h3 className="quota-h3">Daily limits</h3>
          {data.limits.length === 0 ? (
            <p className="muted small">
              No daily limits found. Set them in Google Cloud under <strong>IAM &amp; Admin → Quotas</strong> (filter by
              each Maps API, then edit the "per day" quotas).
            </p>
          ) : (
            <ul className="quota-list">
              {data.limits.map((q) => {
                const pct = q.limit ? Math.min(100, (q.usedToday / q.limit) * 100) : 0;
                const level = pct >= 90 ? "danger" : pct >= 70 ? "warn" : "";
                return (
                  <li key={`${q.service}|${q.quota}|${q.limitName}`} className="quota-row">
                    <div className="quota-head">
                      <span>
                        <strong>{q.service}</strong> · {q.quota}
                      </span>
                      <span className="quota-num">
                        {fmt(q.usedToday)} / {q.limit === null ? "unlimited" : fmt(q.limit)}
                        {q.limit !== null && <span className="muted"> · {Math.round(pct)}%</span>}
                      </span>
                    </div>
                    {q.limit !== null && (
                      <div className="quota-track" role="presentation">
                        <span
                          className={`quota-bar ${level}`}
                          style={{ width: `${Math.max(pct, q.usedToday ? 1 : 0)}%` }}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <h3 className="quota-h3">Requests today</h3>
          {data.requests.length === 0 ? (
            <p className="muted small">No requests yet today.</p>
          ) : (
            <table className="rank-table">
              <tbody>
                {data.requests.map((r) => (
                  <tr key={`${r.service}|${r.method}`}>
                    <td>
                      {r.service} · {r.method}
                      {r.errors > 0 && <span className="error small"> ({fmt(r.errors)} failed)</span>}
                    </td>
                    <td className="num">{fmt(r.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
