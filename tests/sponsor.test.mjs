// Run: node --test tests/sponsor.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ageText, breakdown, daysText, decodeLink, encodeLink, shorten, waitWords } from "../web/sponsor-core.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../web/${name}`, import.meta.url)));
const { features } = read("model.json");
const site = read("site-data.json");
const prices = read("prices.json");

const dog = {
  ...Object.fromEntries(features.map((f) => [f, 1])),
  Type: 1, Breed1: 307, Breed2: 0, State: 41326, Age: 24, Quantity: 1, HasName: 1, DescriptionLength: 900,
};

test("fees and care days", () => {
  const fpx = breakdown(20, "fpx", dog, prices);
  assert.equal(fpx.fee, 1.25);
  assert.equal(fpx.net, 18.75);
  assert.equal(daysText(fpx.days), "about 5 days");
  assert.equal(breakdown(20, "card", dog, prices).fee, 0.36);
  assert.equal(daysText(breakdown(20, "fpx", { ...dog, Type: 2 }, prices).days), "about 7 days");
  assert.equal(daysText(breakdown(10, "fpx", { ...dog, Quantity: 8 }, prices).days), "less than a day");
});

test("a link survives a round trip", () => {
  const name = "Kopi & <b>Teh</b> 小狗";
  const page = decodeLink(encodeLink(features, dog, name, "Line one\n50% off? #yes"), features, site);
  assert.deepEqual(page.animal, dog);
  assert.equal(page.name, name);
  assert.equal(page.story, "Line one\n50% off? #yes");
  assert.equal(page.breed, "Mixed Breed");
});

test("bad links are refused", () => {
  const good = encodeLink(features, dog, "Kopi", "");
  for (const bad of ["", "#", "#a=1_2", good.replace("307", "99999"), good.replace("307", "-1"), good.replace("307", "266")]) {
    assert.equal(decodeLink(bad, features, site), null, bad);
  }
});

test("text helpers", () => {
  assert.ok([...shorten("word ".repeat(500))].length <= 400);
  assert.equal(shorten("  short  "), "short");
  assert.deepEqual([0, 1, 18, 24, 35].map(ageText),
    ["under a month old", "1 month old", "18 months old", "2 years old", "2 years old"]);
});

test("the wait in plain words", () => {
  const page = (name, Quantity = 1) => ({ name, animal: { Type: 1, Quantity } });
  assert.deepEqual(waitWords(page("Kopi"), 0.64), {
    title: "Will probably wait over 3 months for a home",
    detail: "Kopi needs food and care every day until then.",
    sentence: "Kopi will probably wait over 3 months for a home (64% chance) and needs food and care every day until then.",
  });
  assert.equal(waitWords(page("Biskut"), 0.24).sentence,
    "Biskut will probably find a home within 3 months (76% chance), but still needs food and care every day until then.");
  assert.equal(waitWords(page("Awan", 3), 0.5).sentence,
    "These 3 dogs could wait over 3 months for a home (50% chance) and need food and care every day until then.");
  assert.equal(waitWords(page(""), 0.1).detail, "This dog still needs food and care every day until then.");
  assert.deepEqual([0.4, 0.41, 0.59, 0.6].map((risk) => waitWords(page("Kopi"), risk).title.split(" ")[0]),
    ["Will", "Could", "Could", "Will"]);
});

test("a photo score travels in the link", () => {
  const link = encodeLink(features, dog, "Kopi", "", 0.312);
  assert.equal(decodeLink(link, features, site).photoScore, 0.312);
  assert.equal(decodeLink(encodeLink(features, dog, "Kopi", ""), features, site).photoScore, null);
  for (const bad of ["1001", "-1", "", "x"]) assert.equal(decodeLink(link.replace("p=312", `p=${bad}`), features, site), null, bad);
});
