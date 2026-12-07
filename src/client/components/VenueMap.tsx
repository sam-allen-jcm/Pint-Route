import { useEffect, useRef } from "react";
import type { LatLng } from "../../shared/types";
import { htmlMarker, useLibreMap } from "./LibreMap";

/** A small map with one pin (pub pages). MapLibre with OpenStreetMap images: no Google call. */
export function VenueMap({ location, name }: { location: LatLng; name: string }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useLibreMap(container, { center: location, zoom: 15.5, cooperative: true });

  useEffect(() => {
    if (!map) return;
    const pin = htmlMarker("pin", "<span>🍺</span>", name, "bottom").setLngLat([location.lng, location.lat]).addTo(map);
    map.jumpTo({ center: [location.lng, location.lat] });
    return () => {
      pin.remove();
    };
  }, [map, location.lat, location.lng, name]);

  return (
    <figure className="venue-map-figure">
      <div className="venue-map" ref={container} aria-label={`Map showing ${name}`} />
      <figcaption className="map-credit">Map © OpenStreetMap contributors · OpenFreeMap</figcaption>
    </figure>
  );
}
