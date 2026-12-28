// Run: node --test tests/pages.test.mjs
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fedBy } from "../web/food-core.js";

const web = new URL("../web/", import.meta.url);
const read = (name) => readFileSync(new URL(name, web), "utf8");
const pages = readdirSync(web).filter((name) => name.endsWith(".html"));

function jpegSize(bytes) {
  let position = 2;
  while (![0xc0, 0xc2].includes(bytes[position + 1])) position += 2 + bytes.readUInt16BE(position + 2);
  return { height: bytes.readUInt16BE(position + 5), width: bytes.readUInt16BE(position + 7) };
}

test("every link and file on a page exists", () => {
  for (const page of pages) {
    for (const [, target] of read(page).matchAll(/ (?:href|src)="([^":#]+)"/g)) {
      assert.ok(existsSync(new URL(target, web)), `${page} asks for ${target}`);
    }
  }
});

test("the home page leads to every page that works on its own", () => {
  const home = read("index.html");
  const others = pages.filter((page) => !["index.html", "sponsor.html"].includes(page)); // sponsor.html only forwards old links
  assert.deepEqual(others.filter((page) => !home.includes(`href="${page}"`)), []);
});

test("the pages say what RM20 feeds", () => {
  const { meals } = fedBy(20, JSON.parse(read("prices.json")));
  for (const [page, words] of [["index.html", 'RM20 feeds <span id="fed">'], ["index.html", 'RM20 (about US$5) feeds it for <span id="days">'],
    ["browse.html", 'RM20 (about US$5) feeds one pet for <span id="days">']]) assert.ok(read(page).includes(`${words}${meals}</span>`), `${page}: ${words}`);
});

test("a shared link shows a title, a text and a picture", () => {
  const { width, height } = jpegSize(readFileSync(new URL("preview.jpg", web)));
  assert.deepEqual([width, height], [1200, 630]);
  for (const page of pages.filter((name) => !["sponsor.html", "review.html"].includes(name))) {
    const html = read(page);
    const [, title] = html.match(/<title>(.*?)<\/title>/);
    const [, text] = html.match(/<meta name="description" content="(.*?)">/);
    assert.ok(html.includes(`<meta property="og:title" content="${title}">`), page);
    assert.ok(html.includes(`<meta property="og:description" content="${text}">`), page);
    assert.match(html, /<meta property="og:image" content="https:\/\/[^"]+\/preview\.jpg">/, page); // chats need the full address
  }
});

test("nobody reads the word sponsor any more", () => {
  for (const page of pages.filter((name) => name !== "sponsor.html")) assert.doesNotMatch(read(page), /sponsor/i, page);
});
