// Run: node --test tests/pet.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { today } from "../web/food-core.js";
import {
  ageText, callName, decodeLink, encodeLink, factsText, packListing, readPet, shorten, waitWords,
} from "../web/pet-core.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../web/${name}`, import.meta.url)));
const { features } = read("model.json");
const site = read("site-data.json");

const dog = {
  ...Object.fromEntries(features.map((f) => [f, 1])),
  Type: 1, Breed1: 307, Breed2: 0, State: 41326, Age: 24, Quantity: 1, HasName: 1, DescriptionLength: 900,
};
const listing = packListing(features, dog);

test("a pet from the list is read back as it was sent", () => {
  const page = readPet({ listing, name: "Kopi & <b>Teh</b> 小狗", story: "Line one\n50% off? #yes", since: today() - 23, id: "abc" }, features, site);
  assert.deepEqual(page.animal, dog);
  assert.deepEqual([page.name, page.story, page.waited, page.id], ["Kopi & <b>Teh</b> 小狗", "Line one\n50% off? #yes", 23, "abc"]);
  assert.equal(factsText(page), "Mixed Breed, 2 years old, Selangor");
});

test("a pet with wrong details is refused", () => {
  const good = { listing, name: "Kopi", story: "" };
  assert.ok(readPet(good, features, site));
  for (const bad of [
    { listing: "" }, { listing: "1_2" }, { listing: listing.replace("307", "99999") }, { listing: listing.replace("307", "-1") },
    { listing: listing.replace("307", "266") }, { since: 0 }, { since: 1.5 },
  ]) assert.equal(readPet({ ...good, ...bad }, features, site), null, JSON.stringify(bad));
  assert.equal(readPet({ ...good, since: today() + 1 }, features, site).waited, 0); // a clock that is a little ahead
  assert.ok([...readPet({ ...good, name: "x".repeat(200), story: "x".repeat(900) }, features, site).story].length <= 400);
});

test("a link holds the same pet, with or without the list", () => {
  const page = decodeLink(encodeLink(features, dog, "Kopi", "Good with people.", today() - 61), features, site);
  assert.deepEqual([page.animal, page.name, page.story, page.waited], [dog, "Kopi", "Good with people.", 61]);
  assert.equal(decodeLink(encodeLink(features, dog, "Kopi", ""), features, site).waited, 0); // older links have no date
  for (const bad of ["", "#", "#a=1_2", `#a=${listing}&w=x`, "#pet=kopi"]) assert.equal(decodeLink(bad, features, site), null, bad);
});

test("text helpers", () => {
  assert.ok([...shorten("word ".repeat(500))].length <= 400);
  assert.equal(shorten("  short  "), "short");
  assert.deepEqual([0, 1, 18, 24, 35].map(ageText),
    ["under a month old", "1 month old", "18 months old", "2 years old", "2 years old"]);
  assert.deepEqual([callName({ name: "Kopi", animal: dog }), callName({ name: "", animal: dog }), callName({ name: "", animal: { ...dog, Type: 2, Quantity: 3 } })],
    ["Kopi", "this dog", "these 3 cats"]);
});

test("the wait in plain words", () => {
  assert.deepEqual(waitWords({ waited: 23 }, 0.76),
    { so: "Has waited 23 days for a home", next: "Will probably wait over 3 months in all", chance: "76% chance" });
  assert.deepEqual(waitWords({ waited: 0 }, 0.24),
    { so: "Just started waiting for a home", next: "Will probably find one within 3 months", chance: "76% chance" });
  assert.deepEqual(waitWords({ waited: 132 }, 1), { so: "Has waited 132 days for a home", next: "", chance: "" });
  assert.deepEqual([0.4, 0.41, 0.59, 0.6].map((risk) => waitWords({ waited: 1 }, risk).next.split(" ")[0]),
    ["Will", "Could", "Could", "Will"]);
  assert.equal(waitWords({ waited: 1 }, 0.5).so, "Has waited 1 day for a home");
});
