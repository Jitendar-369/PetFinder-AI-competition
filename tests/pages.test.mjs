// Run: node --test tests/pages.test.mjs
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fedBy } from "../web/feed-core.js";

const web = new URL("../web/", import.meta.url);
const read = (name) => readFileSync(new URL(name, web), "utf8");
const pages = readdirSync(web).filter((name) => name.endsWith(".html"));

test("every link and file on a page exists", () => {
  for (const page of pages) {
    for (const [, target] of read(page).matchAll(/ (?:href|src)="([^":#]+)"/g)) {
      assert.ok(existsSync(new URL(target, web)), `${page} asks for ${target}`);
    }
  }
});

test("the home page leads to every page that works on its own", () => {
  const home = read("index.html");
  const others = pages.filter((page) => !["index.html", "sponsor.html"].includes(page)); // a sponsor page needs an animal
  assert.deepEqual(others.filter((page) => !home.includes(`href="${page}"`)), []);
});

test("the home page says what RM20 feeds", () => {
  const [, count] = read("index.html").match(/RM20 feeds <span id="fed">(\d+)<\/span>/);
  assert.equal(Number(count), fedBy(20, JSON.parse(read("prices.json"))).count);
});
