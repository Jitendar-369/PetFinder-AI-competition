// Run: node --test tests/monthly.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { rankAnimals } from "../web/browse-core.js";
import { myGifts } from "../web/device.js";
import { amountFor, dateText, fedBy, MONTH, nextGift } from "../web/food-core.js";
import { giftFor, moveGift, pageOf, startGift, stopGift } from "../web/monthly.js";

const box = new Map();
globalThis.localStorage = { getItem: (key) => box.get(key) ?? null, setItem: (key, value) => box.set(key, value) };
const read = (name) => JSON.parse(readFileSync(new URL(`../web/${name}`, import.meta.url)));
const [model, site, prices] = ["model.json", "site-data.json", "prices.json"].map(read);
const everyone = rankAnimals(read("animals.json").animals.map((pet) => ({ ...pet, madeUp: true })), model, site);
const day = (text) => Date.parse(text) / 86400000;

test("the next payment is on the same day of the month, or on the last day of a shorter one", () => {
  const next = (start, after) => dateText(nextGift(day(start), day(after)));
  assert.equal(next("2026-12-30", "2026-12-30"), "30 January");
  assert.equal(next("2026-12-30", "2027-01-29"), "30 January");
  assert.equal(next("2026-12-30", "2027-01-30"), "28 February");
  assert.equal(next("2026-12-30", "2027-02-28"), "30 March");
  assert.equal(next("2027-12-31", "2028-01-31"), "29 February"); // a leap year
});

test("a monthly gift can feed a pet for a whole month, after its own fee", () => {
  assert.deepEqual([fedBy(20, prices, "monthly").fee, fedBy(20, prices, "monthly").meals], [1.71, 12]);
  const amount = amountFor(MONTH, prices, ["monthly"]);
  assert.equal(amount, 47);
  assert.ok(fedBy(amount, prices, "monthly").meals >= MONTH && fedBy(amount - 1, prices, "monthly").meals < MONTH);
});

test("when a pet finds a home, its gift moves to the next pet that this donor doesn't feed yet", () => {
  const [first, second, third] = everyone.map(({ page }) => page);
  startGift(first.id, first.name, 20, 100);
  startGift(second.id, second.name, 10, 105);
  const moved = moveGift(first.id, everyone);
  assert.deepEqual(moved, { who: third.id, feeds: third.name, rm: 20, start: 100, from: first.name });
  assert.equal(giftFor(first.id), undefined);
  assert.deepEqual(myGifts().map(({ who, rm }) => [who, rm]), [[second.id, 10], [third.id, 20]]);
  assert.equal(pageOf(moved), `feed.html#pet=${third.id}`);
  stopGift(second.id);
  stopGift(third.id);
  assert.deepEqual(myGifts(), []);
});

test("without another pet to feed, the gift goes to all of them", () => {
  startGift("kopi", "Kopi", 20, 100);
  const moved = moveGift("kopi", everyone.filter(({ page }) => page.id === "kopi"));
  assert.deepEqual([moved.who, moved.feeds, pageOf(moved)], ["all", "all of them", "feed.html"]);
});
