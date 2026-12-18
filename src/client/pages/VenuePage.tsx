import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { PlaceHours, VenueDetails } from "../../shared/types";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { AddToCrawlSheet } from "../components/AddToCrawlSheet";
import { SiteFooter } from "../components/SiteFooter";
import { TopNav } from "../components/TopNav";

import { VenueGallery } from "../components/VenueGallery";
import { VenueReportButton } from "../components/ReportSheet";
import { areaSlug, hygieneBadge, hygieneLabel, kindsLabel, operatorLine } from "../venues";
import { formatVenueAddress } from "../../shared/venueAddress";
import { countyOf } from "../../shared/counties";
import { NotFound } from "./NotFound";

// The map code (MapLibre) is large: only download it when a pub page shows a map.
const VenueMap = lazy(() => import("../components/VenueMap").then((m) => ({ default: m.VenueMap })));

function formatDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** A pub's profile: our directory data and photos, plus live hours from Google. */
export function VenuePage() {
  const { slug = "" } = useParams();
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [venue, setVenue] = useState<VenueDetails | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [adding, setAdding] = useState(false);
  // Fetched from Google only when tapped: null = not asked yet.
  const [hours, setHours] = useState<PlaceHours | "loading" | "none" | "error" | null>(null);

  useEffect(() => {
    // Already showing it (the address just changed after a rename or redirect): don't reload.
    if (venue?.slug === slug) return;
    let cancelled = false;
    setVenue(null);
    setHours(null);
    setError(null);
    api
      .getVenue(slug)
      .then((v) => {
        if (cancelled) return;
        // An old address (the pub was renamed): show it at its current one.
        if (v.slug !== slug) navigate(`/v/${v.slug}`, { replace: true });
        setVenue(v);
      })
      .catch((err: Error) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  if (error) {
    return (
      <NotFound
        message={error instanceof ApiError && error.status === 404 ? "We couldn't find that pub." : error.message}
      />
    );
  }
  if (!venue) return <main className="page center muted">Loading…</main>;

  const directions = `https://www.google.com/maps/dir/?${new URLSearchParams({
    api: "1",
    // Without a Google link, the pin's own location (a name search can find the wrong pub).
    destination:
      !venue.placeId && venue.location
        ? `${venue.location.lat},${venue.location.lng}`
        : [venue.name, venue.postcode ?? venue.town].filter(Boolean).join(", "),
    ...(venue.placeId ? { destination_place_id: venue.placeId } : {}),
    travelmode: "walking",
  })}`;
  const location = venue.location;
  const county = countyOf(venue.localAuthority);
  const loaded = hours !== null && typeof hours === "object" ? hours : null;
  // A plain Google Maps link costs nothing (no API call).
  const googleMapsUrl = venue.placeId
    ? `https://www.google.com/maps/search/?${new URLSearchParams({
        api: "1",
        query: [venue.name, venue.postcode].filter(Boolean).join(", "),
        query_place_id: venue.placeId,
      })}`
    : null;

  async function loadHours() {
    if (!venue?.placeId) return;
    setHours("loading");
    try {
      const found = await api.placeHours([venue.placeId], "venue");
      setHours(found[venue.placeId] ?? "none");
    } catch {
      setHours("error");
    }
  }

  function addToCrawl() {
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`/v/${slug}`)}`);
      return;
    }
    setAdding(true);
  }

  return (
    <main className="page narrow venue-page">
      <TopNav brand />

      {venue.photos.length > 0 && <VenueGallery photos={venue.photos} name={venue.name} />}

      <header className="venue-head">
        <p className="breadcrumbs small">
          <Link to="/pubs">Pubs</Link>
          {county ? (
            <>
              {" › "}
              <Link to={`/pubs?county=${county.slug}`}>{county.name}</Link>
            </>
          ) : (
            venue.region && (
              <>
                {" › "}
                <Link to={`/pubs/region/${areaSlug(venue.region)}`}>{venue.region}</Link>
              </>
            )
          )}
          {venue.town && (
            <>
              {" › "}
              <Link to={`/pubs/${venue.townSlug ?? areaSlug(venue.town)}`}>{venue.town}</Link>
            </>
          )}
        </p>
        <span className="badge">{kindsLabel(venue.kind, venue.extraKinds)}</span>
        <h1>{venue.name}</h1>
        {venue.previousNames.length > 0 && (
          <p className="venue-formerly small muted">
            Previously known as {venue.previousNames.slice(0, -1).join(", ")}
            {venue.previousNames.length > 1 && " and "}
            {venue.previousNames[venue.previousNames.length - 1]}
          </p>
        )}
        <p className="venue-address">{formatVenueAddress(venue)}</p>
        {venue.operator && <p className="venue-operator small">🏷️ {operatorLine(venue.operator)}</p>}
        {loaded && loaded.openNow !== null && (
          <p className={loaded.openNow ? "open-now" : "closed-now"}>
            {loaded.openNow ? "Open now" : "Closed now"}
            {loaded.todayHours && <span className="muted"> · {loaded.todayHours.replace(/^[A-Za-z]+:\s*/, "")}</span>}
          </p>
        )}
      </header>

      <div className="venue-actions">
        <button className="btn btn-primary" onClick={addToCrawl} disabled={!venue.listed}>
          + Add to a crawl
        </button>
        <a className="btn btn-ghost" href={directions} target="_blank" rel="noreferrer">
          Directions ↗
        </a>
        {googleMapsUrl && (
          <a className="btn btn-plain" href={googleMapsUrl} target="_blank" rel="noreferrer">
            Google Maps ↗
          </a>
        )}
      </div>
      {!venue.placeId && (
        <p className="muted small">
          We haven't matched this venue to Google Maps yet, so its opening hours aren't shown.
        </p>
      )}

      {venue.placeId && (
        <section className="card venue-card">
          {loaded ? (
            <>
              <h2 className="section-title">Opening hours</h2>
              {loaded.weekdayHours.length ? (
                <ul className="hours-list">
                  {loaded.weekdayHours.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">Google doesn't list opening hours for this venue.</p>
              )}
              <p className="attribution">Opening hours from Google Maps</p>
            </>
          ) : (
            <button className="btn btn-ghost btn-block" onClick={loadHours} disabled={hours === "loading"}>
              {hours === "loading" ? "Checking…" : "🕒 Opening times"}
            </button>
          )}
          {hours === "none" && <p className="muted small">Google doesn't list opening hours for this venue.</p>}
          {hours === "error" && <p className="error small">Couldn't load the opening times. Please try again.</p>}
        </section>
      )}

      {location && (
        <Suspense fallback={<div className="venue-map" />}>
          <VenueMap location={location} name={venue.name} />
        </Suspense>
      )}

      {venue.hygiene && (
        <section className="card venue-card">
          <h2 className="section-title">Food hygiene rating</h2>
          {hygieneBadge(venue.hygiene.rating, venue.region) ? (
            <a className="hygiene-badge" href={venue.hygiene.url} target="_blank" rel="noreferrer">
              <img
                src={hygieneBadge(venue.hygiene.rating, venue.region)!}
                alt={`Food hygiene rating: ${hygieneLabel(venue.hygiene.rating)}`}
              />
            </a>
          ) : (
            <p>
              <strong>{hygieneLabel(venue.hygiene.rating)}</strong>
            </p>
          )}
          <p className="muted small hygiene-dates">
            {venue.hygiene.date && (
              <>
                Inspected {formatDate(venue.hygiene.date.slice(0, 10))}. The rating reflects the standards found on the
                day of inspection.
              </>
            )}
            {venue.hygiene.checked && (
              <> Last checked with the Food Standards Agency {formatDate(venue.hygiene.checked.slice(0, 10))}.</>
            )}
          </p>
          <a className="small-link" href={venue.hygiene.url} target="_blank" rel="noreferrer">
            See the current rating on the Food Standards Agency site ↗
          </a>
        </section>
      )}

      {venue.publicCrawls.length > 0 && (
        <section className="stack venue-crawls">
          <h2 className="section-title">On public crawls</h2>
          <ul className="crawl-list">
            {venue.publicCrawls.map((c) => (
              <li key={c.slug}>
                <Link to={`/c/${c.slug}`} className="crawl-link">
                  <span className="crawl-link-text">
                    <span className="crawl-link-name">{c.name}</span>
                    <span className="crawl-link-detail">by @{c.author}</span>
                  </span>
                  <span className="chev" aria-hidden>
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="venue-more">
        {venue.town && (
          <Link className="text-btn" to={`/pubs/${venue.townSlug ?? areaSlug(venue.town)}`}>
            More pubs in {venue.town} ›
          </Link>
        )}
        {venue.outcode && (
          <Link className="text-btn" to={`/pubs/${venue.outcode.toLowerCase()}`}>
            Pubs in {venue.outcode} ›
          </Link>
        )}
      </section>

      {isAdmin && (
        <p className="banner admin-edit-link">
          Admin: {venue.listed ? "published" : venue.hidden ? "hidden" : "not published"}
          {venue.admin?.checkedAt ? " · checked ✓" : ""} ·{" "}
          <Link to={`/admin/pubs/${venue.slug}${venue.townSlug ? `?town=${venue.townSlug}` : ""}`}>
            Edit this pub ›
          </Link>
        </p>
      )}

      <p className="muted small venue-claim">
        🍺 <strong>Is this your pub?</strong> Business profiles are coming soon, so you'll be able to add your beers,
        events, sport and photos.
      </p>

      <p className="attribution venue-sources">
        {venue.dataSource === "overture" ? (
          <>
            Venue details from{" "}
            <a href="https://overturemaps.org" target="_blank" rel="noreferrer">
              Overture Maps Foundation
            </a>{" "}
            open data (
            <a href="https://cdla.dev/permissive-2-0/" target="_blank" rel="noreferrer">
              CDLA Permissive 2.0
            </a>
            ), checked by our team.
          </>
        ) : venue.dataSource === "admin" ? (
          <>Venue details added by our team.</>
        ) : (
          <>
            Venue details{venue.hygiene ? " and food hygiene rating" : ""} from the Food Standards Agency, under the{" "}
            <a
              href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
              target="_blank"
              rel="noreferrer"
            >
              Open Government Licence v3.0
            </a>
            .
          </>
        )}
        {loaded && " Opening hours from Google Maps."} Details can change, so check with the venue.
      </p>
      <p className="center-text">
        <VenueReportButton slug={venue.slug} className="small-link" />
      </p>

      {adding && <AddToCrawlSheet venueName={venue.name} venueSlug={venue.slug} onClose={() => setAdding(false)} />}
      <SiteFooter />
    </main>
  );
}
