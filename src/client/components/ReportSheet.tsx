import { useState, type FormEvent } from "react";
import { REPORT_REASONS, VENUE_REPORT_REASONS } from "../../shared/types";
import { api } from "../api";
import { LEGAL } from "../legal/config";

interface Target {
  title: string;
  question: string;
  reasons: Record<string, string>;
  thanks: string;
  send: (reason: string, details: string) => Promise<unknown>;
}

const crawlTarget = (slug: string): Target => ({
  title: "Report this crawl",
  question: "What's wrong with it?",
  reasons: REPORT_REASONS,
  thanks: "Thanks. We'll take a look and remove it if it breaks our Terms.",
  send: (reason, details) => api.reportCrawl(slug, reason, details),
});

const venueTarget = (slug: string): Target => ({
  title: "Closed or changed?",
  question: "What's changed?",
  reasons: VENUE_REPORT_REASONS,
  thanks: "Thanks for letting us know. We'll check and update the listing.",
  send: (reason, details) => api.reportVenue(slug, reason, details),
});

/** A "Report" link that opens a short form. Reports go to the admin dashboard. */
export function ReportButton({ slug, className }: { slug: string; className: string }) {
  return <ReportLink target={crawlTarget(slug)} label="Report" className={className} />;
}

/** "Closed or changed?" on a pub page. */
export function VenueReportButton({ slug, className }: { slug: string; className: string }) {
  return <ReportLink target={venueTarget(slug)} label="Closed or changed? Tell us" className={className} />;
}

function ReportLink({ target, label, className }: { target: Target; label: string; className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`text-btn ${className}`} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && <ReportSheet target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReportSheet({ target, onClose }: { target: Target; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await target.send(reason, details.trim());
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={target.title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden />
        <h2>{target.title}</h2>
        {sent ? (
          <div className="stack">
            <p>{target.thanks}</p>
            <button className="btn btn-primary btn-block" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="stack" noValidate>
            <fieldset className="report-reasons">
              <legend className="small muted">{target.question}</legend>
              {Object.entries(target.reasons).map(([value, label]) => (
                <label key={value} className="check">
                  <input
                    type="radio"
                    name="reason"
                    value={value}
                    checked={reason === value}
                    onChange={() => setReason(value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
            <label className="field">
              <span>More detail (optional)</span>
              <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} rows={3} />
              <span className="hint">
                Don't include anyone's personal details. Urgent or legal matters: email{" "}
                <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>.
              </span>
            </label>
            {error && (
              <p className="error small" role="alert">
                {error}
              </p>
            )}
            <button className="btn btn-primary btn-block" disabled={busy || !reason}>
              {busy ? "Sending…" : "Send report"}
            </button>
            <button type="button" className="btn btn-plain btn-block" onClick={onClose}>
              Cancel
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
