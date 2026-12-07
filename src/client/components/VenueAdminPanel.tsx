import { useState, type FormEvent } from "react";
import type { VenueDetails, VenueKind } from "../../shared/types";
import { api } from "../api";
import { VenuePhotosAdmin } from "./VenuePhotosAdmin";
import { KIND_LABELS } from "../venues";

const EXTRA_KINDS: VenueKind[] = ["pub", "bar", "taproom", "nightclub"];

type Fields = { name: string; kind: string; address: string; town: string; locality: string; postcode: string };

const fieldsOf = (v: VenueDetails): Fields => ({
  name: v.name,
  kind: v.kind,
  address: v.address ?? "",
  town: v.town ?? "",
  locality: v.locality ?? "",
  postcode: v.postcode ?? "",
});

/**
 * Admins only: edit a venue's details on the Pint Route side, or hide it. Saved changes are
 * locked, so re-importing the area keeps them. Setting it to a pub/bar/taproom/nightclub, or
 * showing it, approves it for the directory even if Google didn't confirm it.
 */
export function VenueAdminPanel({ venue, onSaved }: { venue: VenueDetails; onSaved: (v: VenueDetails) => void }) {
  const [f, setF] = useState<Fields>(() => fieldsOf(venue));
  const [extras, setExtras] = useState<VenueKind[]>(venue.extraKinds);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const original = fieldsOf(venue);
  const changed = (Object.keys(f) as (keyof Fields)[]).filter((k) => f[k].trim() !== original[k]);
  // Extra types can't include the main one.
  const cleanExtras = EXTRA_KINDS.filter((k) => extras.includes(k) && k !== f.kind);
  const extrasChanged = cleanExtras.join() !== EXTRA_KINDS.filter((k) => venue.extraKinds.includes(k)).join();
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function save(patch: Record<string, unknown>) {
    setBusy(true);
    setMessage(null);
    try {
      const updated = await api.adminUpdateVenue(venue.slug, patch);
      onSaved(updated);
      setF(fieldsOf(updated));
      setExtras(updated.extraKinds);
      setMessage("Saved ✓ (locked, so re-imports keep it)");
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    save({
      ...Object.fromEntries(changed.map((k) => [k, f[k].trim()])),
      ...(extrasChanged ? { extraKinds: cleanExtras } : {}),
    });
  }

  return (
    <section className="card venue-card admin-panel" aria-label="Admin">
      <h2 className="section-title">Admin {venue.adminLocked && <span className="badge">Edited by hand</span>}</h2>
      <p className="small muted">
        {venue.hidden
          ? "Hidden from the directory."
          : venue.listed
            ? "Listed in the directory."
            : "Not listed: Google hasn't confirmed it as a pub, or its area isn't fully imported yet."}
      </p>
      <form onSubmit={submit} className="stack">
        <label className="field">
          <span>Name</span>
          <input value={f.name} onChange={set("name")} maxLength={100} />
        </label>
        <label className="field">
          <span>Main type</span>
          <select className="select" value={f.kind} onChange={set("kind")}>
            {Object.entries(KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="field extra-kinds">
          <legend>Also a…</legend>
          <div className="chip-row">
            {EXTRA_KINDS.filter((k) => k !== f.kind).map((k) => (
              <label key={k} className="check">
                <input
                  type="checkbox"
                  checked={extras.includes(k)}
                  onChange={(e) => setExtras((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))}
                />
                <span>{KIND_LABELS[k]}</span>
              </label>
            ))}
          </div>
          <span className="hint">It shows under these filters too, e.g. a pub that's also a bar.</span>
        </fieldset>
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
            <input value={f.postcode} onChange={set("postcode")} maxLength={10} />
          </label>
        </div>
        <div className="public-actions">
          <button className="btn btn-primary btn-small" disabled={busy || (!changed.length && !extrasChanged)}>
            Save changes
          </button>
          <button
            type="button"
            className="text-btn danger"
            onClick={() => save({ hidden: !venue.hidden })}
            disabled={busy}
          >
            {venue.hidden ? "Show in directory" : "Hide from directory"}
          </button>
          {!venue.hidden && !venue.listed && (
            <button type="button" className="text-btn" onClick={() => save({ hidden: false })} disabled={busy}>
              Approve for directory
            </button>
          )}
        </div>
        {message && <p className="small">{message}</p>}
      </form>
      <VenuePhotosAdmin slug={venue.slug} photos={venue.photos} onChange={(photos) => onSaved({ ...venue, photos })} />
    </section>
  );
}
