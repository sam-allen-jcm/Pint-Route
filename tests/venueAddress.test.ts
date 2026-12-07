import assert from "node:assert/strict";
import { test } from "node:test";
import { formatVenueAddress } from "../src/shared/venueAddress.ts";

test("street lines, then village, town and postcode, without repeats", () => {
  assert.equal(
    formatVenueAddress({
      name: "Ye Olde Red Lion",
      address: "Ye Olde Red Lion Green Lane, Chieveley, Newbury, West Berkshire",
      locality: "Chieveley",
      town: "Newbury",
      postcode: "RG20 8XB",
      localAuthority: "West Berkshire",
    }),
    "Green Lane, Chieveley, Newbury, RG20 8XB",
  );
  // Renamed: the old name at the start of the line goes too.
  assert.equal(
    formatVenueAddress({
      name: "The Red Lion Chieveley",
      previousNames: ["Ye Olde Red Lion"],
      address: "Ye Olde Red Lion Green Lane, Chieveley, Newbury",
      locality: "Chieveley",
      town: "Newbury",
      postcode: "RG20 8XB",
    }),
    "Green Lane, Chieveley, Newbury, RG20 8XB",
  );
  assert.equal(
    formatVenueAddress({
      name: "The Catherine Wheel",
      address: "The Catherine Wheel, 35 Cheap Street, Newbury",
      locality: null,
      town: "Newbury",
      postcode: "RG14 5DB",
    }),
    "35 Cheap Street, Newbury, RG14 5DB",
  );
  assert.equal(
    formatVenueAddress({
      address: "1 High St, RG1 1AA, Reading",
      locality: null,
      town: "Reading",
      postcode: "RG1 1AA",
    }),
    "1 High St, Reading, RG1 1AA",
  );
  assert.equal(
    formatVenueAddress({ address: "", locality: "Caversham", town: "Reading", postcode: null }),
    "Caversham, Reading",
  );
});
