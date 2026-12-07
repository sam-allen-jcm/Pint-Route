import { lazy, Suspense, useState, type FormEvent } from "react";
import type { Crawl, LatLng, MeetingInput, VenueSummary } from "../../shared/types";
import { api } from "../api";

// The pin map is MapLibre (a big download): only loaded when someone drops a pin.
const PinPicker = lazy(() => import("./PinPicker").then((m) => ({ default: m.PinPicker })));

interface Props {
  crawl: Crawl;
  editToken: string | null;
  /** Somewhere near the crawl (its first pub), where the pin map and pub search start. */
  near: LatLng | null;
  onSaved: (crawl: Crawl) => void;
  onClose: () => void;
}

type Mode = "pub" | "pin";

/**
 * Bottom sheet to set, change or remove where the group meets before stop 1: one of our pubs,
 * or a pin dropped on the map and given a name (a station entrance, a statue, a market).
 */
export function MeetingPointSheet({ crawl, editToken, near, onSaved, onClose }: Props) {
  const current = crawl.meetingPoint;
  const [mode, setMode] = useState<Mode>(current?.kind === "pin" ? "pin" : "pub");
  // Pub
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<VenueSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [pub, setPub] = useState<{ slug: string; name: string } | null>(
    current?.kind === "venue" && current.venueSlug ? { slug: current.venueSlug, name: current.name } : null,
  );
  // Pin
  const [pin, setPin] = useState<LatLng | null>(current?.kind === "pin" ? current.location : null);
  const [pinName, setPinName] = useState(current?.kind === "pin" ? current.name : "");
  const [locating, setLocating] = useState(false);
  // The meeting time is the crawl's start time (one value, also editable under "When").
  const [date, setDate] = useState(crawl.startsAt?.slice(0, 10) ?? "");
  const [time, setTime] = useState(crawl.startsAt?.slice(11, 16) ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startsAt = date && time ? `${date}T${time}` : null;
  const halfTime = Boolean(date) !== Boolean(time);
  const timeChanged = startsAt !== crawl.startsAt;

  const chosen: MeetingInput | null =
    mode === "pub"
      ? pub && { venueSlug: pub.slug }
      : pin && pinName.trim()
        ? { name: pinName.trim(), location: pin }
        : null;
  const placeChanged =
    chosen !== null &&
    ("venueSlug" in chosen
      ? !(current?.kind === "venue" && current.venueSlug === chosen.venueSlug)
      : !(
          current?.kind === "pin" &&
          current.name === chosen.name &&
          current.location?.lat === chosen.location.lat &&
          current.location?.lng === chosen.location.lng
        ));
  // Keeping an older Google meeting point while only changing the time.
  const keepCurrent = chosen === null && Boolean(current) && !placeChanged;

  async function patch(body: Parameters<typeof api.patchCrawl>[1]) {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.patchCrawl(crawl.slug, body, editToken));
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (halfTime || (!chosen && !keepCurrent)) return;
    if (!placeChanged && !timeChanged) return onClose();
    patch({
      ...(placeChanged && chosen ? { meeting: chosen } : {}),
      ...(timeChanged ? { startsAt } : {}),
    });
  }

  async function search(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setError(null);
    try {
      setResults((await api.searchVenues({ q, near })).venues);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSearching(false);
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) return setError("Location isn't available in this browser");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setPin({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setLocating(false);
        setError("Couldn't get your location");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  const mapCentre = pin ?? near ?? crawl.area?.center ?? { lat: 54.2, lng: -2.5 };
  const mapZoom = near ? 15 : crawl.area && !crawl.area.isCountry ? 13 : 5;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Meeting point"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden />
        <h2>🚩 Meeting point</h2>
        <p className="muted small">Where everyone meets before the first pub: another pub, or any spot on the map.</p>
        {current?.kind === "google" && (
          <p className="notice small">
            Currently <strong>{current.name}</strong>. Choose a pub or drop a pin to change it.
          </p>
        )}

        <div className="segmented" role="tablist" aria-label="Meeting point type">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "pub"}
            className={mode === "pub" ? "on" : ""}
            onClick={() => setMode("pub")}
          >
            🍺 A pub
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "pin"}
            className={mode === "pin" ? "on" : ""}
            onClick={() => setMode("pin")}
          >
            📍 Drop a pin
          </button>
        </div>

        {mode === "pub" ? (
          <div className="stack">
            {pub && (
              <p className="chosen">
                Meeting at <strong>{pub.name}</strong>{" "}
                <button type="button" className="text-btn" onClick={() => setPub(null)}>
                  Change
                </button>
              </p>
            )}
            {!pub && (
              <>
                <form onSubmit={search} className="search-bar" role="search">
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Pub name, town or postcode"
                    aria-label="Search pubs"
                    enterKeyHint="search"
                    autoFocus={!current}
                  />
                  <button className="btn btn-primary" disabled={!query.trim() || searching}>
                    {searching ? "…" : "Search"}
                  </button>
                </form>
                {results &&
                  (results.length === 0 ? (
                    <p className="muted small">
                      No pubs found in our guide. Try another name, or drop a pin on the map instead.
                    </p>
                  ) : (
                    <ul className="results">
                      {results.slice(0, 8).map((v) => (
                        <li key={v.slug} className="result">
                          <div className="result-text">
                            <div className="result-name">{v.name}</div>
                            <div className="result-meta">
                              {[v.locality, v.town, v.postcode]
                                .filter((x, i, all) => x && all.indexOf(x) === i)
                                .join(", ")}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-primary btn-small"
                            onClick={() => setPub({ slug: v.slug, name: v.name })}
                          >
                            Choose
                          </button>
                        </li>
                      ))}
                    </ul>
                  ))}
              </>
            )}
          </div>
        ) : (
          <div className="stack">
            <p className="muted small">Tap the map where you'll meet (drag the 🚩 to adjust), then give it a name.</p>
            <Suspense fallback={<div className="pin-picker map-loading muted">Loading map…</div>}>
              <PinPicker value={pin} center={mapCentre} zoom={mapZoom} onChange={setPin} />
            </Suspense>
            <button type="button" className="btn btn-plain btn-small" onClick={useMyLocation} disabled={locating}>
              {locating ? "Finding you…" : "◎ Put the pin where I am"}
            </button>
            <label className="field">
              <span>Name</span>
              <input
                value={pinName}
                maxLength={60}
                onChange={(e) => setPinName(e.target.value)}
                placeholder="e.g. Station, main entrance"
              />
            </label>
          </div>
        )}

        <form onSubmit={submit} className="stack">
          <div className="field">
            <span>
              Meeting time <span className="optional">(optional)</span>
            </span>
            <div className="schedule-row">
              <input type="date" aria-label="Meeting date" value={date} onChange={(e) => setDate(e.target.value)} />
              <input type="time" aria-label="Meeting time" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
            <span className="hint">
              {halfTime
                ? "Add both a date and a time, or leave both blank."
                : "This is when the crawl starts. Arrival times at each pub are worked out from it."}
            </span>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary btn-block" disabled={busy || halfTime || (!chosen && !keepCurrent)}>
            {busy
              ? "Saving…"
              : mode === "pin" && pin && !pinName.trim()
                ? "Give the pin a name"
                : mode === "pin" && !pin
                  ? "Tap the map to drop the pin"
                  : "Save"}
          </button>
          {current && (
            <button
              type="button"
              className="btn btn-plain btn-block danger-text"
              disabled={busy}
              onClick={() => patch({ meeting: null })}
            >
              Remove meeting point
            </button>
          )}
          <button type="button" className="btn btn-plain btn-block" onClick={onClose}>
            Cancel
          </button>
        </form>
      </div>
    </div>
  );
}
