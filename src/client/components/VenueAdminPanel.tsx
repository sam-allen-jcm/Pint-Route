import { useState, type FormEvent } from "react";
import type { VenueDetails } from "../../shared/types";
import { api } from "../api";
import { KIND_LABELS } from "../venues";

/** Admins only: fix a venue's name or type, or hide it. Corrections survive re-imports. */
export function VenueAdminPanel({ venue, onSaved }: { venue: VenueDetails; onSaved: (v: VenueDetails) => void }) {
  const [name, setName] = useState(venue.name);
  const [kind, setKind] = useState<string>(venue.kind);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function save(patch: { name?: string; kind?: string; hidden?: boolean }) {
    setBusy(true);
    setMessage(null);
    try {
      onSaved(await api.adminUpdateVenue(venue.slug, patch));
      setMessage("Saved ✓ (locked, so re-imports keep it)");
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    save({ ...(name.trim() !== venue.name ? { name: name.trim() } : {}), ...(kind !== venue.kind ? { kind } : {}) });
  }

  return (
    <section className="card venue-card admin-panel" aria-label="Admin">
      <h2 className="section-title">Admin {venue.adminLocked && <span className="badge">Corrected by hand</span>}</h2>
      {venue.hidden && <p className="danger-text small">Hidden from the directory.</p>}
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        </label>
        <label className="field">
          <span>Type</span>
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <span className="hint">Clubs and "other" are left out of lists, search and the map unless filtered for.</span>
        </label>
        <div className="public-actions">
          <button
            className="btn btn-primary btn-small"
            disabled={busy || (name.trim() === venue.name && kind === venue.kind)}
          >
            Save
          </button>
          <button
            type="button"
            className="text-btn danger"
            onClick={() => save({ hidden: !venue.hidden })}
            disabled={busy}
          >
            {venue.hidden ? "Show in directory" : "Hide from directory"}
          </button>
        </div>
        {message && <p className="small">{message}</p>}
      </form>
    </section>
  );
}
