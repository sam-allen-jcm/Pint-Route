import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Marker } from "maplibre-gl";
import type { Bounds, VenueSummary } from "../../shared/types";
import { api, ApiError } from "../api";
import { htmlMarker, useLibreMap, useLibreMyLocation } from "../components/LibreMap";
import { MyLocationControls } from "../components/MyLocation";
import { TopNav } from "../components/TopNav";
import { KIND_FILTERS, KIND_LABELS } from "../venues";

/** Middle of Great Britain, zoomed out. */
const UK = { center: { lat: 53.8, lng: -2.2 }, zoom: 6 };

/** /pubs/map: every pub on a map. Pubs load for whatever part of the map is on screen. */
export function VenueMapPage() {
  const [params, setParams] = useSearchParams();
  const area = params.get("area") ?? "";
  const kind = params.get("kind") ?? "";
  const [areaName, setAreaName] = useState<string | null>(null);
  const [areaBounds, setAreaBounds] = useState<Bounds | null>(null);

  // An area link (/pubs/map?area=reading) starts the map on that area.
  useEffect(() => {
    if (!area) return;
    api
      .areaVenues(area)
      .then((r) => {
        setAreaName(r.areaName ?? null);
        setAreaBounds(r.bounds ?? null);
      })
      .catch(() => undefined);
  }, [area]);

  const setKind = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set("kind", value);
    else next.delete("kind");
    setParams(next, { replace: true });
  };

  return (
    <main className="page venue-map-page">
      <TopNav brand />
      <header className="map-page-head">
        <h1>{areaName ? `Pubs in ${areaName}` : "Pub map"}</h1>
        <Link className="text-btn" to={area ? `/pubs/${area}` : "/pubs"}>
          List view
        </Link>
      </header>
      <div className="chip-row" role="group" aria-label="Type of venue">
        {KIND_FILTERS.map((k) => (
          <button
            key={k.value}
            className={`chip ${kind === k.value ? "on" : ""}`}
            aria-pressed={kind === k.value}
            onClick={() => setKind(k.value)}
          >
            {k.label}
          </button>
        ))}
      </div>
      <div className="pub-map">
        <PubMap kind={kind} fitTo={areaBounds} />
      </div>
      <p className="attribution">
        Venue listings from the Food Standards Agency, under the Open Government Licence v3.0, and Overture Maps
        Foundation open data (CDLA Permissive 2.0). Map © OpenStreetMap contributors, via OpenFreeMap.
      </p>
    </main>
  );
}

type Box = { south: number; west: number; north: number; east: number };

function PubMap({ kind, fitTo }: { kind: string; fitTo: Bounds | null }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useLibreMap(container, { center: UK.center, zoom: UK.zoom });
  const me = useLibreMyLocation(map);
  const [venues, setVenues] = useState<VenueSummary[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "zoom" | "truncated" | "error">("zoom");
  const [selected, setSelected] = useState<VenueSummary | null>(null);
  const lastBox = useRef<Box | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seq = useRef(0);
  const markers = useRef(new Map<string, Marker>());

  const load = useCallback(
    (box: Box) => {
      clearTimeout(timer.current);
      // Wait until the map has settled, so a pan doesn't fire a request per frame.
      timer.current = setTimeout(() => {
        const mine = ++seq.current;
        setStatus("loading");
        api
          .venuesInBounds(box, kind)
          .then((r) => {
            if (mine !== seq.current) return;
            setVenues(r.venues);
            setStatus(r.truncated ? "truncated" : "idle");
          })
          .catch((err: Error) => {
            if (mine !== seq.current) return;
            if (err instanceof ApiError && err.code === "zoom_in") {
              setVenues([]);
              setStatus("zoom");
            } else setStatus("error");
          });
      }, 350);
    },
    [kind],
  );

  // Load pubs for whatever is on screen after each move.
  useEffect(() => {
    if (!map) return;
    const onMove = () => {
      const b = map.getBounds();
      const box = { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
      lastBox.current = box;
      load(box);
    };
    const onClick = () => setSelected(null);
    map.on("moveend", onMove);
    map.on("click", onClick);
    onMove(); // the map has loaded by the time we get it
    return () => {
      map.off("moveend", onMove);
      map.off("click", onClick);
    };
  }, [map, load]);

  // Fit to the area once it's known (e.g. "Pubs in Reading").
  const fitted = useRef(false);
  useEffect(() => {
    if (!map || !fitTo || fitted.current) return;
    fitted.current = true;
    map.fitBounds(
      [
        [fitTo.low.lng, fitTo.low.lat],
        [fitTo.high.lng, fitTo.high.lat],
      ],
      { padding: 40, maxZoom: 16, duration: 0 },
    );
  }, [map, fitTo]);

  // Keep one marker per pub on screen.
  useEffect(() => {
    if (!map) return;
    const keep = new Set<string>();
    for (const v of venues) {
      if (!v.location) continue;
      keep.add(v.slug);
      if (markers.current.has(v.slug)) continue;
      const m = htmlMarker(`vpin vpin-${v.kind}`, "", v.name).setLngLat([v.location.lng, v.location.lat]).addTo(map);
      m.getElement().addEventListener("click", (e) => {
        e.stopPropagation();
        setSelected(v);
      });
      markers.current.set(v.slug, m);
    }
    for (const [slug, m] of markers.current) {
      if (!keep.has(slug)) {
        m.remove();
        markers.current.delete(slug);
      }
    }
  }, [map, venues]);

  // Highlight the selected pub.
  useEffect(() => {
    for (const [slug, m] of markers.current) {
      m.getElement().firstElementChild?.classList.toggle("on", slug === selected?.slug);
      m.getElement().style.zIndex = slug === selected?.slug ? "2" : "";
    }
  }, [selected, venues]);

  useEffect(() => {
    if (lastBox.current) load(lastBox.current);
  }, [load]);

  return (
    <div className="map-wrap">
      <div className="libre-map" ref={container} />
      <MyLocationControls state={me} />

      {status !== "idle" && !selected && (
        <div className="map-summary">
          {status === "loading"
            ? "Loading pubs…"
            : status === "zoom"
              ? "Zoom in to see pubs (or tap 📍 to find yourself)"
              : status === "truncated"
                ? "Lots of pubs here: zoom in to see them all"
                : "Couldn't load pubs. Move the map to try again."}
        </div>
      )}

      {selected && (
        <div className="map-card" role="dialog" aria-label={selected.name}>
          <button className="map-card-close" onClick={() => setSelected(null)} aria-label="Close">
            ✕
          </button>
          <strong className="map-card-name">{selected.name}</strong>
          <span className="muted small">
            {KIND_LABELS[selected.kind]}
            {(selected.locality || selected.town) &&
              ` · ${[selected.locality, selected.town].filter(Boolean).join(", ")}`}
            {selected.postcode && ` · ${selected.postcode}`}
          </span>
          <div className="public-actions">
            <Link className="btn btn-primary btn-small" to={`/v/${selected.slug}`}>
              View pub ›
            </Link>
            <a
              className="text-btn"
              href={`https://www.google.com/maps/dir/?${new URLSearchParams({
                api: "1",
                destination: [selected.name, selected.postcode ?? selected.town].filter(Boolean).join(", "),
                travelmode: "walking",
              })}`}
              target="_blank"
              rel="noreferrer"
            >
              Directions ↗
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
