// Maps drawn with MapLibre (open source), using OpenStreetMap map images from OpenFreeMap.
// Used where everything on the map is our own data (pub pages, the pub map, crawls made of our
// pubs). Crawls with any Google place use Google Maps, which Google's terms require.

import { useEffect, useRef, useState } from "react";
import {
  GeoJSONSource,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre draws map images in a background worker. Ship its (self-contained) file with the site
// and tell MapLibre where it is; otherwise bundling breaks the path it works out by itself.
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

import type { LatLng } from "../../shared/types";
import { api } from "../api";
import { BASE_STYLE, loadPintRouteStyle } from "../mapStyle";

setWorkerUrl(mapWorkerUrl);

/**
 * Creates a MapLibre map in `container` once (after its Pint Route style has loaded), and removes
 * it when the component goes away. Returns null until the map has loaded. The look lives in ../mapStyle.ts.
 */
export function useLibreMap(
  container: React.RefObject<HTMLDivElement | null>,
  options: {
    center: LatLng;
    zoom: number;
    cooperative?: boolean;
    /** Extra credit (HTML) for the ⓘ button. */ attribution?: string;
  },
): MapLibreMap | null {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  useEffect(() => {
    let cancelled = false;
    let m: MapLibreMap | null = null;
    const dark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    loadPintRouteStyle(dark)
      // If the recolouring fails, the plain base style still works.
      .catch(() => BASE_STYLE)
      .then((style) => {
        if (cancelled || !container.current) return;
        m = new MapLibreMap({
          container: container.current,
          style: style as unknown as StyleSpecification | string,
          center: [options.center.lng, options.center.lat],
          zoom: options.zoom,
          // On phones, one finger scrolls the page and two move the map (for small maps inside a page).
          cooperativeGestures: options.cooperative ?? false,
          attributionControl: {
            compact: true,
            ...(options.attribution ? { customAttribution: options.attribution } : {}),
          },
          dragRotate: false,
          pitchWithRotate: false,
        });
        m.addControl(new NavigationControl({ showCompass: false }), "top-right");
        m.touchZoomRotate.disableRotation();
        // Handed out once loaded, so callers can add their own layers straight away.
        m.once("load", () => {
          // Start with the credits folded into the ⓘ button (they're also written under each map).
          container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
          if (!cancelled) setMap(m);
        });
      });
    return () => {
      cancelled = true;
      m?.remove();
      setMap(null);
    };
    // Created once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return map;
}

/**
 * A marker drawn with our own HTML (the 🍺 pin, coloured dots, the blue "you" dot). MapLibre moves
 * the marker with a CSS transform, so our styled element sits inside a plain wrapper.
 * `marker.getElement().firstElementChild` is the styled element.
 */
export function htmlMarker(
  className: string,
  html = "",
  title?: string,
  anchor: "center" | "bottom" = "center",
): Marker {
  const wrapper = document.createElement("div");
  wrapper.className = "ml-marker";
  const el = document.createElement("div");
  el.className = className;
  el.innerHTML = html;
  if (title) wrapper.title = title;
  wrapper.appendChild(el);
  return new Marker({ element: wrapper, anchor });
}

interface Fix {
  position: LatLng;
  accuracy: number; // metres
}

/** A circle of `radius` metres around `center`, as a GeoJSON polygon (for the accuracy halo). */
function circle(
  center: LatLng,
  radius: number,
): { type: "Feature"; properties: Record<string, never>; geometry: { type: "Polygon"; coordinates: number[][][] } } {
  const points = 48;
  const dLat = radius / 111_320;
  const dLng = radius / (111_320 * Math.cos((center.lat * Math.PI) / 180));
  const ring = Array.from({ length: points + 1 }, (_, i) => {
    const a = (i / points) * 2 * Math.PI;
    return [center.lng + dLng * Math.cos(a), center.lat + dLat * Math.sin(a)];
  });
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } };
}

/**
 * "Show my location" on a MapLibre map: a live blue dot that follows you until you move the map.
 * The position stays on the device (never sent to our server). Same controls as the Google version.
 */
export function useLibreMyLocation(map: MapLibreMap | null) {
  const [on, setOn] = useState(false);
  const [fix, setFix] = useState<Fix | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [following, setFollowing] = useState(true);
  const followingRef = useRef(true);
  followingRef.current = following;
  const firstFix = useRef(true);
  const dot = useRef<Marker | null>(null);

  useEffect(() => {
    if (!on) return;
    if (!navigator.geolocation) {
      setError("Location isn't available in this browser");
      setOn(false);
      return;
    }
    firstFix.current = true;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setError(null);
        setFix({ position: { lat: pos.coords.latitude, lng: pos.coords.longitude }, accuracy: pos.coords.accuracy });
      },
      (err) => {
        setError(
          err.code === err.PERMISSION_DENIED
            ? "Location is blocked. Allow it for this site in your browser settings."
            : "Can't find your location right now",
        );
        if (err.code === err.PERMISSION_DENIED) setOn(false);
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [on]);

  // Stop following once the user drags the map.
  useEffect(() => {
    if (!map || !on) return;
    const stop = () => setFollowing(false);
    map.on("dragstart", stop);
    return () => {
      map.off("dragstart", stop);
    };
  }, [map, on]);

  // The dot, the accuracy halo, and following.
  useEffect(() => {
    if (!map) return;
    if (!on || !fix) {
      dot.current?.remove();
      dot.current = null;
      if (map.getLayer("me-accuracy")) map.removeLayer("me-accuracy");
      if (map.getSource("me-accuracy")) map.removeSource("me-accuracy");
      return;
    }
    const lngLat: [number, number] = [fix.position.lng, fix.position.lat];
    if (!dot.current) {
      dot.current = htmlMarker("me-dot", "", "You are here").setLngLat(lngLat).addTo(map);
    } else {
      dot.current.setLngLat(lngLat);
    }
    const halo = () => {
      const data = circle(fix.position, fix.accuracy);
      const source = map.getSource("me-accuracy") as GeoJSONSource | undefined;
      if (source) source.setData(data);
      else {
        map.addSource("me-accuracy", { type: "geojson", data });
        map.addLayer({
          id: "me-accuracy",
          type: "fill",
          source: "me-accuracy",
          paint: { "fill-color": "#4285f4", "fill-opacity": 0.15 },
        });
      }
    };
    halo();

    if (firstFix.current) {
      firstFix.current = false;
      map.easeTo({ center: lngLat, zoom: Math.max(map.getZoom(), 16) });
    } else if (followingRef.current) {
      map.easeTo({ center: lngLat });
    }
  }, [map, on, fix]);

  function toggle() {
    if (on) {
      setOn(false);
      setFix(null);
      return;
    }
    setOn(true);
    setFollowing(true);
    api.trackEvent("my_location_on");
  }

  function recentre() {
    setFollowing(true);
    if (map && fix) map.easeTo({ center: [fix.position.lng, fix.position.lat] });
  }

  return { on, fix, error, following, toggle, recentre };
}
