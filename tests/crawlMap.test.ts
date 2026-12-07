import assert from "node:assert/strict";
import { test } from "node:test";
import { stopKey, usesOwnMap } from "../src/shared/crawlMap.ts";
import { decodePolyline, encodePolyline, pathMeters } from "../src/shared/geo.ts";

const venue = (slug: string, location: { lat: number; lng: number } | null = { lat: 51.45, lng: -0.97 }) => ({
  slug,
  name: slug,
  address: "",
  location,
  closed: false,
  photoUrl: null,
});

test("crawls of our own pubs use our own map", () => {
  assert.equal(usesOwnMap([], null), true);
  assert.equal(usesOwnMap([{ venue: venue("a") }, { venue: venue("b") }], null), true);
  assert.equal(usesOwnMap([{ venue: venue("a") }], { kind: "pin" }), true);
  assert.equal(usesOwnMap([{ venue: venue("a") }], { kind: "venue" }), true);
});

test("any Google place keeps Google's map", () => {
  assert.equal(usesOwnMap([{ venue: venue("a") }, { venue: null }], null), false);
  assert.equal(usesOwnMap([{ venue: venue("a") }], { kind: "google" }), false);
  // One of our venues without a location can't go on our map either.
  assert.equal(usesOwnMap([{ venue: venue("a", null) }], null), false);
});

test("stop keys", () => {
  assert.equal(stopKey({ id: 1, venue: venue("the-plough-reading"), placeId: "ChIJabc" }), "v:the-plough-reading");
  assert.equal(stopKey({ id: 2, venue: null, placeId: "ChIJabc" }), "ChIJabc");
  assert.equal(stopKey({ id: 3, venue: null, placeId: null }), "stop:3");
});

test("polylines round-trip", () => {
  const points = [
    { lat: 51.45612, lng: -0.97103 },
    { lat: 51.45577, lng: -0.9698 },
    { lat: 51.4549, lng: -0.96811 },
  ];
  assert.deepEqual(decodePolyline(encodePolyline(points)), points);
  const metres = pathMeters(points);
  assert.ok(metres > 200 && metres < 260, `got ${metres}`);
});
