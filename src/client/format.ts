import type { BusinessStatus } from "../shared/types";

export function formatDuration(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0)} km`;
}

export function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function statusLabel(status: BusinessStatus): string | null {
  switch (status) {
    case "CLOSED_PERMANENTLY":
      return "Permanently closed";
    case "CLOSED_TEMPORARILY":
      return "Temporarily closed";
    case "OPERATIONAL":
      return null;
    default:
      return "Status unknown";
  }
}

/** "Monday: 11:00 AM – 11:00 PM" → "11:00 AM – 11:00 PM" */
export function stripDay(line: string): string {
  const i = line.indexOf(": ");
  return i >= 0 ? line.slice(i + 2) : line;
}

export { decodePolyline } from "../shared/geo";
