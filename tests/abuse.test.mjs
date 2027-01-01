// Run: node --test tests/abuse.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { findReuse, hasContact, PHOTO_LIMIT, photoBits, textGrams, textOverlap } from "../web/abuse.js";
import { packListing } from "../web/pet-core.js";
import { alarmsOf, changesOf, detailsOf, fromPrint, groupOf, isNew, statusOf, toPrint } from "../web/review-core.js";

// The comparison with Python runs only after src/validate_abuse.py, because it uses past listings.
const file = new URL("../outputs/abuse_parity.json", import.meta.url);
const skip = !existsSync(file) && "outputs/abuse_parity.json isn't here";
const parity = skip ? null : JSON.parse(readFileSync(file));

test("photo fingerprints match Python", { skip }, () => {
  for (const { width, height, rgba, bits } of parity.photos) {
    assert.deepEqual(photoBits(Buffer.from(rgba, "base64"), width, height), bits);
  }
});

test("text overlap matches Python", { skip }, () => {
  for (const { a, b, overlap } of parity.texts) {
    assert.ok(Math.abs(textOverlap(textGrams(a), textGrams(b)) - overlap) < 1e-12, `${a} | ${b}`);
  }
});

test("plain and tiny pictures are not compared", () => {
  assert.equal(photoBits(new Uint8Array(40 * 40 * 4).fill(200), 40, 40), null);
  assert.equal(photoBits(new Uint8Array(8 * 8 * 4), 8, 8), null);
  const [blank, other] = [1, 2].map(() => ({ bits: [null], grams: new Set() }));
  assert.deepEqual(findReuse(blank, [blank, other]), []);
});

test("a photo that another pet has or had is found", () => {
  const bits = Array.from({ length: 256 }, (_, i) => (i * 7) % 3 === 0 ? 1 : 0);
  const close = bits.map((bit, i) => (i < PHOTO_LIMIT ? 1 - bit : bit));
  const pet = (...photos) => ({ bits: photos, grams: new Set() });
  const [first, copy, corrected, far] = [pet(bits), pet(close), pet(bits, bits.map((bit) => 1 - bit)), pet(close.map((bit, i) => (i > 200 ? 1 - bit : bit)))];
  const all = [first, copy, corrected, far, pet()];
  assert.deepEqual(findReuse(first, all).map(({ kind, other }) => [kind, all.indexOf(other)]), [["photo", 1], ["photo", 2]]);
  assert.deepEqual(findReuse(corrected, all), []); // its new photo is its own
  assert.deepEqual(fromPrint(toPrint(bits)), bits);
  assert.deepEqual([toPrint(null), fromPrint("")], ["", null]);
});

test("a copied story is found, and another one isn't", () => {
  const story = "Found beside the main road with a hurt leg. Gentle with children and slowly learning to walk on a lead.";
  const entries = [story, story.replace("main road", "market"),
    "Retired guard dog, calm and house trained. Likes naps in the sun, boiled chicken and short evening walks."]
    .map((text) => ({ bits: [], grams: textGrams(text) }));
  assert.deepEqual(entries.map((entry) => findReuse(entry, entries).map(({ kind, other }) => [kind, entries.indexOf(other)])),
    [[["text", 1]], [["text", 0]], []]);
});

test("a story with a way to pay or call someone is pointed out", () => {
  for (const text of ["Send it to 123 456 7890", "Call 012-345 6789", "Maybank 1234567890123", "me@example.com", "https://example.com",
    "wa.me/60123", "www.example.com", "\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18\uff19\uff10"]) assert.ok(hasContact(text), text);
  for (const text of ["Found on 12.05.2026, weighs 14.5 kg.", "2 years old, 3 kittens, RM150 a month", "Born 2024-05-12, vaccinated 2024-07-01"]) {
    assert.ok(!hasContact(text), text);
  }
  const python = readFileSync(new URL("../src/validate_abuse.py", import.meta.url), "utf8").match(/CONTACT = re\.compile\(r"(.+)", re/)[1];
  assert.ok(hasContact.toString().includes(`/${python}/i`)); // the notebook uses the same pattern
});

test("staff see what to do with each pet", () => {
  const day = 20000;
  const pet = { shown: false, home: false, check: true, seen: day, reported: 0 };
  const states = [pet, { ...pet, shown: true, fix: {} }, { ...pet, shown: true, check: false }, { ...pet, shown: true, check: false, reported: 2 },
    { ...pet, shown: true, check: false, seen: day - 61 }, { ...pet, check: false, why: "photo" }, { ...pet, check: false, home: true }];
  assert.deepEqual(states.map((each) => groupOf(each, day)), ["check", "check", "listed", "check", "rest", "rest", "rest"]);
  assert.deepEqual(states.map(isNew), [true, false, false, false, false, false, false]);
  assert.ok(states.every((each) => statusOf(each, day)));
  assert.match(statusOf(states[4], day), /since 4 August/);
});

test("staff read what a correction changes, and what looks odd", () => {
  const { features } = JSON.parse(readFileSync(new URL("../web/model.json", import.meta.url)));
  const animal = Object.fromEntries(features.map((feature) => [feature, 1]));
  const old = { listing: packListing(features, animal), name: "Kopi", story: "Calm.", since: 19990, sent: 20000, check: true };
  const fix = { ...old, name: "Teh", since: 19900, listing: packListing(features, { ...animal, Age: 5, HasName: 0 }) };
  assert.equal(changesOf({ ...old, fix }, features), "Changed: name, waiting since 26 June instead of 24 September, age.");
  assert.equal(changesOf({ ...old, fix: old }, features), "The details are the same. Look at the photo.");
  assert.equal(changesOf(old, features) + changesOf({ ...old, fix, check: false }, features), ""); // sent back already
  assert.deepEqual([detailsOf({ ...old, fix }).name, detailsOf({ ...old, fix, check: false }).name], ["Teh", "Kopi"]);
  assert.deepEqual(alarmsOf(old, { waited: 100 }, true, 20011), []); // 89 days before it was sent
  assert.match(alarmsOf(old, { waited: 100 }, true, 20010).join(), /already waited 90 days/);
  assert.equal(alarmsOf({ ...old, reported: 2, story: "Call 012-345 6789" }, null, false, 20000).length, 3);
  assert.equal(alarmsOf({ ...old, name: "wa.me/60123" }, null, true, 20000).length, 1);
  assert.match(alarmsOf({ ...old, why: "photo" }, null, true, 20000).join(), /sent back before/);
});
