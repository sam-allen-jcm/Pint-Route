// The Pint Route map look: OpenFreeMap's clean "positron" style, recoloured to match the site
// (cream, wood, brass), without other businesses' icons, bus stops or 3D buildings, so our pub
// pins stand out. Works by what each layer shows (its OpenMapTiles source layer and type), so it
// doesn't depend on exact layer names.

/** OpenFreeMap's flat, quiet base style. To self-host later, change this URL. */
export const BASE_STYLE = "https://tiles.openfreemap.org/styles/positron";

export interface Palette {
  background: string;
  land: string; // residential/other land use
  park: string;
  water: string;
  building: string;
  buildingOutline: string;
  road: string;
  roadMajor: string;
  roadCasing: string;
  path: string;
  rail: string;
  boundary: string;
  label: string;
  labelMinor: string;
  labelHalo: string;
  waterLabel: string;
}

export const LIGHT: Palette = {
  background: "#f4ecdb",
  land: "#efe5d0",
  park: "#dfe5c6",
  water: "#bcd6de",
  building: "#e6d9c0",
  buildingOutline: "#d8c7a6",
  road: "#ffffff",
  roadMajor: "#f6dfaa",
  roadCasing: "#dcc9a5",
  path: "#d3c19f",
  rail: "#c9b89a",
  boundary: "#b9a283",
  label: "#4a3526",
  labelMinor: "#7a6656",
  labelHalo: "#f8f1e3",
  waterLabel: "#4f7f8f",
};

export const DARK: Palette = {
  background: "#21170f",
  land: "#261a12",
  park: "#2a3021",
  water: "#1d3038",
  building: "#33241a",
  buildingOutline: "#3f2d20",
  road: "#4a3626",
  roadMajor: "#6b4f2c",
  roadCasing: "#2b1d14",
  path: "#4a3626",
  rail: "#4a3a2c",
  boundary: "#6b5640",
  label: "#ecdcc0",
  labelMinor: "#bba68f",
  labelHalo: "#1b120c",
  waterLabel: "#8fb6c4",
};

type Layer = {
  id: string;
  type: string;
  "source-layer"?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  filter?: unknown;
};
type Style = { layers: Layer[]; [key: string]: unknown };

const MAJOR = /motorway|trunk|primary/;

/** Returns a copy of an OpenMapTiles style recoloured with `p` and decluttered. */
export function pintRouteStyle<T extends Style>(base: T, p: Palette): T {
  const layers: Layer[] = [];
  for (const original of base.layers) {
    const l: Layer = { ...original, paint: { ...(original.paint ?? {}) }, layout: { ...(original.layout ?? {}) } };
    const src = l["source-layer"] ?? "";
    const id = l.id.toLowerCase();
    const filter = JSON.stringify(l.filter ?? "");

    // Declutter: no 3D buildings, no shop/café/bus-stop icons or labels, no house numbers.
    if (l.type === "fill-extrusion") continue;
    if (src === "poi" || src === "aerodrome_label" || src === "housenumber" || src === "mountain_peak") continue;

    if (l.type === "background") {
      l.paint!["background-color"] = p.background;
    } else if (l.type === "fill") {
      if (src === "water") l.paint!["fill-color"] = p.water;
      else if (src === "park" || (src === "landcover" && /grass|wood|wetland|park/.test(filter + id)))
        l.paint!["fill-color"] = p.park;
      else if (src === "building") {
        l.paint!["fill-color"] = p.building;
        l.paint!["fill-outline-color"] = p.buildingOutline;
      } else if (src === "landuse" || src === "landcover") l.paint!["fill-color"] = p.land;
      delete l.paint!["fill-pattern"];
    } else if (l.type === "line") {
      if (src === "waterway") l.paint!["line-color"] = p.water;
      else if (src === "boundary") l.paint!["line-color"] = p.boundary;
      else if (src === "transportation") {
        const what = id + filter;
        if (/rail|transit/.test(what)) l.paint!["line-color"] = p.rail;
        else if (/casing/.test(id)) l.paint!["line-color"] = p.roadCasing;
        else if (/path|track|footway|pedestrian|cycleway|steps|bridleway/.test(what)) l.paint!["line-color"] = p.path;
        else l.paint!["line-color"] = MAJOR.test(what) ? p.roadMajor : p.road;
      }
    } else if (l.type === "symbol") {
      // Text only: road shields and other icons go.
      delete l.layout!["icon-image"];
      const water = src === "water_name" || src === "waterway";
      l.paint!["text-color"] = water ? p.waterLabel : src === "transportation_name" ? p.labelMinor : p.label;
      l.paint!["text-halo-color"] = p.labelHalo;
      l.paint!["text-halo-width"] = 1.4;
    }
    layers.push(l);
  }
  return { ...base, layers };
}

let baseStyle: Promise<Style> | null = null;

/** The base style (fetched once per page view), recoloured for light or dark mode. */
export async function loadPintRouteStyle(dark: boolean): Promise<Style> {
  baseStyle ??= fetch(BASE_STYLE).then((r) => {
    if (!r.ok) throw new Error(`Map style ${r.status}`);
    return r.json() as Promise<Style>;
  });
  try {
    return pintRouteStyle(await baseStyle, dark ? DARK : LIGHT);
  } catch (err) {
    baseStyle = null; // try again next time
    throw err;
  }
}
