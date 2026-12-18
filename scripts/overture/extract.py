"""Extract UK pubs, bars, taprooms and nightclubs from the latest Overture Maps Places release.

Run monthly by .github/workflows/overture.yml. Writes one small JSON file per half-degree tile to
public/data/overture/ (served only to the Worker, see /data/* in src/worker/index.ts), plus meta.json.

Overture's Places data is free to store and reuse: CDLA Permissive 2.0 (Meta, Microsoft, BrightQuery and others),
Apache 2.0 (Foursquare) and CC0 (AllThePlaces). See public/data/overture/NOTICE.txt.

    pip install pyarrow
    python scripts/overture/extract.py [--release 2026-12-16.0] [--out public/data/overture]
"""

import argparse
import json
import math
import os
import re
import sys
import urllib.request

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as pafs

BUCKET = "overturemaps-us-west-2"
# Great Britain and Northern Ireland (the FSA covers both).
BOX = {"xmin": -8.7, "xmax": 1.9, "ymin": 49.8, "ymax": 60.95}
TILE = 0.5

# Overture's taxonomy (the most specific category) -> how Pint Route lists it.
KINDS = {
    "pub": "pub", "irish_pub": "pub", "gastropub": "pub", "beer_garden": "pub",
    "brewery": "taproom", "brewpub": "taproom", "cidery": "taproom", "taproom": "taproom",
    "bar": "bar", "beer_bar": "bar", "cocktail_bar": "bar", "wine_bar": "bar", "sports_bar": "bar",
    "gay_bar": "bar", "lounge": "bar", "speakeasy": "bar", "dive_bar": "bar", "whiskey_bar": "bar",
    "piano_bar": "bar", "tiki_bar": "bar", "sake_bar": "bar", "karaoke_bar": "bar", "irish_bar": "bar",
    "dance_club": "nightclub", "nightclub": "nightclub", "night_club": "nightclub", "nightlife_venue": "nightclub",
}
# Never drinking places, even inside the "bar" branch.
SKIP = {"hookah_bar", "hotel_bar", "smoothie_juice_bar", "adult_entertainment_venue", "strip_club", "tapas_bar"}


def latest_release() -> str:
    url = f"https://{BUCKET}.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/"
    with urllib.request.urlopen(url, timeout=60) as r:
        body = r.read().decode()
    releases = sorted(re.findall(r"<Prefix>release/([^<]+)/</Prefix>", body))
    if not releases:
        sys.exit("No Overture releases found")
    return releases[-1]


def kind_of(taxonomy) -> str | None:
    if not taxonomy:
        return None
    primary = taxonomy.get("primary")
    hierarchy = taxonomy.get("hierarchy") or []
    if primary in SKIP or any(h in SKIP for h in hierarchy):
        return None
    if primary in KINDS:
        return KINDS[primary]
    # e.g. ['food_and_drink', 'alcoholic_beverage_venue', 'bar', 'some_new_bar_type']
    for h in reversed(hierarchy):
        if h in KINDS:
            return KINDS[h]
    return None


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--release", default=None)
    ap.add_argument("--out", default="public/data/overture")
    args = ap.parse_args()
    release = args.release or latest_release()
    print("Overture release", release, flush=True)

    s3 = pafs.S3FileSystem(anonymous=True, region="us-west-2")
    data = ds.dataset(f"{BUCKET}/release/{release}/theme=places/type=place", filesystem=s3, format="parquet")
    f = (
        (pc.field("bbox", "xmin") >= BOX["xmin"]) & (pc.field("bbox", "xmax") <= BOX["xmax"])
        & (pc.field("bbox", "ymin") >= BOX["ymin"]) & (pc.field("bbox", "ymax") <= BOX["ymax"])
    )
    cols = ["id", "names", "taxonomy", "addresses", "confidence", "operating_status", "bbox"]
    tiles: dict[str, list] = {}
    seen = kept = 0
    for batch in data.to_batches(columns=cols, filter=f, batch_size=50_000):
        for r in batch.to_pylist():
            seen += 1
            kind = kind_of(r["taxonomy"])
            if not kind:
                continue
            status = r["operating_status"]
            if status in ("permanently_closed", "closed"):
                continue
            addr = (r["addresses"] or [{}])[0] or {}
            country = (addr.get("country") or "").upper()
            if country and country != "GB":
                continue
            name = ((r["names"] or {}).get("primary") or "").strip()
            if not name:
                continue
            b = r["bbox"]
            lat = round((b["ymin"] + b["ymax"]) / 2, 6)
            lng = round((b["xmin"] + b["xmax"]) / 2, 6)
            key = f"{math.floor(lat / TILE)}_{math.floor(lng / TILE)}"
            tiles.setdefault(key, []).append([
                r["id"], name, kind, lat, lng,
                (addr.get("freeform") or "").strip() or None,
                (addr.get("locality") or "").strip() or None,
                (addr.get("postcode") or "").strip().upper() or None,
                round(r["confidence"] or 0, 2),
            ])
            kept += 1
        print(f"  scanned {seen:,} places, kept {kept:,}", flush=True)

    os.makedirs(args.out, exist_ok=True)
    for old in os.listdir(args.out):
        if old.startswith("t_") and old.endswith(".json"):
            os.remove(os.path.join(args.out, old))
    for key, rows in tiles.items():
        rows.sort(key=lambda x: x[0])  # stable order keeps monthly git diffs small
        with open(os.path.join(args.out, f"t_{key}.json"), "w") as fh:
            json.dump(rows, fh, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(args.out, "meta.json"), "w") as fh:
        json.dump({"release": release, "tile": TILE, "places": kept, "tiles": sorted(tiles),
                   "columns": ["id", "name", "kind", "lat", "lng", "address", "locality", "postcode", "confidence"]},
                  fh, indent=1)
    print(f"Wrote {kept:,} places in {len(tiles)} tiles to {args.out}")


if __name__ == "__main__":
    main()
