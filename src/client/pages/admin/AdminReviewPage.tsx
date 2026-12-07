import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { ReviewField, ReviewQueue } from "../../../shared/types";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { AdminLayout, shortDate } from "../../components/AdminLayout";
import { MergeCandidates } from "../AdminVenuesPage";
import { VenueReports } from "./AdminPubsPage";

const FIELD_LABELS: Record<ReviewField, string> = {
  name: "Name",
  address: "Address",
  town: "Town",
  locality: "Village or area",
  postcode: "Postcode",
};

type Change = ReviewQueue["changes"][number];

/**
 * /admin/review: everything about the pub directory waiting for a decision. Pubs you've checked or
 * published don't change by themselves: the FSA's changes wait here for "Use FSA's" or "Keep mine".
 */
export function AdminReviewPage() {
  const { isAdmin } = useAuth();
  const [queue, setQueue] = useState<ReviewQueue | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .adminReview()
      .then(setQueue)
      .catch((err: Error) => setError(err.message));
  }, []);
  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  const nothing = queue && !queue.changes.length && !queue.gone.length;

  return (
    <AdminLayout
      title="To review"
      intro={
        <>
          Pubs you've checked or published never change by themselves. When the Food Standards Agency changes one, or
          stops listing it, it waits here for you to accept the change, keep yours, or edit it. Hygiene ratings and map
          positions still update automatically.
        </>
      }
    >
      {error && <p className="banner banner-error">{error}</p>}
      {!queue ? (
        <p className="muted small">Loading…</p>
      ) : (
        <>
          <FsaChanges changes={queue.changes} onDone={load} />
          <GoneFromRegister gone={queue.gone} onDone={load} />
          <MergeCandidates />
          <VenueReports onChanged={load} />
          {nothing && <p className="notice small">✓ No changes from the FSA to review.</p>}
          {queue.unchecked.length > 0 && (
            <section className="card stats-card">
              <h2 className="stats-h2">New pubs not checked yet</h2>
              <p className="muted small">
                Found by imports and not public until you publish them. Open a town to go through them.
              </p>
              <ul className="review-towns">
                {queue.unchecked.map((t) => (
                  <li key={t.slug}>
                    <Link to={`/admin/pubs?town=${t.slug}&status=unchecked`}>{t.name}</Link>{" "}
                    <span className="muted small">
                      {t.count} {t.count === 1 ? "pub" : "pubs"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </AdminLayout>
  );
}

/** Checked/published pubs the FSA has changed: per field, use the FSA's or keep ours. */
function FsaChanges({ changes, onDone }: { changes: Change[]; onDone: () => void }) {
  if (!changes.length) return null;
  return (
    <section className="card stats-card">
      <h2 className="stats-h2">Changes from the FSA ({changes.length})</h2>
      <p className="muted small">
        The FSA's data now says something different. <strong>Use FSA's</strong> updates the pub;{" "}
        <strong>Keep mine</strong> leaves it as it is (you'll only be asked again if the FSA changes it again).
      </p>
      <div className="review-list">
        {changes.map((c) => (
          <ChangeCard key={c.slug} change={c} onDone={onDone} />
        ))}
      </div>
    </section>
  );
}

function ChangeCard({ change, onDone }: { change: Change; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Set<ReviewField>>(new Set());
  // Accepting a new name or town changes the pub's address (slug): carry on with the new one.
  const [slug, setSlug] = useState(change.slug);
  const left = change.fields.filter((f) => !done.has(f.field));

  async function resolve(accept: ReviewField[], keep: ReviewField[]) {
    setBusy(true);
    setError(null);
    try {
      const result = await api.adminResolveChanges(slug, accept, keep);
      setSlug(result.slug);
      const next = new Set([...done, ...accept, ...keep]);
      setDone(next);
      // A new name or town gives the pub a new address, so reload once this card is finished.
      if (change.fields.every((f) => next.has(f.field))) onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!left.length) return null;
  return (
    <article className="review-card">
      <header className="review-card-head">
        <div>
          <Link to={`/admin/pubs/${slug}`} className="venue-table-name">
            {change.name}
          </Link>
          <span className="small muted">
            {change.town && ` · ${change.town}`}
            {change.changedAt && ` · changed ${shortDate(change.changedAt)}`}
          </span>{" "}
          {change.published ? (
            <span className="badge public">Published</span>
          ) : (
            <span className="badge">Kept hidden</span>
          )}
        </div>
        <div className="admin-actions">
          {left.length > 1 && (
            <>
              <button
                className="btn btn-small btn-primary"
                disabled={busy}
                onClick={() =>
                  resolve(
                    left.map((f) => f.field),
                    [],
                  )
                }
              >
                Use all FSA's
              </button>
              <button
                className="btn btn-small btn-ghost"
                disabled={busy}
                onClick={() =>
                  resolve(
                    [],
                    left.map((f) => f.field),
                  )
                }
              >
                Keep all mine
              </button>
            </>
          )}
          <Link className="btn btn-small btn-plain" to={`/admin/pubs/${slug}`}>
            Edit myself
          </Link>
        </div>
      </header>
      <table className="review-diff">
        <thead>
          <tr>
            <th />
            <th>Yours now</th>
            <th>FSA now says</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {left.map((f) => (
            <tr key={f.field}>
              <th scope="row">{FIELD_LABELS[f.field]}</th>
              <td className="diff-ours">{f.ours ?? <span className="muted">(blank)</span>}</td>
              <td className="diff-fsa">{f.fsa ?? <span className="muted">(blank)</span>}</td>
              <td>
                <div className="admin-actions">
                  <button className="btn btn-small btn-primary" disabled={busy} onClick={() => resolve([f.field], [])}>
                    Use FSA's
                  </button>
                  <button className="btn btn-small btn-ghost" disabled={busy} onClick={() => resolve([], [f.field])}>
                    Keep mine
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {left.some((f) => f.field === "name") && (
        <p className="small muted">
          Using the FSA's name keeps the current one as a previous name (unless it's a company name).
        </p>
      )}
      {error && <p className="error small">{error}</p>}
    </article>
  );
}

/** Checked/published pubs the FSA no longer lists: closed, or keep open. */
function GoneFromRegister({ gone, onDone }: { gone: ReviewQueue["gone"]; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!gone.length) return null;

  async function act(slug: string, name: string, action: "close" | "keep_open") {
    if (action === "close" && !confirm(`Mark ${name} as closed? It leaves the directory.`)) return;
    setBusy(slug);
    setError(null);
    try {
      await api.adminResolveGone(slug, action);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card stats-card">
      <h2 className="stats-h2">No longer on the FSA's register ({gone.length})</h2>
      <p className="muted small">
        Usually it has closed, but sometimes the FSA just re-registers it (then it also shows under "Possible renames or
        takeovers"). It stays as it is until you decide.
      </p>
      {error && <p className="error small">{error}</p>}
      <ul className="admin-list">
        {gone.map((g) => (
          <li key={g.slug} className="admin-report">
            <div>
              <Link to={`/admin/pubs/${g.slug}`}>{g.name}</Link>
              <span className="small muted">
                {g.town && ` · ${g.town}`} · missing since {shortDate(g.since)}
              </span>{" "}
              {g.published && <span className="badge public">Published</span>}
            </div>
            <div className="admin-actions">
              <button
                className="btn btn-small btn-danger"
                disabled={busy === g.slug}
                onClick={() => act(g.slug, g.name, "close")}
              >
                Mark closed
              </button>
              <button
                className="btn btn-small btn-ghost"
                disabled={busy === g.slug}
                onClick={() => act(g.slug, g.name, "keep_open")}
              >
                Keep open
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
