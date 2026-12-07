import { useEffect, useRef } from "react";
import type { Marker } from "maplibre-gl";
import type { LatLng } from "../../shared/types";
import { htmlMarker, useLibreMap } from "./LibreMap";

interface Props {
  value: LatLng | null;
  /** Where the map starts (the pin, else the crawl's pubs or town). */
  center: LatLng;
  zoom: number;
  onChange: (point: LatLng) => void;
}

/** A small map to drop (and drag) the meeting-point pin. Our own map: no Google. */
export function PinPicker({ value, center, zoom, onChange }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useLibreMap(container, { center: value ?? center, zoom: value ? 17 : zoom });
  const pin = useRef<Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Tap the map to drop the pin there.
  useEffect(() => {
    if (!map) return;
    const tap = (e: { lngLat: { lat: number; lng: number } }) =>
      onChangeRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    map.on("click", tap);
    return () => {
      map.off("click", tap);
    };
  }, [map]);

  // The pin itself, which can also be dragged.
  useEffect(() => {
    if (!map) return;
    if (!value) {
      pin.current?.remove();
      pin.current = null;
      return;
    }
    if (!pin.current) {
      pin.current = htmlMarker("pin pin-meet", "<span>🚩</span>", "Meeting point (drag to move)", "bottom")
        .setDraggable(true)
        .setLngLat([value.lng, value.lat])
        .addTo(map);
      pin.current.on("dragend", () => {
        const p = pin.current!.getLngLat();
        onChangeRef.current({ lat: p.lat, lng: p.lng });
      });
    } else {
      pin.current.setLngLat([value.lng, value.lat]);
    }
  }, [map, value]);

  useEffect(
    () => () => {
      pin.current?.remove();
    },
    [],
  );

  // Moving the map elsewhere from outside (e.g. "Use my location").
  useEffect(() => {
    if (map && value && !map.getBounds().contains([value.lng, value.lat])) {
      map.easeTo({ center: [value.lng, value.lat], zoom: Math.max(map.getZoom(), 16) });
    }
  }, [map, value]);

  return (
    <figure className="pin-picker-figure">
      <div className="map-wrap pin-picker">
        <div className="libre-map" ref={container} aria-label="Map: tap to drop the meeting point" />
      </div>
      <figcaption className="map-credit">Map © OpenStreetMap contributors · OpenFreeMap</figcaption>
    </figure>
  );
}
