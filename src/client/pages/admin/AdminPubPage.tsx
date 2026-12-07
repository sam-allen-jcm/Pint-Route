import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { AdminVenueRow, Operator, VenueDetails, VenueKind } from "../../../shared/types";
import { formatVenueAddress } from "../../../shared/venueAddress";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { AdminLayout } from "../../components/AdminLayout";
import { VenuePhotosAdmin } from "../../components/VenuePhotosAdmin";
import { hygieneLabel, KIND_LABELS, kindsLabel, OPERATOR_KIND_LABELS } from "../../venues";
import { DataSources } from "./AdminPubsPage";

type Source = "FSA" | "Google" | "You";
type TextKey = "name" | "address" | "locality" | "town" | "postcode";
const EXTRA_KINDS: VenueKind[] = ["pub", "bar", "taproom", "nightclub"];

let operatorsCache: Promise<Operator[]> | null = null;

/** /admin/pubs/:slug?town=reading — one pub, field by field, then "Checked ✓" moves to the next. */
export function AdminPubPage() {
  const { isAdmin } = useAuth();
  const { slug = "" } = useParams();
  const [params] = useSearchParams();
  const town = params.get("town");
  const navigate = useNavigate();
  const [venue, setVenue] = useState<VenueDetails | null>(null);
  const [list, setList] = useState<AdminVenueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const context = town ? `?town=${town}` : "";

  useEffect(() => {
    if (!isAdmin) return;
    if (venue?.slug === slug) return; // just renamed: already showing it
    setVenue(null);
    setError(null);
    api
      .getVenue(slug)
      .then((v) => {
        if (v.slug !== slug) navigate(`/admin/pubs/${v.slug}${context}`, { replace: true });
        setVenue(v);
      })
      .catch((err: Error) => setError(err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, slug]);

  // The town's pubs, for "next" and progress.
  useEffect(() => {
    if (!isAdmin || !town) return;
    api
      .adminPubs(new URLSearchParams({ town, all: "1" }))
      .then((r) => setList(r.venues))
      .catch(() => undefined);
  }, [isAdmin, town]);

  /** Saves one change; the server answers with the updated pub. */
  async function save(patch: Record<string, unknown>) {
    if (!venue) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.adminUpdateVenue(venue.slug, patch);
      if (updated.slug !== venue.slug) {
        setList(
          (l) => l?.map((r) => (r.slug === venue.slug ? { ...r, slug: updated.slug, name: updated.name } : r)) ?? null,
        );
        navigate(`/admin/pubs/${updated.slug}${context}`, { replace: true });
      }
      setVenue(updated);
    } catch (err) {
      setError((err as Error).message);
      throw err;
    } finally {
      setSaving(false);
    }
  }

  const index = list?.findIndex((r) => r.slug === venue?.slug) ?? -1;
  const prev = list && index > 0 ? list[index - 1] : null;
  const nextUnchecked = list
    ? [...list.slice(index + 1), ...list.slice(0, Math.max(index, 0))].find(
        (r) => !r.checkedAt && r.slug !== venue?.slug,
      )
    : null;
  const next = list && index >= 0 && index < list.length - 1 ? list[index + 1] : null;
  const checkedCount = list?.filter((r) => r.checkedAt).length ?? 0;

  async function setChecked(checked: boolean) {
    if (!venue) return;
    setSaving(true);
    try {
      await api.adminCheckVenue(venue.slug, checked);
      const now = checked ? new Date().toISOString() : null;
      setList((l) => l?.map((r) => (r.slug === venue.slug ? { ...r, checkedAt: now } : r)) ?? null);
      if (checked && nextUnchecked) {
        navigate(`/admin/pubs/${nextUnchecked.slug}${context}`);
      } else {
        setVenue({
          ...venue,
          admin: venue.admin && { ...venue.admin, checkedAt: now, checkedBy: checked ? "you" : null },
        });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const a = venue?.admin;
  const textSource = (f: TextKey): Source => (a?.edited.includes(f) || a?.source === "admin" ? "You" : "FSA");

  return (
    <AdminLayout title={venue?.name ?? "Pub"}>
      <p className="small">
        <Link to={town ? `/admin/pubs?town=${town}` : "/admin/pubs"}>
          ‹ {town && venue?.town ? `Pubs in ${venue.town}` : "Pubs"}
        </Link>
        {list && (
          <span className="muted">
            {" "}
            · {checkedCount} of {list.length} checked
          </span>
        )}
        {venue && (
          <>
            {" · "}
            <Link to={`/v/${venue.slug}`}>Public page ›</Link>
          </>
        )}
      </p>
      {error && <p className="banner banner-error">{error}</p>}
      {!venue || !a ? (
        !error && <p className="muted">Loading…</p>
      ) : (
        <div className="stack pub-check">
          <Listing venue={venue} save={save} saving={saving} />

          <section className="card stats-card field-list">
            <TextField
              label="Name"
              value={venue.name}
              source={textSource("name")}
              fsa={a.fsa?.name}
              fsaKnown={Boolean(a.fsa)}
              onSave={(v, keepOld) => save({ name: v, ...(keepOld ? { keepOldName: true } : {}) })}
              onReset={() => save({ resetFields: ["name"] })}
              renameOption
            />
            <TypeField venue={venue} save={save} />
            <OwnerField venue={venue} save={save} />
            <TextField
              label="Street address"
              value={venue.address ?? ""}
              source={textSource("address")}
              fsa={a.fsa?.address}
              fsaKnown={Boolean(a.fsa)}
              onSave={(v) => save({ address: v })}
              onReset={() => save({ resetFields: ["address"] })}
              hint="Just the street lines: the village, town and postcode are added after."
            />
            <TextField
              label="Village or area"
              value={venue.locality ?? ""}
              source={textSource("locality")}
              fsa={a.fsa?.locality}
              fsaKnown={Boolean(a.fsa)}
              onSave={(v) => save({ locality: v })}
              onReset={() => save({ resetFields: ["locality"] })}
            />
            <TextField
              label="Town"
              value={venue.town ?? ""}
              source={textSource("town")}
              fsa={a.fsa?.town}
              fsaKnown={Boolean(a.fsa)}
              onSave={(v) => save({ town: v })}
              onReset={() => save({ resetFields: ["town"] })}
              hint="Decides which town list it's in."
            />
            <TextField
              label="Postcode"
              value={venue.postcode ?? ""}
              source={textSource("postcode")}
              fsa={a.fsa?.postcode}
              fsaKnown={Boolean(a.fsa)}
              onSave={(v) => save({ postcode: v })}
              onReset={() => save({ resetFields: ["postcode"] })}
            />
            <Row label="Shown as">
              <span>{formatVenueAddress(venue)}</span>
            </Row>
            <PreviousNames venue={venue} save={save} />
          </section>

          <section className="card stats-card field-list">
            <Row label="Map position" source="FSA">
              {venue.location ? (
                <span>
                  On the map{" "}
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${venue.location.lat},${venue.location.lng}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    check ↗
                  </a>
                </span>
              ) : (
                <span className="warn-text">Missing: it won't show on maps or in distance sorting</span>
              )}
            </Row>
            <Row label="Food hygiene" source="FSA">
              {venue.hygiene ? hygieneLabel(venue.hygiene.rating) : <span className="muted">None</span>}
            </Row>
            <Row label="Google Maps" source="Google">
              {a.googleLinked ? (
                <span>Linked ✓ (opening hours are shown from Google, live)</span>
              ) : (
                <span className="muted">Not linked: no opening hours, and it can't be added to crawls</span>
              )}
            </Row>
            <Row label="Record from">
              <span>
                {a.source === "admin"
                  ? "Added by you"
                  : a.source === "fsa_match"
                    ? "FSA (filed under another category, e.g. restaurant), matched to Google"
                    : "FSA pub list"}
              </span>
            </Row>
          </section>

          <section className="card stats-card">
            <VenuePhotosAdmin
              slug={venue.slug}
              photos={venue.photos}
              onChange={(photos) => setVenue({ ...venue, photos })}
            />
          </section>

          <div className="check-bar">
            {prev && (
              <Link className="btn btn-ghost btn-small" to={`/admin/pubs/${prev.slug}${context}`}>
                ‹ Previous
              </Link>
            )}
            {a.checkedAt ? (
              <span className="small">
                ✓ Checked{a.checkedBy ? ` by @${a.checkedBy}` : ""} {new Date(a.checkedAt).toLocaleDateString("en-GB")}{" "}
                <button className="text-btn" onClick={() => setChecked(false)} disabled={saving}>
                  Undo
                </button>
              </span>
            ) : (
              <button className="btn btn-primary" onClick={() => setChecked(true)} disabled={saving}>
                ✓ Checked{nextUnchecked ? " — next" : ""}
              </button>
            )}
            {next && (
              <Link className="btn btn-ghost btn-small" to={`/admin/pubs/${next.slug}${context}`}>
                Next ›
              </Link>
            )}
          </div>
          <DataSources />
        </div>
      )}
    </AdminLayout>
  );
}

function SourceTag({ source }: { source: Source }) {
  return <span className={`src-tag src-${source.toLowerCase()}`}>{source}</span>;
}

function Row({ label, source, children }: { label: string; source?: Source; children: ReactNode }) {
  return (
    <div className="field-row">
      <div className="field-row-head">
        <span className="field-row-label">{label}</span>
        {source && <SourceTag source={source} />}
      </div>
      <div className="field-row-value">{children}</div>
    </div>
  );
}

/** Whether the pub is in the public directory, why, and the button to change it. */
function Listing({
  venue,
  save,
  saving,
}: {
  venue: VenueDetails;
  save: (p: Record<string, unknown>) => Promise<void>;
  saving: boolean;
}) {
  const a = venue.admin!;
  const why =
    a.status === "closed"
      ? "Closed (gone from the FSA's register, or marked closed)."
      : a.status === "hidden"
        ? "Hidden by you."
        : venue.listed
          ? a.edited.includes("status") || a.edited.includes("kind") || a.source === "admin"
            ? "Listed by you."
            : "Listed: Google confirmed it's a pub or bar."
          : ["club", "other"].includes(venue.kind)
            ? `Not listed: its type is "${KIND_LABELS[venue.kind]}".`
            : a.verified === 0
              ? "Not listed: Google didn't recognise it as a pub or bar."
              : "Not listed: new, not checked by Google yet.";
  return (
    <section className={`card stats-card listing-card ${venue.listed ? "is-listed" : ""}`}>
      <div className="section-head">
        <strong>{venue.listed ? "✓ In the directory" : "Not in the directory"}</strong>
        {venue.listed ? (
          <button className="btn btn-ghost btn-small" onClick={() => save({ hidden: true })} disabled={saving}>
            Hide it
          </button>
        ) : (
          <button className="btn btn-primary btn-small" onClick={() => save({ hidden: false })} disabled={saving}>
            List it
          </button>
        )}
      </div>
      <p className="small muted">{why}</p>
    </section>
  );
}

function TextField({
  label,
  value,
  source,
  fsa,
  fsaKnown,
  onSave,
  onReset,
  hint,
  renameOption = false,
}: {
  label: string;
  value: string;
  source: Source;
  fsa: string | null | undefined;
  fsaKnown: boolean;
  onSave: (value: string, keepOldName: boolean) => Promise<void>;
  onReset: () => Promise<void>;
  hint?: string;
  renameOption?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [keepOld, setKeepOld] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(value), [value]);
  const differs = source === "You" && fsaKnown && (fsa ?? "") !== value;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      setEditing(false);
      setKeepOld(false);
    } catch {
      // the page shows the error
    } finally {
      setBusy(false);
    }
  }

  return (
    <Row label={label} source={source}>
      {editing ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => onSave(draft.trim(), keepOld));
          }}
        >
          <input value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus maxLength={200} />
          {hint && <span className="hint">{hint}</span>}
          {renameOption && draft.trim() !== value && (
            <label className="check">
              <input type="checkbox" checked={keepOld} onChange={(e) => setKeepOld(e.target.checked)} />
              <span>It changed its name: keep "{value}" as a previous name (leave unticked for a correction)</span>
            </label>
          )}
          <div className="public-actions">
            <button className="btn btn-primary btn-small" disabled={busy || draft.trim() === value}>
              Save
            </button>
            <button type="button" className="text-btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="field-row-show">
          <span>{value || <span className="muted">Not set</span>}</span>
          <button className="text-btn" onClick={() => setEditing(true)}>
            Edit
          </button>
        </div>
      )}
      {differs && !editing && (
        <p className="small muted fsa-differs">
          FSA has: {fsa || "(blank)"}{" "}
          <button className="text-btn" onClick={() => run(onReset)} disabled={busy}>
            Use FSA's
          </button>
        </p>
      )}
      {source === "You" && !fsaKnown && label === "Name" && (
        <p className="small muted fsa-differs">The FSA's version shows here after the next update.</p>
      )}
    </Row>
  );
}

function TypeField({ venue, save }: { venue: VenueDetails; save: (p: Record<string, unknown>) => Promise<void> }) {
  const a = venue.admin!;
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useState<string>(venue.kind);
  const [extras, setExtras] = useState<VenueKind[]>(venue.extraKinds);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setKind(venue.kind);
    setExtras(venue.extraKinds);
  }, [venue.kind, venue.extraKinds]);
  const source: Source =
    a.edited.includes("kind") || a.source === "admin" ? "You" : a.verified === 1 && a.googleLinked ? "Google" : "FSA";

  async function submit() {
    setBusy(true);
    try {
      await save({ kind, extraKinds: EXTRA_KINDS.filter((k) => extras.includes(k) && k !== kind) });
      setEditing(false);
    } catch {
      // shown by the page
    } finally {
      setBusy(false);
    }
  }

  return (
    <Row label="Type" source={source}>
      {editing ? (
        <div className="stack">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <div className="chip-row">
            <span className="small muted">Also a:</span>
            {EXTRA_KINDS.filter((k) => k !== kind).map((k) => (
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
          <div className="public-actions">
            <button className="btn btn-primary btn-small" onClick={submit} disabled={busy}>
              Save
            </button>
            <button type="button" className="text-btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="field-row-show">
          <span>{kindsLabel(venue.kind, venue.extraKinds)}</span>
          <button className="text-btn" onClick={() => setEditing(true)}>
            Edit
          </button>
        </div>
      )}
    </Row>
  );
}

function OwnerField({ venue, save }: { venue: VenueDetails; save: (p: Record<string, unknown>) => Promise<void> }) {
  const [operators, setOperators] = useState<Operator[]>([]);
  const [editing, setEditing] = useState(false);
  const [sel, setSel] = useState(String(venue.operator?.id ?? ""));
  const [newOp, setNewOp] = useState({ name: "", kind: "pub_company" });
  const [busy, setBusy] = useState(false);
  useEffect(() => setSel(String(venue.operator?.id ?? "")), [venue.operator]);
  useEffect(() => {
    if (!editing) return;
    operatorsCache ??= api.operators().catch(() => []);
    operatorsCache.then(setOperators);
  }, [editing]);

  async function submit() {
    setBusy(true);
    try {
      await save(
        sel === "new"
          ? { newOperator: { name: newOp.name.trim(), kind: newOp.kind } }
          : { operatorId: sel ? Number(sel) : null },
      );
      if (sel === "new") operatorsCache = null;
      setEditing(false);
    } catch {
      // shown by the page
    } finally {
      setBusy(false);
    }
  }

  return (
    <Row label="Owner or brewery" source={venue.operator ? "You" : undefined}>
      {editing ? (
        <div className="stack">
          <select className="select" value={sel} onChange={(e) => setSel(e.target.value)}>
            <option value="">Not set</option>
            {operators.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
                {o.kind !== "independent" ? ` (${OPERATOR_KIND_LABELS[o.kind]})` : ""}
              </option>
            ))}
            <option value="new">+ Add a new one…</option>
          </select>
          {sel === "new" && (
            <div className="admin-row">
              <input
                value={newOp.name}
                onChange={(e) => setNewOp((o) => ({ ...o, name: e.target.value }))}
                maxLength={60}
                placeholder="e.g. Greene King"
                aria-label="Name"
              />
              <select
                className="select"
                value={newOp.kind}
                onChange={(e) => setNewOp((o) => ({ ...o, kind: e.target.value }))}
                aria-label="Kind"
              >
                {Object.entries(OPERATOR_KIND_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="public-actions">
            <button
              className="btn btn-primary btn-small"
              onClick={submit}
              disabled={busy || (sel === "new" && !newOp.name.trim())}
            >
              Save
            </button>
            <button type="button" className="text-btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="field-row-show">
          <span>{venue.operator?.name ?? <span className="muted">Not set</span>}</span>
          <button className="text-btn" onClick={() => setEditing(true)}>
            Edit
          </button>
        </div>
      )}
    </Row>
  );
}

function PreviousNames({ venue, save }: { venue: VenueDetails; save: (p: Record<string, unknown>) => Promise<void> }) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  async function update(names: string[]) {
    setBusy(true);
    try {
      await save({ previousNames: names });
      setDraft("");
    } catch {
      // shown by the page
    } finally {
      setBusy(false);
    }
  }

  return (
    <Row label="Previous names" source={venue.previousNames.length ? "You" : undefined}>
      {venue.previousNames.length > 0 && (
        <ul className="previous-names">
          {venue.previousNames.map((p) => (
            <li key={p}>
              {p}
              <button
                type="button"
                className="text-btn danger"
                aria-label={`Remove ${p}`}
                disabled={busy}
                onClick={() => update(venue.previousNames.filter((x) => x !== p))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="admin-search"
        onSubmit={(e) => {
          e.preventDefault();
          const name = draft.trim().replace(/\s+/g, " ");
          if (name) update([name, ...venue.previousNames]);
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={100}
          placeholder="Add a name it used to have"
          aria-label="Add a previous name"
        />
        <button className="btn btn-ghost btn-small" disabled={busy || !draft.trim()}>
          Add
        </button>
      </form>
    </Row>
  );
}
