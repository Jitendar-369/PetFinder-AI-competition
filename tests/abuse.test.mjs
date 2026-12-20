// Run after src/validate_abuse.py: node --test tests/abuse.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { findReuse, photoBits, textGrams, textOverlap } from "../web/abuse.js";

const parity = JSON.parse(readFileSync(new URL("../outputs/abuse_parity.json", import.meta.url)));

test("photo fingerprints match Python", () => {
  for (const { width, height, rgba, bits } of parity.photos) {
    assert.deepEqual(photoBits(Buffer.from(rgba, "base64"), width, height), bits);
  }
});

test("text overlap matches Python", () => {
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
