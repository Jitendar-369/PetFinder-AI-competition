// Run: node --test tests/abuse.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { findReuse, hasContact, photoBits, textGrams, textOverlap } from "../web/abuse.js";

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
  const blank = { bits: null, grams: new Set(), hasPhoto: true };
  assert.deepEqual(findReuse([blank, blank]), [[{ kind: "plain-photo" }], [{ kind: "plain-photo" }]]);
});

test("a copied story is found, and another one isn't", () => {
  const story = "Found beside the main road with a hurt leg. Gentle with children and slowly learning to walk on a lead.";
  const entry = (text) => ({ bits: null, grams: textGrams(text), hasPhoto: false });
  const [first, copy, other] = findReuse([entry(story), entry(story.replace("main road", "market")),
    entry("Retired guard dog, calm and house trained. Likes naps in the sun, boiled chicken and short evening walks.")]);
  assert.deepEqual([first, copy].map((notes) => notes.find(({ kind }) => kind === "text")?.other), [1, 0]);
  assert.deepEqual(other, [{ kind: "no-photo" }]);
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
