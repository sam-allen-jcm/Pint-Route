import { useRef, useState } from "react";
import type { VenuePhoto } from "../../shared/types";
import { api } from "../api";
import { preparePhoto } from "../photoPrep";

/** Admins: add, reorder (make cover) and delete a venue's photos. */
export function VenuePhotosAdmin({
  slug,
  photos,
  onChange,
}: {
  slug: string;
  photos: VenuePhoto[];
  onChange: (photos: VenuePhoto[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const list = [...files];
    try {
      for (const [i, file] of list.entries()) {
        setBusy(`Uploading ${i + 1} of ${list.length}…`);
        onChange(await api.uploadVenuePhoto(slug, await preparePhoto(file)));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  async function act(fn: () => Promise<VenuePhoto[]>, label: string) {
    setBusy(label);
    setError(null);
    try {
      onChange(await fn());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack photo-admin">
      <h3 className="photo-admin-title">Photos</h3>
      <p className="small muted">
        The first photo is the cover. Avoid photos where people can be recognised. Location and camera details are
        removed before upload.
      </p>
      {photos.length > 0 && (
        <ul className="photo-admin-grid">
          {photos.map((p, i) => (
            <li key={p.id}>
              <img src={p.thumb} alt="" loading="lazy" />
              <div className="photo-admin-actions">
                {i === 0 ? (
                  <span className="badge public">Cover</span>
                ) : (
                  <button
                    type="button"
                    className="text-btn"
                    disabled={busy !== null}
                    onClick={() => act(() => api.makeCoverPhoto(p.id), "Saving…")}
                  >
                    Make cover
                  </button>
                )}
                <button
                  type="button"
                  className="text-btn danger"
                  disabled={busy !== null}
                  onClick={() => confirm("Delete this photo?") && act(() => api.deleteVenuePhoto(p.id), "Deleting…")}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <label className={`btn btn-ghost btn-small photo-upload ${busy ? "disabled" : ""}`}>
        {busy ?? "📷 Add photos"}
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          disabled={busy !== null}
          onChange={(e) => upload(e.target.files)}
        />
      </label>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
