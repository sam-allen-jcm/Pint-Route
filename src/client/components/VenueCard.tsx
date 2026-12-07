import { Link } from "react-router-dom";
import type { VenueKind, VenueSummary } from "../../shared/types";
import { formatDistance } from "../format";
import { KIND_LABELS } from "../venues";

const KIND_ICONS: Record<VenueKind, string> = {
  pub: "🍺",
  bar: "🍸",
  taproom: "🛢️",
  nightclub: "🪩",
  club: "🎯",
  other: "🏠",
};

/** One venue in a list: icon, name, type and village, distance, and its Pint Route rating. */
export function VenueCard({ venue, showTown = false }: { venue: VenueSummary; showTown?: boolean }) {
  const where = [venue.locality, showTown ? venue.town : null].filter(Boolean).join(", ");
  return (
    <Link to={`/v/${venue.slug}`} className="crawl-link venue-card-link">
      <span className="venue-icon" aria-hidden>
        {KIND_ICONS[venue.kind]}
      </span>
      <span className="crawl-link-text">
        <span className="crawl-link-name">{venue.name}</span>
        <span className="crawl-link-detail">
          {KIND_LABELS[venue.kind]}
          {where && ` · ${where}`}
        </span>
        {/* Pint Route scores arrive with the rating system (roadmap section 5). */}
        <span className="venue-rating muted">☆ Not rated yet</span>
      </span>
      {venue.distanceMeters !== null && <span className="venue-distance">{formatDistance(venue.distanceMeters)}</span>}
    </Link>
  );
}
