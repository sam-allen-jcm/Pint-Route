import assert from "node:assert/strict";
import { test } from "node:test";
import { LIGHT, pintRouteStyle } from "../src/client/mapStyle.ts";

const base = {
  version: 8,
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#eee" } },
    { id: "water", type: "fill", "source-layer": "water", paint: { "fill-color": "#aaa" } },
    { id: "park", type: "fill", "source-layer": "park", paint: { "fill-color": "#ccc" } },
    { id: "building", type: "fill", "source-layer": "building", paint: { "fill-color": "#ddd" } },
    { id: "building-3d", type: "fill-extrusion", "source-layer": "building", paint: {} },
    { id: "highway_motorway_casing", type: "line", "source-layer": "transportation", paint: { "line-color": "#999" } },
    { id: "highway_motorway_inner", type: "line", "source-layer": "transportation", paint: { "line-color": "#999" } },
    { id: "highway_minor", type: "line", "source-layer": "transportation", paint: { "line-color": "#999" } },
    { id: "poi_bus", type: "symbol", "source-layer": "poi", layout: { "icon-image": "bus" }, paint: {} },
    {
      id: "road_label",
      type: "symbol",
      "source-layer": "transportation_name",
      layout: { "text-field": "{name}" },
      paint: {},
    },
    {
      id: "place_town",
      type: "symbol",
      "source-layer": "place",
      layout: { "text-field": "{name}", "icon-image": "dot" },
      paint: {},
    },
  ],
};

test("pintRouteStyle recolours by what each layer shows and declutters", () => {
  const s = pintRouteStyle(base, LIGHT);
  const by = Object.fromEntries(s.layers.map((l) => [l.id, l]));
  assert.equal(by.background.paint!["background-color"], LIGHT.background);
  assert.equal(by.water.paint!["fill-color"], LIGHT.water);
  assert.equal(by.park.paint!["fill-color"], LIGHT.park);
  assert.equal(by.building.paint!["fill-color"], LIGHT.building);
  assert.equal(by["building-3d"], undefined, "no 3D buildings");
  assert.equal(by.poi_bus, undefined, "no business or bus-stop icons");
  assert.equal(by.highway_motorway_casing.paint!["line-color"], LIGHT.roadCasing);
  assert.equal(by.highway_motorway_inner.paint!["line-color"], LIGHT.roadMajor);
  assert.equal(by.highway_minor.paint!["line-color"], LIGHT.road);
  assert.equal(by.road_label.paint!["text-color"], LIGHT.labelMinor);
  assert.equal(by.place_town.layout!["icon-image"], undefined, "labels are text only");
  assert.equal(base.layers[0].paint["background-color"], "#eee", "the base style isn't changed");
});
