import { useState, type FormEvent } from "react";
import { REPORT_REASONS } from "../../shared/types";
import { api } from "../api";
import { LEGAL } from "../legal/config";

/** A "Report" link that opens a short form. Reports go to the admin dashboard. */
export function ReportButton({ slug, className }: { slug: string; className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`text-btn ${className}`} onClick={() => setOpen(true)}>
        Report
      </button>
      {open && <ReportSheet slug={slug} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReportSheet({ slug, onClose }: { slug: string; onClose: () => void }) {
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
      await api.reportCrawl(slug, reason, details.trim());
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
        aria-label="Report this crawl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden />
        <h2>Report this crawl</h2>
        {sent ? (
          <div className="stack">
            <p>Thanks. We'll take a look and remove it if it breaks our Terms.</p>
            <button className="btn btn-primary btn-block" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="stack" noValidate>
            <fieldset className="report-reasons">
              <legend className="small muted">What's wrong with it?</legend>
              {Object.entries(REPORT_REASONS).map(([value, label]) => (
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
