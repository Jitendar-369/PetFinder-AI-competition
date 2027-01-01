// Run: node --test tests/pet.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { today } from "../web/food-core.js";
import {
  ageText, callName, decodeLink, encodeLink, factsText, isFresh, packListing, readPet, shorten, waitWords,
} from "../web/pet-core.js";
import { foodNews, isOpen, newsOf, REASONS } from "../web/mine-core.js";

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
    { listing: listing.replace("307", "266") }, { since: 1.5 },
  ]) assert.equal(readPet({ ...good, ...bad }, features, site), null, JSON.stringify(bad));
  assert.equal(readPet({ ...good, since: today() + 1 }, features, site).waited, 0); // a clock that is a little ahead
  assert.ok([...readPet({ ...good, name: "x".repeat(200), story: "x".repeat(900) }, features, site).story].length <= 400);
});

test("no pet has waited longer than it has lived", () => {
  const puppy = packListing(features, { ...dog, Age: 2 });
  const waited = (since, sent) => readPet({ listing: puppy, since, sent }, features, site).waited;
  assert.deepEqual([waited(0), waited(today() - 40), waited(0, today() - 30)], [93, 40, 123]); // 3 months, and the days on the list
});

test("a rescuer reads where a pet stands", () => {
  const day = 20000;
  const pet = { home: false, shown: true, check: false, seen: day };
  const state = (more) => newsOf({ ...pet, ...more }, day).state;
  assert.deepEqual(
    [{}, { shown: false, check: true }, { check: true }, { shown: false, why: "photo" }, { shown: false }, { seen: day - 61 },
      { home: true, shown: false }, { removed: true }].map(state),
    ["listed", "new", "changed", "returned", "off", "old", "home", "removed"]);
  assert.deepEqual([{}, { seen: day - 29 }, { seen: day - 30 }, { seen: day - 61 }, { shown: false, seen: day - 61 }].map((more) => newsOf({ ...pet, ...more }, day).ask),
    [false, false, true, true, false]);
  assert.deepEqual([isFresh({ seen: day - 60 }, day), isFresh({ seen: day - 61 }, day), isFresh({}, day)], [true, false, true]);
  assert.ok(newsOf({ ...pet, seen: day - 30 }, day).text.endsWith("after 3 November."));
  for (const shown of [true, false]) assert.ok(newsOf({ ...pet, shown, why: "photo" }, day).text.includes(REASONS.photo));
  assert.ok(!newsOf({ ...pet, shown: false, check: true, why: "photo" }, day).text.includes(REASONS.photo)); // corrected since
});

test("others see a pet only after a check, also when it has found a home", () => {
  const pet = { home: false, shown: false, check: true };
  const home = { home: true, check: false };
  assert.deepEqual(
    [{}, home, { print: "00" }, { ...home, print: "00", why: "contact" }].map((more) => isOpen({ ...pet, ...more })), [false, false, false, false]);
  assert.deepEqual( // a pet without a photo has an empty print
    [{ shown: true }, { shown: true, why: "photo" }, { ...home, print: "00" }, { ...home, print: "" }].map((more) => isOpen({ ...pet, ...more })),
    [true, true, true, true]);
});

test("a rescuer reads about new gifts", () => {
  const food = { day: 20000, meals: 4, gifts: 3 };
  assert.equal(foodNews(food, 1, 20001), "2 new gifts since your last visit. Has food until 7 October.");
  assert.equal(foodNews(food, 3, 20000), "Has food until 7 October.");
  assert.equal(foodNews(food, 0, 20009), "3 gifts so far. No food paid for yet.");
  assert.equal(foodNews(undefined), "No food paid for yet.");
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
