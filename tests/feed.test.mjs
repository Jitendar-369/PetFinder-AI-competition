// Run: node --test tests/feed.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeFed, encodeFed, feed, fedBy, makeShelter } from "../web/feed-core.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../web/${name}`, import.meta.url)));
const prices = read("prices.json");
const shelter = makeShelter(read("model.json"), read("site-data.json"));
const nobody = shelter.map(() => 0);
const type = (i) => shelter[i].page.animal.Type;
const sum = (list) => list.reduce((total, n) => total + n, 0);

test("what each amount feeds, after the fee", () => {
  assert.deepEqual([10, 20, 50, 100].map((amount) => fedBy(amount, prices).count), [6, 13, 34, 69]);
  assert.equal(fedBy(20, prices).net, 18.75);
  assert.deepEqual([10, 20, 50, 100].map((amount) => fedBy(amount, prices, "card").count), [6, 13, 34, 68]); // 1.8% of RM100 is more than RM1.25
  assert.deepEqual([fedBy(20, prices, "card").fee, fedBy(20, prices, "card").net], [0.36, 19.64]);
});

test("the shelter has 50 dogs and 50 cats, and the longest waits come first in each", () => {
  assert.equal(shelter.length, 100);
  assert.equal(new Set(shelter.map(({ page }) => page.name)).size, 100);
  for (const kind of [1, 2]) {
    const risks = shelter.filter(({ page }) => page.animal.Type === kind).map(({ risk }) => risk);
    assert.equal(risks.length, 50);
    assert.deepEqual(risks, [...risks].sort((a, b) => b - a));
  }
  const again = makeShelter(read("model.json"), read("site-data.json"));
  assert.deepEqual(again.map(({ hash }) => hash), shelter.map(({ hash }) => hash));
});

test("a gift for cats and dogs feeds both, from the front of the line", () => {
  const { days, meals } = feed(nobody, shelter, 13);
  assert.deepEqual(meals.map(({ i }) => i), [...Array(13).keys()]);
  assert.equal(sum(days), 13);
  const cats = meals.filter(({ i }) => type(i) === 2).length;
  assert.ok(cats === 6 || cats === 7);
});

test("a gift for one kind feeds only that kind", () => {
  for (const kind of [1, 2]) {
    const { meals } = feed(nobody, shelter, 34, kind);
    assert.equal(meals.length, 34);
    assert.ok(meals.every(({ i }) => type(i) === kind));
  }
});

test("nobody gets a second day of food while another pet has none", () => {
  let days = nobody;
  for (let gifts = 0; gifts < 8; gifts++) days = feed(days, shelter, 13).days;
  assert.equal(days.filter((n) => n === 1).length, 96);
  assert.equal(days.filter((n) => n === 2).length, 4); // 8 gifts of RM20 feed 104

  const { days: cats, meals } = feed(nobody, shelter, 69, 2); // more than the 50 cats, so 19 eat tomorrow too
  assert.deepEqual([0, 1].map((day) => meals.filter((meal) => meal.day === day).length), [50, 19]);
  const { meals: rest } = feed(cats, shelter, 50);
  assert.ok(rest.every(({ i }) => type(i) === 1));
});

test("a link brings back exactly who has food", () => {
  let days = nobody;
  for (const [count, kind] of [[13, 0], [34, 2], [6, 1], [69, 2], [69, 0], [69, 0], [13, 1], [34, 0]]) {
    days = feed(days, shelter, count, kind).days;
    assert.deepEqual(decodeFed(encodeFed(days, shelter), shelter), days);
  }
});

test("bad links are refused", () => {
  for (const bad of ["", "#", "#dogs=1", "#dogs=-1&cats=2", "#dogs=1.5&cats=2", "#dogs=99999&cats=0", "#dogs=<b>&cats=1", "#a=1_2"]) {
    assert.equal(decodeFed(bad, shelter), null, bad);
  }
  assert.deepEqual(decodeFed("#dogs=0&cats=0", shelter), nobody);
});
