import { Link } from "react-router-dom";
import type { VenueKind, VenueSummary } from "../../shared/types";
import { formatDistance } from "../format";
import { kindsLabel } from "../venues";

const KIND_ICONS: Record<VenueKind, string> = {
  pub: "🍺",
  bar: "🍸",
  taproom: "🛢️",
  nightclub: "🪩",
  club: "🎯",
  other: "🏠",
};

/** One venue in a list: icon, name, type and village, distance, and its Pint Route rating. */
export function VenueCard({
  venue,
  showTown = false,
  fromCentre = false,
  showCrawls = false,
}: {
  venue: VenueSummary;
  showTown?: boolean;
  /** The distance is from the town centre, not from the person. */
  fromCentre?: boolean;
  /** Show how many crawls it's on. */
  showCrawls?: boolean;
}) {
  const where = [venue.locality, showTown ? venue.town : null].filter(Boolean).join(", ");
  return (
    <Link to={`/v/${venue.slug}`} className="crawl-link venue-card-link">
      <span className="venue-icon" aria-hidden>
        {KIND_ICONS[venue.kind]}
      </span>
      <span className="crawl-link-text">
        <span className="crawl-link-name">{venue.name}</span>
        {venue.formerName && <span className="venue-formerly small muted">formerly {venue.formerName}</span>}
        <span className="crawl-link-detail">
          {kindsLabel(venue.kind, venue.extraKinds)}
          {where && ` · ${where}`}
          {venue.operator && (
            <span className={`operator-tag operator-${venue.operator.kind}`}>
              {venue.operator.kind === "independent" ? "Independent" : venue.operator.name}
            </span>
          )}
        </span>
        {/* Pint Route scores arrive with the rating system (roadmap section 5). */}
        <span className="venue-rating muted">
          ☆ Not rated yet
          {showCrawls && venue.crawlCount
            ? ` · On ${venue.crawlCount} ${venue.crawlCount === 1 ? "crawl" : "crawls"}`
            : ""}
        </span>
      </span>
      {venue.distanceMeters !== null && (
        <span className="venue-distance">
          {fromCentre && venue.distanceMeters < 100 ? (
            "Centre"
          ) : (
            <>
              {formatDistance(venue.distanceMeters)}
              {fromCentre && <small>from centre</small>}
            </>
          )}
        </span>
      )}
    </Link>
  );
}
