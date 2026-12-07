import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  MEETING_POINT_ID,
  type Crawl,
  type CrawlRoute,
  type PlaceDetails,
  type PlaceHours,
  type PlaceSummary,
  type RouteLeg,
  type Stop,
} from "../../shared/types";
import { api, ApiError } from "../api";
import { AreaSheet } from "../components/AreaSheet";
import { BurgerMenu, HeaderNav } from "../components/CrawlMenu";
import { EditStops } from "../components/EditStops";
import { ScheduleEditor } from "../components/ScheduleEditor";
import { finishTime, planArrivals } from "../schedule";
import { formatClock, formatDay, parseStart } from "../../shared/hours";
import { MeetingPointSheet } from "../components/MeetingPointSheet";
import { CrawlMap } from "../components/CrawlMap";
import { SearchPanel } from "../components/SearchPanel";
import { ShareSheet } from "../components/ShareSheet";
import { SiteFooter } from "../components/SiteFooter";
import { StopCard } from "../components/StopCard";
import { useAuth } from "../auth";
import { VerifyBanner } from "../components/VerifyBanner";
import { PublicCrawlPanel, PublishCard } from "../components/PublicCrawl";
import { ReportButton } from "../components/ReportSheet";
import { CrawlNameEditor } from "../components/CrawlNameEditor";
import { formatDistance, formatDuration } from "../format";
import { savedCrawls } from "../storage";
import { useMediaQuery } from "../useMediaQuery";
import { NotFound } from "./NotFound";

type Tab = "stops" | "map" | "edit";

const hashTokens = new Map<string, string>();

/**
 * Picks up a private edit link (#edit=TOKEN), removing it from the address bar.
 * The token is held until the server confirms it, so repeated loads still see it.
 */
function editTokenFromHash(slug: string): string | null {
  const match = location.hash.match(/^#edit=([A-Za-z0-9_-]{20,})$/);
  if (match) {
    hashTokens.set(slug, match[1]);
    history.replaceState(null, "", location.pathname + location.search);
  }
  return hashTokens.get(slug) ?? null;
}

export function CrawlPage() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const wide = useMediaQuery("(min-width: 960px)");
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [editToken, setEditToken] = useState<string | null>(() => savedCrawls.token(slug));
  const [crawl, setCrawl] = useState<Crawl | null>(null);
  const [loadError, setLoadError] = useState<ApiError | Error | null>(null);
  const [basePlaces, setPlaces] = useState<Record<string, PlaceDetails>>({});
  // Opening hours are Google's most expensive request: fetched only when the crawl has a date
  // (arrival checks, the day's hours) or someone taps "Check opening times".
  const [hoursById, setHoursById] = useState<Record<string, PlaceHours>>({});
  const [hoursAsked, setHoursAsked] = useState(false);
  const [hoursLoading, setHoursLoading] = useState(false);
  const [route, setRoute] = useState<CrawlRoute | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [editingArea, setEditingArea] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");

  // "add" was the old name of the Edit crawl tab; keep old links working.
  const tabParam = params.get("tab");
  const requestedTab: Tab = tabParam === "add" || tabParam === "edit" ? "edit" : tabParam === "map" ? "map" : "stops";
  const tab: Tab = wide && requestedTab === "map" ? "stops" : requestedTab;
  // Edit rights come from this device's edit token or from owning the crawl.
  const canEdit = Boolean(crawl?.canEdit);
  // Shareable once the creator has confirmed their email (picked up live if they just did).
  const shareable = Boolean(crawl && (crawl.ownerVerified || (crawl.isOwner && user?.emailVerified)));

  const setTab = (t: Tab) => {
    if (t === "map" && tab !== "map") api.trackEvent("map_viewed");
    if (t !== tab) window.scrollTo(0, 0); // start each tab at the top, below the pinned header
    setParams(t === "stops" ? {} : { tab: t }, { replace: true });
  };

  // Browser tab / bookmarks: "Steve's Birthday · Pint Route"
  const crawlName = crawl?.name;
  useEffect(() => {
    if (!crawlName) return;
    document.title = `${crawlName} · Pint Route`;
    return () => {
      document.title = "Pint Route";
    };
  }, [crawlName]);

  // ---- Load the crawl (and accept a private edit link if present) ----
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const token = editTokenFromHash(slug) ?? savedCrawls.token(slug);
      const data = await api.getCrawl(slug, token);
      if (seq !== loadSeq.current) return; // a newer load superseded this one
      hashTokens.delete(slug);
      if (token && data.hasValidToken) {
        savedCrawls.save(slug, data.name, token);
        setEditToken(token);
      } else {
        setEditToken(null);
      }
      setCrawl(data);
      setLoadError(null);
    } catch (err) {
      if (seq === loadSeq.current) setLoadError(err as Error);
    }
    // Reload when the user logs in or out: ownership changes edit rights.
  }, [slug, userId]);

  useEffect(() => {
    load();
  }, [load]);

  // ---- Fetch live place details for any stops we haven't loaded ----
  const placeIds = useMemo(() => crawl?.stops.map((s) => s.placeId) ?? [], [crawl]);
  useEffect(() => {
    const missing = [...new Set(placeIds)].filter((id) => !basePlaces[id]);
    if (!missing.length) return;
    let cancelled = false;
    api
      .getPlaces(missing)
      .then((found) => !cancelled && setPlaces((prev) => ({ ...prev, ...found })))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [placeIds, basePlaces]);

  const needHours = hoursAsked || Boolean(crawl?.startsAt);
  useEffect(() => {
    if (!needHours) return;
    const missing = [...new Set(placeIds)].filter((id) => !hoursById[id]);
    if (!missing.length) return;
    let cancelled = false;
    setHoursLoading(true);
    api
      .placeHours(missing, "crawl")
      .then((found) => {
        if (cancelled) return;
        // Remember ids Google had no hours for, so they aren't asked for again.
        const empty: PlaceHours = { openNow: null, todayHours: null, weekdayHours: [], hours: null };
        setHoursById((prev) => ({ ...prev, ...Object.fromEntries(missing.map((id) => [id, found[id] ?? empty])) }));
      })
      .catch(() => undefined)
      .finally(() => !cancelled && setHoursLoading(false));
    return () => {
      cancelled = true;
    };
  }, [needHours, placeIds, hoursById]);

  const places = useMemo(() => {
    const out: Record<string, PlaceDetails> = {};
    for (const [id, p] of Object.entries(basePlaces)) {
      out[id] = hoursById[id] ? { ...p, ...hoursById[id], hoursLoaded: true } : p;
    }
    return out;
  }, [basePlaces, hoursById]);

  // ---- Skipping pubs already visited (or closed) ----
  // On by default once there's something to skip: the route then runs from the
  // last pub you went to, through the ones still to go.
  const [skipDone, setSkipDone] = useState(true);
  const allStops = crawl?.stops ?? [];
  const isClosed = (stop: Stop) => {
    const status = places[stop.placeId]?.businessStatus;
    return status === "CLOSED_PERMANENTLY" || status === "CLOSED_TEMPORARILY";
  };
  const skippable = allStops.filter((st) => st.visitedOn || isClosed(st));
  const skipping = skipDone && skippable.length > 0;
  const remaining = skipping ? allStops.filter((st) => !st.visitedOn && !isClosed(st)) : allStops;
  const lastVisited = skipping ? ([...allStops].reverse().find((st) => st.visitedOn && !isClosed(st)) ?? null) : null;
  const fromStop = remaining.length ? lastVisited : null;
  const routeSeq = fromStop ? [fromStop, ...remaining] : remaining;

  // ---- Walking route, refetched whenever the stops on screen change ----
  // Includes the meeting point (until the group is under way), so changing it refetches the route.
  const meetId = crawl?.meetingPoint?.placeId ?? "";
  const fromMeeting = Boolean(meetId) && !(skipping && allStops.some((st) => st.visitedOn));
  const routeKey = `${fromMeeting ? meetId : ""}|${routeSeq.map((st) => st.id).join(",")}`;
  useEffect(() => {
    const [meet, ids] = routeKey.split("|");
    const stopIds = ids ? ids.split(",").map(Number) : [];
    if (stopIds.length + (meet && stopIds.length ? 1 : 0) < 2) {
      setRoute(null);
      setRouteError(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .getRoute(slug, stopIds, Boolean(meet))
        .then((r) => {
          if (cancelled) return;
          setRoute(r);
          setRouteError(null);
        })
        .catch((err: Error) => !cancelled && setRouteError(err.message));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, routeKey]);

  if (loadError) {
    return (
      <NotFound
        message={
          loadError instanceof ApiError && loadError.status === 404
            ? "This crawl doesn't exist (or it was deleted)."
            : loadError instanceof ApiError && loadError.code === "unverified"
              ? "This crawl isn't available yet: the person who made it still needs to confirm their email address. If it's yours, log in to see it."
              : loadError.message
        }
      />
    );
  }
  if (!crawl) {
    return (
      <main className="page center">
        <p className="muted">Loading crawl…</p>
      </main>
    );
  }

  const stops = crawl.stops;
  const visitedCount = stops.filter((s) => s.visitedOn).length;
  // The next pub gets added after the last stop, so search results are measured from there.
  const lastStopPlace =
    [...stops]
      .reverse()
      .map((s) => places[s.placeId])
      .find((p) => p?.location) ?? null;
  // Before any pubs are added, measure searches from the meeting point.
  const searchFrom = lastStopPlace
    ? { name: lastStopPlace.name, location: lastStopPlace.location, kind: "last stop" as const }
    : crawl.meetingPoint?.location
      ? { name: crawl.meetingPoint.name, location: crawl.meetingPoint.location, kind: "meeting point" as const }
      : null;

  // ---- Edit actions ----
  async function act<T>(fn: (token: string | null) => Promise<T>): Promise<T | undefined> {
    setActionError(null);
    try {
      return await fn(editToken);
    } catch (err) {
      setActionError((err as Error).message);
      await load();
    }
  }

  function setStops(next: Stop[]) {
    setCrawl((c) => (c ? { ...c, stops: next } : c));
  }

  async function addPlace(place: PlaceSummary) {
    const stop = await api.addStop(slug, place.id, editToken);
    setCrawl((c) => (c ? { ...c, stops: [...c.stops, stop] } : c));
  }

  async function move(index: number, dir: -1 | 1) {
    await moveTo(index, index + dir);
  }

  async function moveTo(from: number, to: number) {
    if (from === to || to < 0 || to >= stops.length) return;
    const next = [...stops];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setStops(next);
    const updated = await act((t) =>
      api.reorderStops(
        slug,
        next.map((s) => s.id),
        t,
      ),
    );
    if (updated) setCrawl(updated);
  }

  async function remove(stop: Stop) {
    const name = places[stop.placeId]?.name ?? "this pub";
    if (!confirm(`Remove ${name} from the crawl?`)) return;
    setStops(stops.filter((s) => s.id !== stop.id));
    await act((t) => api.removeStop(slug, stop.id, t));
  }

  async function updateStop(stop: Stop, patch: { visitedOn?: string | null; note?: string | null }) {
    const updated = await api.updateStop(slug, stop.id, patch, editToken);
    setCrawl((c) => (c ? { ...c, stops: c.stops.map((s) => (s.id === updated.id ? updated : s)) } : c));
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    const name = nameDraft.trim();
    setRenaming(false);
    if (!name || name === crawl!.name) return;
    const updated = await act((t) => api.renameCrawl(slug, name, t));
    if (updated) {
      setCrawl(updated);
      savedCrawls.rename(slug, updated.name);
    }
  }

  async function deleteCrawl() {
    if (!confirm(`Delete "${crawl!.name}" for everyone? This can't be undone.`)) return;
    const ok = await act((t) => api.deleteCrawl(slug, t));
    if (ok) {
      savedCrawls.remove(slug);
      navigate("/");
    }
  }

  // Only trust legs that join two stops that are still next to each other, so a
  // delete or reorder never leaves a stale line on the map while the new route loads.
  const legByPair = new Map(route?.legs.map((leg) => [`${leg.fromStopId}>${leg.toStopId}`, leg]) ?? []);
  const legBetween = (from: number, to: number) => legByPair.get(`${from}>${to}`) ?? null;
  function legAfter(i: number) {
    if (i >= stops.length - 1) return null;
    return legBetween(stops[i].id, stops[i + 1].id);
  }
  const meeting = crawl.meetingPoint;
  const showMeeting = Boolean(meeting) && (!skipping || fromMeeting);
  // Walk from the meeting point to the first pub.
  const meetingLeg = meeting && fromMeeting && routeSeq.length ? legBetween(MEETING_POINT_ID, routeSeq[0].id) : null;
  const seqLegs = routeSeq.slice(0, -1).flatMap((st, i) => legBetween(st.id, routeSeq[i + 1].id) ?? []);
  const currentLegs = [...(meetingLeg ? [meetingLeg] : []), ...seqLegs];
  const expectedLegs = Math.max(routeSeq.length - 1, 0) + (meeting && fromMeeting && routeSeq.length ? 1 : 0);
  /** Name/address/id for directions links. */
  const spot = (stop: Stop): Spot => {
    const place = places[stop.placeId];
    return { placeId: stop.placeId, name: place?.name ?? "", address: place?.address ?? "" };
  };
  const routeFresh = expectedLegs > 0 && currentLegs.length === expectedLegs;
  const shownRoute: CrawlRoute | null = route
    ? {
        legs: currentLegs,
        distanceMeters: currentLegs.reduce((n, l) => n + l.distanceMeters, 0),
        durationSeconds: currentLegs.reduce((n, l) => n + l.durationSeconds, 0),
      }
    : null;

  // Estimated arrival at each stop, if the crawl has a start time.
  // Mid-crawl (skipping), arrival estimates from the start time no longer mean much: show opening hours.
  const timings = skipping
    ? null
    : planArrivals(crawl.startsAt, crawl.minutesPerStop, stops, places, meetingLeg, legAfter);
  const start = parseStart(crawl.startsAt);
  const finish = finishTime(timings, crawl.minutesPerStop);
  const scheduleLine = start ? (
    <div className="schedule-line">
      📅 {formatDay(start.date)} · start {formatClock(start)}
      {finish && ` · finish ~${formatClock(finish)}`}
      {timings && !routeFresh && stops.length > 1 && <span className="muted"> (updating…)</span>}
    </div>
  ) : null;

  function stopCard(stop: Stop, i: number) {
    return (
      <StopCard
        stop={stop}
        index={i}
        place={places[stop.placeId]}
        canEdit={canEdit}
        canNote={canEdit && Boolean(user)}
        onUpdate={(patch) => updateStop(stop, patch)}
        timing={timings?.[i] ?? null}
        day={!timings && start ? start.date : null}
      />
    );
  }

  const meetingSection =
    meeting && showMeeting ? (
      <div className="meeting">
        {meeting ? (
          <article className="stop meeting-card">
            <div className="stop-main">
              <div className="stop-num meeting-icon" aria-label="Meeting point">
                🚩
              </div>
              <div className="stop-body">
                <div className="meeting-label">Meeting point{start && ` · ${formatClock(start)}`}</div>
                <h3 className="stop-name">{meeting.name}</h3>
                {meeting.address && <div className="stop-address">{meeting.address}</div>}
                {meeting.googleMapsUri && (
                  <a className="small-link" href={meeting.googleMapsUri} target="_blank" rel="noreferrer">
                    Open in Google Maps ↗
                  </a>
                )}
              </div>
            </div>
          </article>
        ) : null}
        {meeting && routeSeq.length > 0 && (
          <LegRow
            leg={meetingLeg}
            failed={Boolean(routeError)}
            label="Walk to the first stop"
            from={{ placeId: meeting.placeId, name: meeting.name, address: meeting.address }}
            to={spot(routeSeq[0])}
          />
        )}
      </div>
    ) : null;

  const stopsPanel = (
    <section className="stack">
      {crawl.isPublic && <PublicCrawlPanel crawl={crawl} onChange={setCrawl} />}
      {scheduleLine}
      {!needHours && stops.length > 0 && (
        <button className="btn btn-ghost btn-small hours-check" onClick={() => setHoursAsked(true)}>
          🕒 Check opening times
        </button>
      )}
      {needHours && hoursLoading && <p className="muted small">Checking opening times…</p>}
      {meetingSection}
      {stops.length === 0 ? (
        <div className="empty">
          <div className="empty-icon" aria-hidden>
            🍻
          </div>
          <p>No stops yet.</p>
          {canEdit && (
            <button className="btn btn-primary" onClick={() => setTab("edit")}>
              Find pubs to add
            </button>
          )}
        </div>
      ) : (
        <>
          {skippable.length > 0 && (
            <label className="skip-toggle">
              <input type="checkbox" checked={skipDone} onChange={(e) => setSkipDone(e.target.checked)} />
              <span>
                Skip visited &amp; closed pubs <span className="muted">({skippable.length})</span>
              </span>
            </label>
          )}
          <ol className="stops">
            {fromStop && (
              <li className="leg-from">
                <LegRow
                  leg={legBetween(fromStop.id, remaining[0].id)}
                  failed={Boolean(routeError)}
                  label={`Walk from ${spot(fromStop).name || "your last pub"}`}
                  prefix={`From ${spot(fromStop).name || "your last pub"}:`}
                  from={spot(fromStop)}
                  to={spot(remaining[0])}
                />
              </li>
            )}
            {remaining.map((stop, j) => {
              const i = stops.indexOf(stop);
              const next = remaining[j + 1];
              return (
                <li key={stop.id}>
                  {stopCard(stop, i)}
                  {next && (
                    <LegRow
                      leg={legBetween(stop.id, next.id)}
                      failed={Boolean(routeError)}
                      from={spot(stop)}
                      to={spot(next)}
                    />
                  )}
                </li>
              );
            })}
          </ol>
          {skipping && remaining.length === 0 && (
            <div className="empty">
              <div className="empty-icon" aria-hidden>
                🎉
              </div>
              <p>That's every pub done. Cheers!</p>
            </div>
          )}
          {skipping && (
            <section className="stack skipped-stops">
              <h3 className="section-title">Visited &amp; skipped</h3>
              <ol className="stops">
                {skippable.map((stop) => (
                  <li key={stop.id}>{stopCard(stop, stops.indexOf(stop))}</li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}
      {stops.length > 0 && <p className="attribution">Pub details from Google Maps</p>}
      {canEdit && !user && stops.length > 0 && (
        <p className="muted small center-text">
          <Link to={`/login?next=${encodeURIComponent(`/c/${slug}`)}`}>Log in</Link> to add notes to your stops.
        </p>
      )}
      <SiteFooter compact />
    </section>
  );

  const editPanel = (
    <div className="stack edit-panel">
      <CrawlNameEditor crawl={crawl} editToken={editToken} onSaved={setCrawl} />
      <ScheduleEditor crawl={crawl} editToken={editToken} onSaved={setCrawl} />
      {crawl.isOwner && <PublishCard crawl={crawl} onChange={setCrawl} />}
      <EditStops
        stops={stops}
        places={places}
        meetingPoint={meeting}
        startsAt={crawl.startsAt}
        onMove={move}
        onReorder={moveTo}
        onRemove={remove}
        onEditMeeting={() => setEditingMeeting(true)}
      />
      <h2 className="section-title">Add pubs</h2>
      <SearchPanel
        area={crawl.area}
        from={searchFrom}
        addedPlaceIds={new Set(placeIds)}
        stopCount={stops.length}
        onAdd={async (p) => {
          await addPlace(p);
        }}
      />
      <button className="text-btn danger center-self" onClick={deleteCrawl}>
        Delete this crawl
      </button>
    </div>
  );

  // "London" for a town (first part of "London, UK"), or the country name.
  const areaLabel = crawl.area ? (crawl.area.isCountry ? crawl.area.name : crawl.area.name.split(",")[0]) : null;

  // Sections for the header buttons (desktop) or ☰ menu (mobile). On wide
  // screens the map is always shown beside the list, so it isn't a section.
  const sections = [
    { id: "stops" as const, icon: "📋", label: "Stops" },
    ...(wide ? [] : [{ id: "map" as const, icon: "🗺️", label: "Map" }]),
    ...(canEdit ? [{ id: "edit" as const, icon: "✏️", label: "Edit crawl" }] : []),
  ];

  const map = (
    <CrawlMap
      stops={stops}
      places={places}
      route={shownRoute}
      routeUpdating={expectedLegs > 0 && !routeFresh && !routeError}
      meetingPoint={meeting}
      routeError={routeError}
      area={crawl.area}
    />
  );

  return (
    <div className="crawl-page">
      {/* The header (with section buttons / menu) stays pinned to the top; the bottom is left free for the cookie button. */}
      <div className="top-sticky">
        <header className="topbar">
          <div className={`topbar-inner ${wide ? "wide" : ""}`}>
            <Link to="/" className="brand" aria-label="Pint Route home">
              <span className="brand-mug" aria-hidden>
                🍺
              </span>
              {wide && <span className="brand-name">Pint Route</span>}
            </Link>
            <div className="topbar-title">
              {!wide && <div className="topbar-eyebrow">Pint Route</div>}
              {/* Line 1: crawl name, then its town. Line 2: the details. */}
              <div className="title-row">
                {renaming ? (
                  <form onSubmit={rename} className="title-form">
                    <input
                      className="title-input"
                      value={nameDraft}
                      maxLength={80}
                      autoFocus
                      onChange={(e) => setNameDraft(e.target.value)}
                      onBlur={rename}
                      aria-label="Crawl name"
                    />
                  </form>
                ) : (
                  <h1
                    className={canEdit ? "editable" : ""}
                    onClick={() => {
                      if (!canEdit) return;
                      setNameDraft(crawl.name);
                      setRenaming(true);
                    }}
                    title={canEdit ? "Tap to rename" : undefined}
                  >
                    {crawl.name}
                    {canEdit && (
                      <span className="title-pencil" aria-hidden>
                        {" "}
                        ✎
                      </span>
                    )}
                  </h1>
                )}
                {canEdit ? (
                  <button className="area-chip" onClick={() => setEditingArea(true)} title="Change town">
                    📍 {areaLabel ?? "Set town"} ✎
                  </button>
                ) : (
                  areaLabel && <span className="area-chip static">📍 {areaLabel}</span>
                )}
              </div>
              <div className="topbar-sub">
                {stops.length} {stops.length === 1 ? "stop" : "stops"}
                {stops.length > 0 && ` · ${visitedCount} visited`}
                {routeFresh && shownRoute && ` · ${formatDuration(shownRoute.durationSeconds)} walk`}
              </div>
            </div>
            {wide && <HeaderNav current={tab} items={sections} onSelect={setTab} />}
            {wide ? (
              <button className="btn btn-small btn-share" onClick={() => setSharing(true)}>
                Share
              </button>
            ) : (
              <BurgerMenu current={tab} items={sections} onSelect={setTab} onShare={() => setSharing(true)} />
            )}
          </div>
        </header>
      </div>

      {stops.length > 0 && (
        <div className="progress" aria-label={`${visitedCount} of ${stops.length} visited`}>
          <div className="progress-fill" style={{ width: `${(visitedCount / stops.length) * 100}%` }} />
        </div>
      )}

      {((!canEdit && !crawl.isPublic) || actionError || !shareable) && (
        <div className={`crawl-notices ${wide ? "wide" : ""}`}>
          {canEdit &&
            !shareable &&
            (crawl.isOwner ? (
              <VerifyBanner />
            ) : (
              <div className="banner">
                🔒 Only people who can edit can see this crawl until its creator confirms their email address.
              </div>
            ))}
          {!canEdit && !crawl.isPublic && (
            <div className="banner">
              👀 You're viewing a shared crawl (read-only). <Link to="/crawls/new">Plan your own on Pint Route</Link>
              {user === null && (
                <>
                  {" "}
                  or <Link to={`/login?next=${encodeURIComponent(`/c/${slug}`)}`}>log in</Link> if it's yours.
                </>
              )}{" "}
              <ReportButton slug={slug} className="banner-report" />
            </div>
          )}
          {actionError && (
            <div className="banner banner-error" role="alert">
              {actionError}
            </div>
          )}
        </div>
      )}

      <div className={`crawl-layout ${wide ? "wide" : ""}`}>
        <main className="crawl-main">
          {tab === "edit" && canEdit ? editPanel : tab === "map" ? <div className="map-tab">{map}</div> : stopsPanel}
        </main>
        {wide && <aside className="crawl-map">{map}</aside>}
      </div>

      {editingMeeting && (
        <MeetingPointSheet
          crawl={crawl}
          editToken={editToken}
          onSaved={(updated) => setCrawl(updated)}
          onClose={() => setEditingMeeting(false)}
        />
      )}
      {editingArea && (
        <AreaSheet
          crawl={crawl}
          editToken={editToken}
          onSaved={(updated) => setCrawl(updated)}
          onClose={() => setEditingArea(false)}
        />
      )}
      {sharing && (
        <ShareSheet
          name={crawl.name}
          slug={slug}
          editToken={canEdit ? editToken : null}
          locked={!shareable}
          isOwner={crawl.isOwner}
          onClose={() => setSharing(false)}
        />
      )}
    </div>
  );
}

/** A place to give Google Maps for directions. */
interface Spot {
  placeId: string;
  name: string;
  address: string;
}

/** Google Maps walking directions between two places (opens the app on phones). */
function directionsUrl(from: Spot, to: Spot): string {
  const params = new URLSearchParams({
    api: "1",
    origin: [from.name, from.address].filter(Boolean).join(", ") || from.placeId,
    origin_place_id: from.placeId,
    destination: [to.name, to.address].filter(Boolean).join(", ") || to.placeId,
    destination_place_id: to.placeId,
    travelmode: "walking",
  });
  return `https://www.google.com/maps/dir/?${params}`;
}

function LegRow({
  leg,
  failed,
  label = "Walk to next stop",
  prefix,
  from,
  to,
}: {
  leg: RouteLeg | null;
  failed: boolean;
  label?: string;
  prefix?: string;
  from?: Spot;
  to?: Spot;
}) {
  return (
    <div className="leg" aria-label={label}>
      <span className="leg-line" aria-hidden />
      <span className="leg-text">
        {prefix && <>{prefix} </>}
        {leg
          ? `🚶 ${formatDuration(leg.durationSeconds)} · ${formatDistance(leg.distanceMeters)}${leg.direct ? " · just across the road" : ""}`
          : failed
            ? "🚶 walk"
            : "🚶 …"}
      </span>
      {from && to && (
        <a className="leg-directions" href={directionsUrl(from, to)} target="_blank" rel="noreferrer">
          Directions ↗
        </a>
      )}
    </div>
  );
}
