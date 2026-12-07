/**
 * A venue's display address: its street lines, then village, town and postcode, without the
 * repeats the FSA's data often has (the town twice, the council's name, the postcode in a line,
 * or the venue's own name as the first line).
 */
export function formatVenueAddress(v: {
  name?: string | null;
  /** Old names too: the FSA's first line often starts with the name it had then. */
  previousNames?: string[];
  address: string | null;
  locality: string | null;
  town: string | null;
  postcode: string | null;
  localAuthority?: string | null;
}): string {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const tail = [v.locality, v.town].filter((s): s is string => Boolean(s?.trim()));
  const drop = new Set(
    [v.name, v.postcode, v.localAuthority, ...tail].filter((s): s is string => Boolean(s)).map(norm),
  );
  const seen = new Set<string>();
  const names = [v.name, ...(v.previousNames ?? [])].filter((n): n is string => Boolean(n?.trim()));
  // "Ye Olde Red Lion Green Lane" → "Green Lane"
  const withoutName = (part: string) => {
    for (const n of names) {
      if (part.toLowerCase().startsWith(`${n.toLowerCase()} `)) return part.slice(n.length).trim();
    }
    return part;
  };
  const street = (v.address ?? "")
    .split(",")
    .map((p) => withoutName(p.trim()))
    .filter((p) => {
      const n = norm(p);
      if (!n || drop.has(n) || seen.has(n)) return false;
      seen.add(n);
      return true;
    });
  const parts = [...street, ...tail.filter((t, i) => tail.findIndex((x) => norm(x) === norm(t)) === i)];
  if (v.postcode) parts.push(v.postcode);
  return parts.join(", ");
}
