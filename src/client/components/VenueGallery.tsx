import { useState } from "react";
import type { VenuePhoto } from "../../shared/types";

/** Our photos of a venue: one large, with thumbnails to switch between them. */
export function VenueGallery({ photos, name }: { photos: VenuePhoto[]; name: string }) {
  const [index, setIndex] = useState(0);
  const shown = photos[Math.min(index, photos.length - 1)];
  return (
    <figure className="venue-photo">
      <img src={shown.url} alt={`Photo of ${name}`} width={shown.width} height={shown.height} />
      {photos.length > 1 && (
        <div className="venue-thumbs" role="group" aria-label="More photos">
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={i === index ? "on" : ""}
              aria-label={`Photo ${i + 1} of ${photos.length}`}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
            >
              <img src={p.thumb} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </figure>
  );
}
