// Turning a Food Standards Agency record into a directory entry: a proper venue name,
// what kind of place it is, and its postal town and village. The FSA's data is
// typed in by hundreds of councils, so this is all careful guesswork; admins can
// correct any venue by hand (which then survives re-imports).

export type ParsedKind = "pub" | "bar" | "taproom" | "nightclub" | "club" | "other";

export interface ParsedVenue {
  name: string;
  kind: ParsedKind;
  /** Postal town or city, e.g. "Newbury". Null if the address doesn't say. */
  town: string | null;
  /** Village or district within the town, e.g. "Chieveley". */
  locality: string | null;
  /** Address lines, tidied, comma separated. */
  address: string;
}

const SMALL_WORDS = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "the", "to", "upon", "under"]);

/** "THE KINGS ARMS" → "The Kings Arms"; "Crown (The)" → "The Crown". Leaves mixed case alone. */
export function tidyName(raw: string): string {
  let name = raw.trim().replace(/\s+/g, " ");
  const the = name.match(/^(.*?)[\s,]*\(?\bthe\)?$/i);
  if (the && the[1] && /\(the\)$|,\s*the$/i.test(name)) name = `The ${the[1]}`;
  if (name === name.toUpperCase() && /[A-Z]/.test(name)) {
    name = name
      .toLowerCase()
      .split(" ")
      .map((w, i) => {
        if (i > 0 && SMALL_WORDS.has(w)) return w;
        return w.replace(/(^|[-(/'’.&])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
      })
      .join(" ")
      .replace(/(['’])S\b/g, "$1s");
  }
  return name;
}

const titleIfUpper = (s: string) => (s === s.toUpperCase() && /[A-Z]/.test(s) ? tidyName(s) : s);

/** Ceremonial and historic counties, nations and the like: never a town. */
export const COUNTIES = new Set(
  [
    "bedfordshire",
    "berkshire",
    "buckinghamshire",
    "bucks",
    "cambridgeshire",
    "cheshire",
    "cornwall",
    "cumbria",
    "derbyshire",
    "devon",
    "dorset",
    "durham",
    "county durham",
    "co durham",
    "east sussex",
    "essex",
    "gloucestershire",
    "glos",
    "hampshire",
    "hants",
    "herefordshire",
    "hertfordshire",
    "herts",
    "kent",
    "lancashire",
    "lancs",
    "leicestershire",
    "leics",
    "lincolnshire",
    "lincs",
    "norfolk",
    "northamptonshire",
    "northants",
    "northumberland",
    "nottinghamshire",
    "notts",
    "oxfordshire",
    "oxon",
    "rutland",
    "shropshire",
    "somerset",
    "staffordshire",
    "staffs",
    "suffolk",
    "surrey",
    "warwickshire",
    "west sussex",
    "wiltshire",
    "wilts",
    "worcestershire",
    "worcs",
    "north yorkshire",
    "east yorkshire",
    "west yorkshire",
    "south yorkshire",
    "east riding of yorkshire",
    "yorkshire",
    "greater london",
    "greater manchester",
    "merseyside",
    "tyne and wear",
    "tyne & wear",
    "west midlands",
    "isle of wight",
    "middlesex",
    "avon",
    "cleveland",
    "humberside",
    "cumberland",
    "westmorland",
    "england",
    "wales",
    "scotland",
    "united kingdom",
    "uk",
    "great britain",
    "gb",
    "northern ireland",
    "gwynedd",
    "powys",
    "dyfed",
    "gwent",
    "clwyd",
    "glamorgan",
    "south glamorgan",
    "mid glamorgan",
    "west glamorgan",
    "anglesey",
    "isle of anglesey",
    "fife",
    "lothian",
    "strathclyde",
    "highland",
    "grampian",
    "tayside",
    "lanarkshire",
    "ayrshire",
    "aberdeenshire",
    "argyll",
    "argyll and bute",
    "dumfriesshire",
    "perthshire",
    "midlothian",
    "east lothian",
    "west lothian",
    "renfrewshire",
    "stirlingshire",
    "inverness-shire",
    "moray",
    "angus",
    "county antrim",
    "county down",
    "county armagh",
    "county tyrone",
    "county fermanagh",
    "county londonderry",
    "co antrim",
    "co down",
    "co armagh",
    "co tyrone",
    "co fermanagh",
    "co londonderry",
  ].map((c) => c.toLowerCase()),
);

const STREET_RE =
  /\b(road|rd|street|st|lane|ln|avenue|ave|square|place|parade|hill|way|row|terrace|walk|close|green|drive|crescent|court|gardens|grove|mews|broadway|precinct|centre|center|market|quay|wharf|yard|estate|industrial|business park|retail park|unit|units|floor)\b/i;
const isStreetLike = (line: string) => /\d/.test(line) || STREET_RE.test(line);

/** A company rather than a venue name. */
const COMPANY_RE =
  /\b(ltd|limited|plc|llp|inc|catering|caterers|trading|hospitality|services|management|enterprises|holdings|ventures|group)\b\.?/i;

/** Places that aren't pubs or bars at all (they still serve alcohol, so the FSA lists them). */
const OTHER_RE =
  /\b(leisure (centre|center|club)|david lloyd|virgin active|nuffield|gym|fitness|health club|spa|village hall|town hall|parish hall|church hall|community (centre|center|hall)|memorial hall|scouts?|school|college|university|academy|nursery|hospital|care home|cinema|theatre|theater|bingo|casino|caterers?|catering|outside bar|mobile bar|marquee|festival|stadium|arena|racecourse|conference)\b/i;

/** Members' and sports clubs, judged from the venue's name. */
const CLUB_NAME_RE =
  /\b(cricket|rugby|football|golf|tennis|bowls|bowling|hockey|squash|social club|working ?men'?s|conservative|labour club|liberal club|legion|rfc|r\.f\.c|sailing|rowing|yacht|masonic|veterans|servicemen'?s|members'? club|sports? club|sports? (ground|centre|center|association)|recreation club|ex-?services)\b|\b(fc|afc|cc|rfc)$|\bclub$/i;
/** "The Cocktail Club", "Comedy Club": bars, not members' clubs. */
const BAR_CLUB_RE = /\b(cocktail|comedy|jazz|supper|dance|music|gin|wine|cigar|karaoke) club$/i;

/** Clubs judged from the address (a bar *at* a golf or rugby club). */
const CLUB_ADDRESS_RE =
  /\b((golf|cricket|rugby|football|tennis|bowls|bowling|hockey|squash|sports?|social|sailing|rowing|yacht|working ?men'?s|conservative|labour|liberal|members'?) club|club ?house|pavilion|sports ground|recreation ground|playing fields?|british legion|rfc|afc|r\.f\.c)\b/i;

/**
 * `building` is the start of address line 1 when it names a building rather than a street
 * ("Newbury Rugby Football Club" in "Newbury Rugby Football Club Monks Lane").
 */
export function guessKind(name: string, address = "", building = ""): ParsedKind {
  const n = name.toLowerCase();
  if (/\bnight ?club\b/.test(n)) return "nightclub";
  if (BAR_CLUB_RE.test(n)) return "bar";
  if (OTHER_RE.test(n)) return "other";
  // A club bar in a village hall or school is still a club.
  if (OTHER_RE.test(building)) return CLUB_NAME_RE.test(n) ? "club" : "other";
  if (CLUB_NAME_RE.test(n) || CLUB_ADDRESS_RE.test(address)) return "club";
  if (/\b(tap ?room|tap ?house|brewery|brewing|brew ?co|brewpub|brew ?house)\b/.test(n)) return "taproom";
  if (/\b(bar|lounge|cocktails?|wine bar)\b/.test(n) && !/\b(inn|arms|tavern)\b/.test(n)) return "bar";
  return "pub";
}

/** The building named at the start of address line 1, if it names one rather than a street. */
function buildingName(line1: string | undefined): string | null {
  const lead = (line1 ?? "").split(/^\d|\s\d|,/)[0].trim();
  if (lead.length < 3 || !/[a-z]/i.test(lead)) return null;
  // "Coronation Hall Inkpen Road" → "Coronation Hall"
  const named = lead.match(
    /^(.*?\b(hall|centre|center|club|ground|institute|church|chapel|pavilion|house|inn|arms|tavern|hotel|bar|pub|tap|bingo|leisure))\b/i,
  );
  if (named) return named[1].trim();
  return isStreetLike(lead) ? null : lead;
}

/** "Newbury Catering Ltd at The Newbury" → "The Newbury"; a company name → the venue named on address line 1. */
function rescueName(raw: string, line1: string | undefined, places: Set<string>): { name: string; company: boolean } {
  const at = raw.match(/^(.*?)\s+(?:@|at|t\/a|trading as)\s+(.+)$/i);
  if (at && COMPANY_RE.test(at[1])) return { name: tidyName(at[2]), company: false };
  if (!COMPANY_RE.test(raw)) return { name: raw, company: false };
  // "The Butt Inn Limited" → "The Butt Inn".
  const bare = raw.replace(/[\s,]+(ltd|limited|plc|llp)\.?$/i, "").trim();
  if (bare !== raw && bare.length >= 3 && !COMPANY_RE.test(bare)) return { name: bare, company: false };
  // The venue's name often starts address line 1: "Lock Stock And Barrel 104 Northbrook Street".
  const lead = buildingName(line1);
  if (lead && !places.has(lead.toLowerCase())) return { name: tidyName(lead), company: false };
  return { name: raw, company: true };
}

/** Share of words in common (0–1), ignoring filler like "the", "inn", "pub". */
const FILLER = new Set([
  "the",
  "and",
  "of",
  "at",
  "inn",
  "pub",
  "bar",
  "ph",
  "public",
  "house",
  "hotel",
  "ltd",
  "limited",
]);
function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/['’]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !FILLER.has(w)),
  );
}
/** Like nameSimilarity, but out of the longer name's words: "Market Convenience Store" is not "Market House". */
export function nameOverlap(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  let common = 0;
  x.forEach((w) => y.has(w) && common++);
  return common / Math.max(x.size, y.size);
}

export function nameSimilarity(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  let common = 0;
  x.forEach((w) => y.has(w) && common++);
  return common / Math.min(x.size, y.size);
}

/**
 * Reads the postal town and village from free-form address lines, e.g.
 * ["Ye Olde Red Lion Green Lane", "Chieveley", "Newbury", "West Berkshire"] → Newbury / Chieveley.
 * Trailing counties and council names ("West Berkshire") are dropped first, except when the council
 * name *is* the town (Reading's council is "Reading").
 */
export function parseTownAndLocality(
  lines: string[],
  venueName: string,
  authority: string | null,
  authorities: Set<string>,
): { town: string | null; locality: string | null } {
  const L = lines.map(titleIfUpper);
  // Only councils whose names aren't also a town ("West Berkshire", "Vale of White Horse"), so
  // "…, Caversham, Reading" keeps Reading (council *and* town) with Caversham as the area.
  const isCouncil = (l: string) =>
    (authorities.has(l.toLowerCase()) || l.toLowerCase() === authority?.toLowerCase()) &&
    /\b(north|south|east|west|mid|central|vale|and|of|forest|valley|district|borough|county|dales|downs|moors|coast|heath|chase|isles?)\b|shire$/i.test(
      l,
    );
  let end = L.length;
  let droppedCouncil = false;
  while (end > 0) {
    const line = L[end - 1];
    if (COUNTIES.has(line.toLowerCase())) {
      end--;
      continue;
    }
    // "…, Newbury, West Berkshire": drop the council (once, from the end) if a town comes before it.
    // A council name further in is a postal town ("…, Reading, West Berkshire").
    const prev = L[end - 2];
    if (
      !droppedCouncil &&
      isCouncil(line) &&
      prev &&
      end - 2 > 0 &&
      !isStreetLike(prev) &&
      !COUNTIES.has(prev.toLowerCase())
    ) {
      droppedCouncil = true;
      end--;
      continue;
    }
    break;
  }
  const townIndex = end - 1;
  if (townIndex < 0) return { town: null, locality: null };
  const town = L[townIndex];
  // Line 1 on its own is usually the building or the street, not a town.
  const sameAsVenue = town.toLowerCase().replace(/^the\s+/, "") === venueName.toLowerCase().replace(/^the\s+/, "");
  if (isStreetLike(town) || (townIndex === 0 && L.length > 1) || sameAsVenue) {
    return { town: null, locality: null };
  }
  const before = L[townIndex - 1];
  const locality =
    before &&
    !isStreetLike(before) &&
    !COUNTIES.has(before.toLowerCase()) &&
    before.toLowerCase() !== town.toLowerCase() &&
    before.toLowerCase().replace(/^the\s+/, "") !== venueName.toLowerCase().replace(/^the\s+/, "")
      ? before
      : null;
  return { town, locality };
}

export function parseVenue(input: {
  businessName: string;
  lines: string[];
  authority: string | null;
  /** Every council name, lower case (from the FSA's list). */
  authorities: Set<string>;
}): ParsedVenue {
  const lines = input.lines.map((l) => l.trim()).filter(Boolean);
  const { name, company } = rescueName(tidyName(input.businessName), lines[0], input.authorities);
  const address = lines.map(titleIfUpper).join(", ");
  const { town, locality } = parseTownAndLocality(lines, name, input.authority, input.authorities);
  // A bar run inside a hall, church or community building ("Socialeyes", at "Coronation Hall …").
  const building = buildingName(lines[0]) ?? "";
  const insideHall =
    /\b(hall|centre|center|institute|church|chapel|pavilion)\b/i.test(building) && nameSimilarity(building, name) < 0.5;
  const guessed = guessKind(name, address, building);
  const kind = company ? "other" : insideHall && guessed === "pub" ? "other" : guessed;
  return { name, kind, town, locality, address };
}

// ---------- Google: is this place a pub? ----------

/** Google types that make somewhere a drinking place, by how we list it. */
const PUB_TYPES = ["pub", "irish_pub", "gastropub", "beer_garden"];
const TAPROOM_TYPES = ["brewery", "brewpub"];
const BAR_TYPES = ["bar", "wine_bar", "cocktail_bar", "sports_bar", "lounge_bar", "bar_and_grill"];
const NIGHTCLUB_TYPES = ["night_club"];
const SPECIFIC_BAR_TYPES = ["wine_bar", "cocktail_bar", "sports_bar", "lounge_bar"];

/**
 * Other types a venue also is, besides its main one. Google tags almost every pub "bar", so a plain
 * "bar" tag only counts for nightclubs; pubs need a specific one (cocktail, wine, sports or lounge bar).
 */
export function googleExtraKinds(main: ParsedKind, types: string[] = []): ParsedKind[] {
  const has = (list: string[]) => types.some((t) => list.includes(t));
  const extra: ParsedKind[] = [];
  if (main !== "pub" && has(PUB_TYPES.filter((t) => t !== "beer_garden"))) extra.push("pub");
  if (main !== "bar" && has(main === "nightclub" ? BAR_TYPES : SPECIFIC_BAR_TYPES)) extra.push("bar");
  if (main !== "taproom" && has(TAPROOM_TYPES)) extra.push("taproom");
  if (main !== "nightclub" && has(NIGHTCLUB_TYPES)) extra.push("nightclub");
  return extra;
}

/** ["bar", "nightclub"] → ",bar,nightclub," (null when empty), the form stored in venues.extra_kinds. */
export function kindsColumn(kinds: string[]): string | null {
  return kinds.length ? `,${kinds.join(",")},` : null;
}

/** What we ask Google for (all valid "Table A" place types). */
export const SEARCH_TYPES = ["pub", "bar", "brewery", "brewpub", "beer_garden", "gastropub", "irish_pub", "night_club"];
/** A hotel or golf club with a bar isn't a pub. */
const NOT_PUBS = new Set([
  "lodging",
  "hotel",
  "motel",
  "bed_and_breakfast",
  "golf_course",
  "gym",
  "fitness_center",
  "sports_club",
  "sports_complex",
  "stadium",
  "casino",
  "movie_theater",
  "bowling_alley",
  "community_center",
  "church",
  "school",
  "university",
  "event_venue",
  "wedding_venue",
  "banquet_hall",
]);

/** How we list a Google place, or null if it isn't a drinking place. */
export function googleKind(primaryType: string | undefined, types: string[] = []): ParsedKind | null {
  if (primaryType && NOT_PUBS.has(primaryType)) return null;
  const has = (list: string[]) => (primaryType && list.includes(primaryType)) || types.some((t) => list.includes(t));
  if (primaryType && PUB_TYPES.includes(primaryType)) return "pub";
  if (primaryType && TAPROOM_TYPES.includes(primaryType)) return "taproom";
  if (primaryType && BAR_TYPES.includes(primaryType)) return "bar";
  if (primaryType && NIGHTCLUB_TYPES.includes(primaryType)) return "nightclub";
  if (has(PUB_TYPES)) return "pub";
  if (has(TAPROOM_TYPES)) return "taproom";
  if (has(BAR_TYPES)) return "bar";
  if (has(NIGHTCLUB_TYPES)) return "nightclub";
  return null;
}

/** "Eldon Arms PH 19 Eldon Terrace" → "Eldon Arms" (councils often put the pub's name before "PH"). */
export function pubNameInAddress(address: string): string | null {
  const m = address.match(/^\s*(?:the\s+)?(.+?)\s+(?:p\.?h\.?|public house)\b/i);
  return m && /[a-z]/i.test(m[1]) ? m[1].trim() : null;
}
