// The crawl map for crawls made of our own pubs (and dropped meeting pins): MapLibre with
// OpenStreetMap map images and openrouteservice walking routes. No Google data is shown here;
// crawls with any Google place use CrawlMap (Google's map) instead.

import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LngLatBounds, type GeoJSONSource } from "maplibre-gl";
import type { Area, CrawlRoute, LatLng, MeetingPoint, PlaceDetails, Stop } from "../../shared/types";
import { decodePolyline } from "../../shared/geo";
import { stopKey } from "../../shared/crawlMap";
import { formatDistance, formatDuration, statusLabel } from "../format";
import { htmlMarker, useLibreMap, useLibreMyLocation } from "./LibreMap";
import { MyLocationControls } from "./MyLocation";

const ROUTE_COLOUR = "#b5532a";
const UK_CENTRE: LatLng = { lat: 54.2, lng: -2.5 };

interface Props {
  stops: Stop[];
  places: Record<string, PlaceDetails>;
  route: CrawlRoute | null;
  /** True while the route for the current stop order is still loading. */
  routeUpdating: boolean;
  routeError: string | null;
  /** The crawl's town/country: where the map starts before any stops are added. */
  area: Area | null;
  meetingPoint: MeetingPoint | null;
}

type Selected = { kind: "stop"; id: number } | { kind: "meet" } | null;

export function OpenCrawlMap({ stops, places, route, routeUpdating, routeError, area, meetingPoint }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useLibreMap(container, {
    center: area?.center ?? UK_CENTRE,
    zoom: area ? (area.isCountry ? 5 : 13) : 5,
    attribution:
      'Walking routes © <a href="https://openrouteservice.org/" target="_blank">openrouteservice.org</a> by HeiGIT',
  });
  const me = useLibreMyLocation(map);
  const [selected, setSelected] = useState<Selected>(null);

  const located = stops.filter((s) => places[stopKey(s)]?.location);
  const meetAt = meetingPoint?.location ?? null;

  // ---- Markers: redrawn when the stops, their state or the meeting point change ----
  const markerKey = JSON.stringify([
    located.map((s) => [s.id, places[stopKey(s)].location, s.visitedOn ? 1 : 0, places[stopKey(s)].businessStatus]),
    meetAt,
    stops.map((s) => s.id),
  ]);
  useEffect(() => {
    if (!map) return;
    const markers = located.map((stop) => {
      const place = places[stopKey(stop)];
      const n = stops.indexOf(stop) + 1;
      const closed = place.businessStatus !== "OPERATIONAL";
      const marker = htmlMarker(
        `pin ${stop.visitedOn ? "pin-visited" : ""} ${closed ? "pin-closed" : ""}`,
        `<span>${stop.visitedOn ? "✓" : n}</span>`,
        `${n}. ${place.name}`,
        "bottom",
      )
        .setLngLat([place.location!.lng, place.location!.lat])
        .addTo(map);
      marker.getElement().addEventListener("click", (e) => {
        e.stopPropagation();
        setSelected({ kind: "stop", id: stop.id });
      });
      return marker;
    });
    if (meetAt) {
      const flag = htmlMarker("pin pin-meet", "<span>🚩</span>", `Meeting point: ${meetingPoint!.name}`, "bottom")
        .setLngLat([meetAt.lng, meetAt.lat])
        .addTo(map);
      flag.getElement().addEventListener("click", (e) => {
        e.stopPropagation();
        setSelected({ kind: "meet" });
      });
      markers.push(flag);
    }
    return () => markers.forEach((m) => m.remove());
    // markerKey covers everything the markers show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, markerKey]);

  // Tapping the map (not a marker) closes the card.
  useEffect(() => {
    if (!map) return;
    const close = () => setSelected(null);
    map.on("click", close);
    return () => {
      map.off("click", close);
    };
  }, [map]);

  // ---- Walking route lines (never Google's: those only go on Google's map) ----
  const routeData = useMemo(() => {
    const legs = route && route.source !== "google" ? route.legs : [];
    return {
      type: "FeatureCollection" as const,
      features: legs
        .filter((leg) => leg.polyline)
        .map((leg) => ({
          type: "Feature" as const,
          properties: { estimate: leg.estimate ? 1 : 0 },
          geometry: {
            type: "LineString" as const,
            coordinates: decodePolyline(leg.polyline!).map((p) => [p.lng, p.lat]),
          },
        })),
    };
  }, [route]);
  useEffect(() => {
    if (!map) return;
    const draw = () => {
      const source = map.getSource("route") as GeoJSONSource | undefined;
      if (source) {
        source.setData(routeData);
        return;
      }
      map.addSource("route", { type: "geojson", data: routeData });
      map.addLayer({
        id: "route",
        type: "line",
        source: "route",
        filter: ["==", ["get", "estimate"], 0],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ROUTE_COLOUR, "line-width": 4, "line-opacity": 0.9, "line-dasharray": [1, 1.6] },
      });
      // Straight-line guesses (no walking route found): thinner and fainter.
      map.addLayer({
        id: "route-estimate",
        type: "line",
        source: "route",
        filter: ["==", ["get", "estimate"], 1],
        paint: { "line-color": ROUTE_COLOUR, "line-width": 2, "line-opacity": 0.6, "line-dasharray": [2, 3] },
      });
    };
    draw();
  }, [map, routeData]);

  // ---- Framing: the stops and meeting point; with none, the crawl's town or country ----
  const points = useMemo(
    () => [...(meetAt ? [meetAt] : []), ...located.map((s) => places[stopKey(s)].location!)],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markerKey],
  );
  const frameKey = points.map((p) => `${p.lat},${p.lng}`).join("|") || (area ? `area:${area.placeId}` : "");
  useEffect(() => {
    if (!map) return;
    if (points.length === 0) {
      if (area?.viewport) {
        map.fitBounds(
          [
            [area.viewport.low.lng, area.viewport.low.lat],
            [area.viewport.high.lng, area.viewport.high.lat],
          ],
          { padding: 0, animate: false },
        );
      }
      return;
    }
    if (points.length === 1) {
      map.jumpTo({ center: [points[0].lng, points[0].lat], zoom: 16 });
      return;
    }
    const bounds = new LngLatBounds();
    points.forEach((p) => bounds.extend([p.lng, p.lat]));
    // Extra room at the top for the buttons and at the bottom for the walking summary.
    map.fitBounds(bounds, { padding: { top: 70, bottom: 80, left: 40, right: 40 }, maxZoom: 17, animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, frameKey]);

  const openStop = selected?.kind === "stop" ? stops.find((s) => s.id === selected.id) : undefined;
  const openPlace = openStop ? places[stopKey(openStop)] : undefined;

  return (
    <div className="map-wrap">
      <div className="libre-map" ref={container} />
      <MyLocationControls state={me} />

      {openStop && openPlace ? (
        <div className="map-card" role="dialog" aria-label={openPlace.name}>
          <button className="map-card-close" onClick={() => setSelected(null)} aria-label="Close">
            ✕
          </button>
          <strong className="map-card-name">
            {stops.indexOf(openStop) + 1}. {openPlace.name}
          </strong>
          <span className="muted small">{openPlace.address}</span>
          {statusLabel(openPlace.businessStatus) && (
            <span className="flag-text">{statusLabel(openPlace.businessStatus)}</span>
          )}
          {openStop.venue && (
            <div className="public-actions">
              <Link className="btn btn-primary btn-small" to={`/v/${openStop.venue.slug}`}>
                View pub ›
              </Link>
            </div>
          )}
        </div>
      ) : selected?.kind === "meet" && meetingPoint ? (
        <div className="map-card" role="dialog" aria-label="Meeting point">
          <button className="map-card-close" onClick={() => setSelected(null)} aria-label="Close">
            ✕
          </button>
          <span className="muted small">🚩 Meeting point</span>
          <strong className="map-card-name">{meetingPoint.name}</strong>
          {meetingPoint.address && <span className="muted small">{meetingPoint.address}</span>}
          {meetingPoint.venueSlug && (
            <div className="public-actions">
              <Link className="btn btn-primary btn-small" to={`/v/${meetingPoint.venueSlug}`}>
                View pub ›
              </Link>
            </div>
          )}
        </div>
      ) : (
        (routeError || routeUpdating || (route && route.legs.length > 0)) && (
          <div className="map-summary">
            {routeError ? (
              <span>{routeError}</span>
            ) : routeUpdating ? (
              <span>🚶 Updating walking route…</span>
            ) : route && route.legs.length > 0 ? (
              <span>
                🚶{" "}
                <strong>
                  {route.source === "estimate" ? "About " : ""}
                  {formatDuration(route.durationSeconds)}
                </strong>{" "}
                walking · {formatDistance(route.distanceMeters)} · {route.legs.length}{" "}
                {route.legs.length === 1 ? "leg" : "legs"}
                {route.source === "estimate" && <span className="muted"> (straight-line guess)</span>}
              </span>
            ) : null}
          </div>
        )
      )}
    </div>
  );
}
