// Run: node --test tests/feed.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { rankAnimals } from "../web/browse-core.js";
import { countPets, feed, giftParts, makeShelter, startDays } from "../web/feed-core.js";
import { amountFor, daysLeft, fedBy, today, untilText } from "../web/food-core.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../web/${name}`, import.meta.url)));
const [model, site, prices] = ["model.json", "site-data.json", "prices.json"].map(read);
const listed = rankAnimals(read("animals.json").animals.map((pet) => ({ ...pet, madeUp: true })), model, site);
const shelter = makeShelter(model, site, listed);
const nobody = shelter.map(() => 0);
const kind = (i) => shelter[i].page.animal.Type;
const fed = (days, options) => countPets(shelter, { days, ...options });

test("what each amount feeds, after the fee", () => {
  const meals = (method) => [5, 10, 20, 50, 100, 146, 900].map((amount) => fedBy(amount, prices, method).meals);
  assert.deepEqual(meals("fpx"), [2, 6, 13, 34, 69, 100, 100]);
  assert.deepEqual(meals("card"), [3, 6, 13, 34, 68, 100, 100]); // 1.8% of RM100 is more than RM1.25
  assert.deepEqual([fedBy(20, prices).net, fedBy(20, prices, "card").fee], [18.75, 0.36]);
  for (const wanted of [1, 13, 50, 100]) {
    const amount = amountFor(wanted, prices);
    for (const method of ["fpx", "card"]) assert.ok(fedBy(amount, prices, method).meals >= wanted);
  }
  assert.deepEqual([amountFor(1, prices), amountFor(100, prices)], [5, 146]);
});

test("food runs out one day at a time, and made-up pets start again every day", () => {
  const food = { day: 100, meals: 13, gifts: 1 };
  assert.deepEqual([100, 101, 112, 113, 200].map((day) => daysLeft(food, false, day)), [13, 12, 1, 0, 0]);
  assert.deepEqual([100, 101].map((day) => daysLeft(food, true, day)), [13, 0]);
  assert.equal(daysLeft(undefined, false, 100), 0);
  const newYear = Date.UTC(2026, 11, 31, 17) / 86400000; // already 1 January in Malaysia
  assert.equal(untilText(1, today(newYear * 86400000)), "1 January");
});

test("the shelter has 50 dogs and 50 cats with the listed ones, longest expected wait first in each", () => {
  assert.equal(countPets(shelter), 100);
  for (const type of [1, 2]) {
    assert.equal(countPets(shelter, { type }), 50);
    const risks = shelter.filter((_, i) => kind(i) === type).map(({ risk }) => risk);
    assert.deepEqual(risks, [...risks].sort((a, b) => b - a));
  }
  assert.ok(listed.every(({ page }) => shelter.some((entry) => entry.page === page)));
  const names = shelter.map(({ page }) => page.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(makeShelter(model, site, listed).map(({ page }) => page.name), names);
});

test("a long list can't make a gift bigger than 100 meals", () => {
  const many = Array.from({ length: 70 }, (_, i) => ({ ...listed[0], page: { ...listed[0].page, id: `dog${i}`, name: `Dog ${i}` } }));
  const busy = makeShelter(model, site, many);
  assert.equal(countPets(busy), 120); // 70 dogs, and 50 cats
  assert.equal(amountFor(countPets(busy), prices), 146);
  assert.equal(feed(busy.map(() => 0), busy, 100).meals.length, 100);
});

test("a gift feeds both kinds from the front of the line, or only the chosen kind", () => {
  const { days, meals } = feed(nobody, shelter, 13);
  assert.deepEqual(meals.map(({ i }) => i), [...Array(meals.length).keys()]);
  assert.equal(fed(days), 13);
  for (const type of [1, 2]) assert.ok(feed(nobody, shelter, 34, type).meals.every(({ i }) => kind(i) === type));
});

test("nobody gets a second day of food while another pet has none, and groups eat together", () => {
  let days = nobody;
  for (let gifts = 0; gifts < 9; gifts++) days = feed(days, shelter, 13).days;
  assert.equal(fed(days), 100);
  assert.equal(fed(days, { ahead: 1 }), 17); // 9 gifts of RM20 feed 117
  const group = shelter.findIndex(({ page }) => page.animal.Quantity === 3);
  const alone = shelter.map((_, i) => (i === group ? 0 : 1));
  assert.ok(feed(alone, shelter, 2).meals.every(({ i }) => i !== group)); // two meals aren't enough for three kittens
  assert.deepEqual(feed(alone, shelter, 3).meals, [{ i: group, day: 0, pets: 3 }]);
});

test("a saved gift brings back the same pets", () => {
  let days = nobody;
  const food = {};
  for (const [count, type] of [[13, 0], [34, 2], [6, 1], [40, 0], [69, 0], [13, 1]]) {
    const { days: next, meals } = feed(days, shelter, count, type);
    for (const { who, meals: more, madeUp } of giftParts(meals, shelter)) {
      food[who] = { day: 500, meals: daysLeft(food[who], madeUp, 500) + more, gifts: 1 };
    }
    days = next;
    assert.deepEqual(startDays(shelter, food, 500), days);
  }
  assert.deepEqual(startDays(shelter, food, 501), nobody); // all of them are made up, so tomorrow starts at zero
});
