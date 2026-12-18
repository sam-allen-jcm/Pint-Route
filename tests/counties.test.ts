import assert from "node:assert/strict";
import { test } from "node:test";
import { COUNTIES, countyBySlug, countyOf } from "../src/shared/counties.ts";

test("council areas map to the county people know", () => {
  assert.equal(countyOf("Reading")?.name, "Berkshire");
  assert.equal(countyOf("west berkshire")?.slug, "berkshire");
  assert.equal(countyOf("Leeds")?.name, "West Yorkshire");
  assert.equal(countyOf("Westminster")?.name, "Greater London");
  assert.equal(countyOf("Edinburgh (City of)")?.name, "City of Edinburgh");
  assert.equal(countyOf("Cardiff")?.country, "Wales");
  assert.equal(countyOf("Newry, Mourne and Down")?.name, "County Down");
  assert.equal(countyOf("Nowhere"), null);
  assert.equal(countyOf(null), null);
  assert.equal(countyBySlug("greater-london")?.name, "Greater London");
});

test("every council is in exactly one county, and slugs are unique", () => {
  const councils = COUNTIES.flatMap((c) => c.councils.map((n) => n.toLowerCase()));
  assert.equal(new Set(councils).size, councils.length);
  assert.equal(new Set(COUNTIES.map((c) => c.slug)).size, COUNTIES.length);
  assert.ok(councils.length >= 360);
});
