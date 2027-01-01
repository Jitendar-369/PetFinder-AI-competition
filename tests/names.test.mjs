// Run: node --test tests/names.test.mjs
// Which names of donors a page shows, and in what words.
import assert from "node:assert/strict";
import test from "node:test";
import {
  isName, isOver, offerText, petLine, sentence, sortNames, tidyName, toEntry, weekFrom, weekLine, withMine,
} from "../web/names-core.js";

const DAY = 20000;
const REAL = "c".repeat(20); // the id of a pet from a rescuer
let count = 0;
const gift = (name, details) => ({ id: `n${++count}`, name, who: REAL, fed: 9, day: DAY, until: DAY + 8, ...details });
const many = (name, who, fed, details) => gift(name, { who, fed, until: weekFrom(DAY), ...details });
const card = (entries, left = 100, day = DAY) => petLine(entries, { id: REAL, left, pet: "Biskut" }, day);

test("a gift in words", () => {
  assert.equal(sentence(gift("Liya"), "Biskut"), "Liya fed Biskut for 9 days");
  assert.equal(sentence(gift("Liya", { fed: 1 }), "this kitten"), "Liya fed this kitten for 1 day");
  assert.equal(sentence(many("John", "everyone", 100)), "John fed everyone");
  assert.equal(sentence(many("John", "pets", 13)), "John fed 13 pets");
  assert.equal(sentence(many("John", "cats", 1)), "John fed 1 cat");
});

test("donors read what the page will say before they decide", () => {
  assert.equal(offerText(gift("Liya"), "Biskut"),
    "Would you like your name in the list of pets? It would say “Liya fed Biskut for 9 days” until that food is used up. A person checks each name first.");
  assert.match(offerText(many("John", "everyone", 100)), /above the list of pets\? It would say “John fed everyone” for a week\./);
});

test("a name has letters, and nothing that could be a number or a link", () => {
  for (const name of ["Liya", "陈美", "அன்பு", "ليا", "José", "Nur'ain", "Siti-Aisyah", "Ahmad bin Ali", "x".repeat(30)]) assert.ok(isName(name), name);
  for (const name of ["", " ", "-", "Liya7", "012 345", "a.com", "me@home", "Liya!", "<b>", "🐱", "Liya\n", " Liya", "x".repeat(31)]) {
    assert.ok(!isName(name), name);
  }
  assert.equal(tidyName("  Nur’ain   binti \t Ali "), "Nur'ain binti Ali");
  assert.equal(tidyName("Jose\u0301"), "José"); // some phones send the accent on its own
});

test("a card names who fed the pet", () => {
  assert.deepEqual(card([gift("Liya")]), { text: "Liya fed Biskut for 9 days", waits: false });
  assert.equal(card([gift("Tom", { fed: 13 }), gift("Liya")]).text, "Tom and Liya fed Biskut for 22 days");
  assert.equal(card([gift("Liya"), gift("Tom"), gift("Liya", { fed: 1 })]).text, "Liya and Tom fed Biskut for 19 days"); // named once
  assert.equal(card(["A", "B", "C", "D"].map((name) => gift(name))).text, "A, B, C and 1 other fed Biskut for 36 days");
  assert.equal(card(["A", "B", "C", "D", "E"].map((name) => gift(name))).text, "A, B, C and 2 others fed Biskut for 45 days");
  assert.equal(card([gift("Liya", { who: "kopi" }), many("John", "everyone", 100)]).text, "");
});

test("a name leaves the card with the food", () => {
  const liya = gift("Liya");
  assert.equal(card([liya], 9).text, "Liya fed Biskut for 9 days");
  assert.equal(card([liya], 1, DAY + 8).text, "Liya fed Biskut for 9 days"); // the last day
  assert.equal(card([liya], 20, DAY + 9).text, ""); // others have fed the pet since
  assert.equal(card([liya], 8).text, ""); // it promises more food than there is
  const kopi = gift("Liya", { who: "kopi" }); // made-up pets start without food again every day
  assert.deepEqual([isOver(kopi, DAY), isOver(kopi, DAY + 1), isOver(liya, DAY + 1)], [false, true, false]);
});

test("gifts to many pets are named once, for a week", () => {
  const john = many("John", "everyone", 100);
  assert.deepEqual(weekLine([john, gift("Liya")], DAY), { text: "This week, John fed everyone.", waits: false });
  assert.equal(weekLine([john], DAY + 6).text, "This week, John fed everyone.");
  assert.equal(weekLine([john], DAY + 7).text, "");
  assert.equal(weekLine([many("Mei", "cats", 5), john, many("Mei", "pets", 13)], DAY).text, "This week, Mei fed 5 cats and John fed everyone.");
  const crowd = ["A", "B", "C", "D", "E"].map((name) => many(name, "pets", 13));
  assert.equal(weekLine(crowd, DAY).text, "This week, A fed 13 pets, B fed 13 pets, C fed 13 pets and 2 others gave too.");
});

test("donors see their own name before anyone has checked it", () => {
  const [mine, other] = [gift("Liya"), gift("Tom")];
  assert.deepEqual(card(withMine([other], [mine])), { text: "Liya and Tom fed Biskut for 18 days", waits: true });
  assert.deepEqual(card(withMine([mine, other], [mine])), { text: "Liya and Tom fed Biskut for 18 days", waits: false });
});

test("a name that is sent after midnight counts the food that is left", () => {
  const given = { id: "a", who: REAL, fed: 9, until: DAY + 8 };
  assert.deepEqual(toEntry(given, "Liya", DAY), { ...given, name: "Liya", day: DAY });
  assert.deepEqual(toEntry(given, "Liya", DAY + 1), { ...given, name: "Liya", day: DAY + 1, fed: 8 });
  assert.equal(toEntry({ id: "a", who: "pets", fed: 13, until: DAY + 6 }, "John", DAY + 1).fed, 13);
});

test("staff show and remove names", () => {
  const [a, b, c, old] = [gift("A"), gift("B"), gift("C"), gift("Old", { until: DAY - 1 })];
  const sort = (lists, changes) => sortNames(lists, changes, DAY);
  const before = { waiting: [a, b, c], shown: [] };
  assert.deepEqual(sort(before, { show: [b] }), { waiting: [a, c], shown: [b] });
  assert.deepEqual(sort(before, { show: [a, b, c] }), { waiting: [], shown: [c, b, a] }); // the newest first
  assert.deepEqual(sort(before, { remove: [a, c] }), { waiting: [b], shown: [] });
  assert.deepEqual(sort({ waiting: [a], shown: [c, b] }, { show: [a] }), { waiting: [], shown: [a, c, b] });
  assert.deepEqual(sort({ waiting: [a], shown: [c, b] }, { remove: [b] }), { waiting: [a], shown: [c] });
  assert.deepEqual(sort({ waiting: [old, a], shown: [b, old] }, {}), { waiting: [a], shown: [b] });
  assert.deepEqual(sort({ waiting: [a], shown: [a] }, { show: [a] }), { waiting: [], shown: [a] }); // sent twice
  const other = { ...a, name: "Something rude" }; // takes the place of a name that staff have seen
  assert.deepEqual(sort({ waiting: [other], shown: [] }, { show: [a] }), { waiting: [other], shown: [] });
});
