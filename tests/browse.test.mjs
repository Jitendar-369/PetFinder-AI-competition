// Run: node --test tests/browse.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { filterAnimals, pickOne, rankAnimals } from "../web/browse-core.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../web/${name}`, import.meta.url)));
const model = read("model.json");
const site = read("site-data.json");
const { animals } = read("animals.json");
const ranked = rankAnimals(animals, model, site);

test("every demo animal is valid and the longest wait comes first", () => {
  assert.equal(ranked.length, animals.length);
  assert.equal(new Set(ranked.map((r) => r.hash)).size, animals.length);
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].risk >= ranked[i].risk);
  assert.equal(Math.round(ranked.find((r) => r.page.name === "Kopi").risk * 100), 64); // the same as index.html shows
});

test("broken entries are left out", (t) => {
  t.mock.method(console, "warn", () => {});
  const [good] = animals;
  const { Age, ...noAge } = good;
  assert.equal(rankAnimals([good, noAge, { ...good, Breed1: 99999 }, {}, null], model, site).length, 1);
});

test("filters", () => {
  const cats = filterAnimals(ranked, { type: 2 });
  assert.ok(cats.length && cats.every((r) => r.page.animal.Type === 2));
  assert.ok(filterAnimals(ranked, { state: "Selangor" }).every((r) => r.page.state === "Selangor"));
  assert.equal(filterAnimals(ranked).length, ranked.length);
  assert.deepEqual(filterAnimals(ranked, { state: "Nowhere" }), []);
});

test("the random choice follows the risk", () => {
  const list = [{ risk: 0.6 }, { risk: 0.3 }, { risk: 0.1 }];
  const seen = [0, 0, 0];
  for (let i = 0; i < 1000; i++) seen[list.indexOf(pickOne(list, () => (i + 0.5) / 1000))]++;
  assert.deepEqual(seen, [600, 300, 100]);
  assert.equal(pickOne([]), null);
  assert.equal(pickOne(list, () => 1), list[2]);
});
