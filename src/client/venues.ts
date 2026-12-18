import type { Operator, VenueKind } from "../shared/types";

export const KIND_LABELS: Record<VenueKind, string> = {
  pub: "Pub",
  bar: "Bar",
  taproom: "Taproom / brewery",
  nightclub: "Nightclub",
  club: "Club",
  other: "Other licensed venue",
};

export const OPERATOR_KIND_LABELS: Record<Operator["kind"], string> = {
  pub_company: "Pub company",
  brewery: "Brewery",
  independent: "Independent",
};

/** "Wetherspoon pub", "Shepherd Neame (brewery)", "Independent free house". */
export function operatorLine(op: Operator): string {
  if (op.kind === "independent") return "Independent free house";
  return op.kind === "brewery" ? `Brewery: ${op.name}` : `Pub company: ${op.name}`;
}

const SHORT_LABELS: Record<VenueKind, string> = {
  pub: "Pub",
  bar: "Bar",
  taproom: "Taproom",
  nightclub: "Nightclub",
  club: "Club",
  other: "Other",
};

/** "Pub", or "Pub & Bar" for a venue that's more than one type. */
export function kindsLabel(kind: VenueKind, extraKinds: VenueKind[] = []): string {
  if (!extraKinds.length) return KIND_LABELS[kind];
  return [kind, ...extraKinds].map((k) => SHORT_LABELS[k]).join(" & ");
}

/** Filter chips on the search and area pages ("" = everything except members' clubs). */
export const KIND_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All" },
  { value: "pub", label: "Pubs" },
  { value: "bar", label: "Bars" },
  { value: "taproom", label: "Taprooms" },
  { value: "nightclub", label: "Nightclubs" },
];

/** Admins also see what the public can't: clubs, and everything not listed (to check and correct). */
export const ADMIN_KIND_FILTERS = [...KIND_FILTERS, { value: "other", label: "Not listed" }];

/** "Reading" → "reading", "Newcastle upon Tyne" → "newcastle-upon-tyne" (area page URLs). */
export function areaSlug(area: string): string {
  return area
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The FSA's official rating image for a hygiene rating (files in `public/hygiene`, from the FSA's
 * open data image pack, unaltered). Scotland runs a different scheme (FHIS: Pass / Improvement
 * Required); Wales gets the bilingual badge. Null when there's no image for the value.
 */
export function hygieneBadge(rating: string, region: string | null | undefined): string | null {
  const scotland = region === "Scotland";
  const fhis: Record<string, string> = {
    Pass: "pass",
    "Pass and Eat Safe": "pass_and_eat_safe",
    "Improvement Required": "improvement_required",
    "Awaiting Inspection": "awaiting_inspection",
    AwaitingInspection: "awaiting_inspection",
    "Awaiting Publication": "awaiting_publication",
    AwaitingPublication: "awaiting_publication",
    Exempt: "exempt",
  };
  if (scotland || ["Pass", "Pass and Eat Safe", "Improvement Required"].includes(rating)) {
    return fhis[rating] ? `/hygiene/fhis_${fhis[rating]}.jpg` : null;
  }
  const fhrs: Record<string, string> = {
    "0": "0",
    "1": "1",
    "2": "2",
    "3": "3",
    "4": "4",
    "5": "5",
    Exempt: "exempt",
    AwaitingInspection: "awaitinginspection",
    "Awaiting Inspection": "awaitinginspection",
    AwaitingPublication: "awaitingpublication",
    "Awaiting Publication": "awaitingpublication",
  };
  const key = fhrs[rating];
  if (!key) return null;
  return `/hygiene/fhrs_${key}_${region === "Wales" ? "cy" : "en"}-gb.svg`;
}

/** Food hygiene rating values from the Food Standards Agency, in plain English. */
export function hygieneLabel(rating: string): string {
  const labels: Record<string, string> = {
    "5": "5 (very good)",
    "4": "4 (good)",
    "3": "3 (generally satisfactory)",
    "2": "2 (improvement necessary)",
    "1": "1 (major improvement necessary)",
    "0": "0 (urgent improvement necessary)",
    Pass: "Pass",
    "Pass and Eat Safe": "Pass and Eat Safe",
    "Improvement Required": "Improvement required",
    AwaitingInspection: "Awaiting inspection",
    AwaitingPublication: "Awaiting publication",
    Exempt: "Exempt",
  };
  return labels[rating] ?? rating;
}
