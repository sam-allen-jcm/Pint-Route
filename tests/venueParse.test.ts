// Run with: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { googleKind, guessKind, nameOverlap, parseVenue, pubNameInAddress, tidyName } from "../src/worker/venueParse.ts";

const councils = new Set(["west berkshire", "reading", "wokingham", "basingstoke and deane", "vale of white horse"]);
const parse = (businessName: string, lines: string[], authority = "West Berkshire") =>
  parseVenue({ businessName, lines, authority, authorities: councils });

test("postal town, not the council (real West Berkshire records)", () => {
  assert.deepEqual(
    (({ town, locality }) => ({ town, locality }))(
      parse("Ye Olde Red Lion", ["Ye Olde Red Lion Green Lane", "Chieveley", "Newbury", "West Berkshire"]),
    ),
    { town: "Newbury", locality: "Chieveley" },
  );
  assert.equal(parse("The Catherine Wheel", ["35 Cheap Street", "Newbury", "West Berkshire"]).town, "Newbury");
  assert.equal(parse("Old Chequers", ["36 The Broadway", "Thatcham", "West Berkshire"]).town, "Thatcham");
  const purley = parse("Purley Park Social Club", [
    "82 - 84 Wintringham Way",
    "Purley On Thames",
    "Reading",
    "West Berkshire",
  ]);
  assert.equal(purley.town, "Reading");
  assert.equal(purley.locality, "Purley On Thames");
  const tally = parse("The Tally Ho", ["Tally Ho", "Newtown", "Hungerford", "West Berkshire"]);
  assert.equal(tally.town, "Hungerford");
  assert.equal(tally.locality, "Newtown");
  assert.equal(parse("Tadley Calleva FC", ["Barlows Park Silchester Road", "Tadley", "Hampshire"]).town, "Tadley");
});

test("a council that is also the town keeps it", () => {
  assert.equal(parse("The Nags Head", ["5 Russell Street", "Reading", "Berkshire"], "Reading").town, "Reading");
  assert.equal(parse("Purple Turtle", ["9 Gun Street", "Reading"], "Reading").town, "Reading");
});

test("districts of a town are localities, not towns", () => {
  const cav = parse("Caversham Working Mens Club", ["36 Church Street", "Caversham", "Reading"], "Reading");
  assert.equal(cav.town, "Reading");
  assert.equal(cav.locality, "Caversham");
  assert.equal(parse("The Prince", ["111 School Road", "Tilehurst", "Reading"], "Reading").town, "Reading");
});

test("street names don't make a pub something else", () => {
  assert.equal(parse("The Prince", ["111 School Road", "Tilehurst", "Reading"], "Reading").kind, "pub");
  assert.equal(
    parse("Valentines Tavern", ["Old School Yard High Street", "Lambourn", "Hungerford", "West Berkshire"]).kind,
    "pub",
  );
  assert.equal(
    parse("The Butt Inn Limited", ["Butt Inn Station Road", "Aldermaston", "Reading", "West Berkshire"]).name,
    "The Butt Inn",
  );
  assert.equal(
    parse("The Butt Inn Limited", ["Butt Inn Station Road", "Aldermaston", "Reading", "West Berkshire"]).kind,
    "pub",
  );
  assert.equal(guessKind("The Cocktail Club"), "bar");
  assert.equal(guessKind("The Hungerford Club"), "club");
  assert.equal(guessKind("BJ's Luxury Bingo Club"), "other");
});

test("no town in the address", () => {
  assert.equal(parse("The King's Arms", ["2 Bridge Street"], "Reading").town, null);
  assert.equal(parse("The Woodpecker", ["The Woodpecker"], "Reading").town, null);
});

test("company names become the venue's name", () => {
  assert.equal(
    parse("Newbury Catering Ltd at The Newbury", ["137 Bartholomew Street", "Newbury", "West Berkshire"]).name,
    "The Newbury",
  );
  const rfc = parse("Red & Blue Trading Ltd @ Thatcham RFC", [
    "Henwick Worthy Sports Ground Henwick Lane",
    "Thatcham",
    "West Berkshire",
  ]);
  assert.equal(rfc.name, "Thatcham RFC");
  assert.equal(rfc.kind, "club");
  const golf = parse("Deanwood Park Limited", ["Deanwood Golf Club", "Stockcross", "Newbury", "West Berkshire"]);
  assert.equal(golf.name, "Deanwood Park");
  assert.equal(golf.kind, "club");
  assert.equal(
    parse("Purple Catering Ltd", ["Lock Stock And Barrel 104 Northbrook Street", "Newbury"]).name,
    "Lock Stock And Barrel",
  );
});

test("not pubs", () => {
  assert.equal(
    parse("David Lloyd Leisure", ["Newbury Rugby Football Club Monks Lane", "Newbury", "West Berkshire"]).kind,
    "other",
  );
  assert.equal(
    parse("West Berkshire West Socialeyes", ["Coronation Hall Inkpen Road", "Kintbury", "Hungerford", "West Berkshire"])
      .kind,
    "other",
  );
  assert.equal(
    parse("The Bowler's Arms", ["Falkland Cricket Club Enborne Street", "Newbury", "West Berkshire"]).kind,
    "club",
  );
  assert.equal(
    parse("Goring & Streatley Golf Club", ["Rectory Road", "Streatley", "Reading", "West Berkshire"]).kind,
    "club",
  );
  assert.equal(parse("Some Catering Ltd", ["123 High Street", "Newbury"]).kind, "other");
});

test("real pubs stay pubs", () => {
  for (const [name, address] of [
    ["The Cricketers", "1 Cricket Green"],
    ["The Sportsman", "High Street"],
    ["The Crab at Chieveley", "Chieveley"],
    ["Bacon Arms", "Bacon Arms Hotel 10 Oxford Street"],
    ["The Toad Hall", "1 Market Place"],
  ]) {
    assert.equal(guessKind(name, address), "pub", name);
  }
  assert.equal(guessKind("Paggies Bar"), "bar");
  assert.equal(guessKind("Siren Craft Brewery Tap Room"), "taproom");
  assert.equal(guessKind("Mojos Nightclub"), "nightclub");
});

test("tidy names", () => {
  assert.equal(tidyName("THE KING'S ARMS"), "The King's Arms");
  assert.equal(tidyName("Crown (The)"), "The Crown");
});

test("Google types decide what's a pub", () => {
  assert.equal(googleKind("pub", ["pub", "bar", "restaurant"]), "pub");
  assert.equal(googleKind("restaurant", ["restaurant", "gastropub"]), "pub");
  assert.equal(googleKind("brewery", ["brewery"]), "taproom");
  assert.equal(googleKind("cocktail_bar", ["cocktail_bar", "bar"]), "bar");
  assert.equal(googleKind("night_club", ["night_club"]), "nightclub");
  assert.equal(googleKind("golf_course", ["golf_course", "bar"]), null);
  assert.equal(googleKind("hotel", ["hotel", "lodging", "bar"]), null);
  assert.equal(googleKind("restaurant", ["restaurant"]), null);
});

test("googleExtraKinds: a plain 'bar' tag doesn't make every pub a bar", async () => {
  const { googleExtraKinds, kindsColumn } = await import("../src/worker/venueParse.ts");
  assert.deepEqual(googleExtraKinds("pub", ["pub", "bar", "restaurant"]), []);
  assert.deepEqual(googleExtraKinds("pub", ["pub", "bar", "sports_bar"]), ["bar"]);
  assert.deepEqual(googleExtraKinds("bar", ["bar", "irish_pub"]), ["pub"]);
  assert.deepEqual(googleExtraKinds("bar", ["bar", "beer_garden"]), []);
  assert.deepEqual(googleExtraKinds("nightclub", ["night_club", "bar"]), ["bar"]);
  assert.deepEqual(googleExtraKinds("taproom", ["brewery", "pub", "bar"]), ["pub"]);
  assert.equal(kindsColumn(["bar", "nightclub"]), ",bar,nightclub,");
  assert.equal(kindsColumn([]), null);
});

test("nameOverlap needs most of the longer name", () => {
  assert.equal(nameOverlap("The Eldon Arms", "Eldon Arms"), 1);
  assert.ok(nameOverlap("Market Convenience Store", "Market House") < 0.6);
});

test("pubNameInAddress reads the pub's name before PH", () => {
  assert.equal(pubNameInAddress("Eldon Arms Ph 19 Eldon Terrace"), "Eldon Arms");
  assert.equal(pubNameInAddress("THE SPORTSMAN PH 201 SHINFIELD ROAD"), "SPORTSMAN");
  assert.equal(pubNameInAddress("19 Eldon Terrace"), null);
});
