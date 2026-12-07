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
