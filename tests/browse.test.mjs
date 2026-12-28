// Run: node --test tests/browse.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { afterWaiting, filterAnimals, pickOne, rankAnimals } from "../web/browse-core.js";
import { today } from "../web/food-core.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../web/${name}`, import.meta.url)));
const model = read("model.json");
const site = read("site-data.json");
const animals = read("animals.json").animals.map((pet) => ({ ...pet, madeUp: true }));
const ranked = rankAnimals(animals, model, site);
const names = (list) => list.map(({ page }) => page.name);

test("every made-up pet is valid and the longest expected wait comes first", () => {
  assert.equal(ranked.length, animals.length);
  assert.equal(new Set(ranked.map(({ page }) => page.id)).size, animals.length);
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].risk >= ranked[i].risk);
  assert.equal(ranked[0].page.name, "Mocha"); // 132 days, longer than anyone else
});

test("pets with food go behind the ones without", () => {
  const food = { mocha: { day: today(), meals: 2, gifts: 1 }, jaguh: { day: today() - 1, meals: 50, gifts: 1 } };
  const again = rankAnimals(animals, model, site, food);
  assert.equal(names(again).at(-1), "Mocha");
  assert.equal(again.at(-1).left, 2);
  assert.equal(again.find(({ page }) => page.name === "Jaguh").left, 0); // made-up pets start without food every day
  const real = rankAnimals([{ ...animals[0], madeUp: false }], model, site, { kopi: { day: today() - 1, meals: 50, gifts: 1 } });
  assert.equal(real[0].left, 49);
});

test("a better listing doesn't cost a pet its place, and waiting moves it forward", () => {
  const [kopi] = animals;
  const risk = (change) => rankAnimals([{ ...kopi, ...change }], model, site)[0].risk;
  assert.equal(risk({ PhotoAmt: 9, VideoAmt: 2, Fee: 50, story: "A long and lovely story. ".repeat(15) }), risk({}));
  const waits = [0, 10, 40, 80, 120].map((waited) => risk({ waited }));
  assert.deepEqual(waits, [...waits].sort((a, b) => a - b));
  assert.equal(waits.at(-1), 1);
  assert.equal(afterWaiting(0.3, 0, site.order.left), 0.3);
});

test("broken entries are left out", (t) => {
  t.mock.method(console, "warn", () => {});
  const [good] = animals;
  const { Age, ...noAge } = good;
  assert.equal(rankAnimals([good, noAge, { ...good, Breed1: 99999 }, {}, null], model, site).length, 1);
});

test("filters", () => {
  const cats = filterAnimals(ranked, { type: 2 });
  assert.ok(cats.length && cats.every(({ page }) => page.animal.Type === 2));
  assert.ok(filterAnimals(ranked, { state: "Selangor" }).every(({ page }) => page.state === "Selangor"));
  assert.equal(filterAnimals(ranked).length, ranked.length);
  assert.deepEqual(filterAnimals(ranked, { state: "Nowhere" }), []);
});

test("the random choice skips pets with food and follows the risk", () => {
  const list = [{ risk: 0.6, left: 0 }, { risk: 0.9, left: 3 }, { risk: 0.3, left: 0 }, { risk: 0.1, left: 0 }];
  const seen = [0, 0, 0, 0];
  for (let i = 0; i < 1000; i++) seen[list.indexOf(pickOne(list, () => (i + 0.5) / 1000))]++;
  assert.deepEqual(seen, [600, 0, 300, 100]);
  assert.equal(pickOne([]), null);
  assert.equal(pickOne([list[1]]), list[1]); // everyone has food
  assert.equal(pickOne(list, () => 1), list[3]);
});
