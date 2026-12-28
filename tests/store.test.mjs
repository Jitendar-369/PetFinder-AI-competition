// Run: node --test tests/store.test.mjs
// Tries the shared list as a donor, a rescuer, a staff member and someone who wants to break it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import { today } from "../web/food-core.js";
import { PASSWORD, startStore } from "./store-server.mjs";

const store = await startStore();
after(() => store.close());
const plainFetch = fetch;
globalThis.fetch = (path, options) => plainFetch(new URL(path, store.url), options);
const box = new Map();
globalThis.localStorage = { getItem: (key) => box.get(key) ?? null, setItem: (key, value) => box.set(key, value) };
const list = await import("../web/store.js");

const kopi = {
  listing: "1_307_0_1_2_7_0_2_1_1_1_3_1_41326_24_1_0_1_0_78_1", name: "Kopi", story: "Good with people.",
  since: today() - 23, photo: Buffer.from("a small photo").toString("base64"), look: "",
};
const refused = (promise) => assert.rejects(promise, ({ status }) => status === 403);
const write = (path, fields, rest = {}) => plainFetch(`${store.url}v1/projects/local/databases/(default)/documents:commit`, {
  method: "POST",
  body: JSON.stringify({ writes: [{ update: { name: `projects/local/databases/(default)/documents/${path}`, fields }, ...rest }] }),
}).then(({ status }) => status);

test("donors see a pet only after staff has checked it", async () => {
  const id = await list.sendPet(kopi);
  const sent = ({ pets }) => pets.filter(({ madeUp }) => !madeUp);
  assert.deepEqual(sent(await list.readShared()), []);
  assert.equal((await list.readOne(id)).pet, null);
  await refused(list.showPet(id)); // the rescuer can't do it, and neither can anyone else
  await assert.rejects(list.signIn("wrong"), ({ status }) => status === 400);

  const pass = await list.signIn(PASSWORD);
  assert.deepEqual((await list.readAllPets(pass)).map((pet) => pet.id), [id]);
  await list.showPet(id, pass);
  const shared = await list.readShared();
  const [pet] = sent(shared);
  assert.ok(shared.online);
  assert.equal(shared.pets.length, 11); // and the ten made-up ones
  assert.deepEqual([pet.id, pet.name, pet.since, pet.home, pet.photo],
    [id, "Kopi", kopi.since, false, `data:image/jpeg;base64,${kopi.photo}`]);
  assert.equal((await list.readOne(id)).pet.name, "Kopi");
});

test("only the rescuer who sent a pet can say it found a home", async () => {
  const [{ id, key }] = list.myPets();
  const home = { booleanValue: true };
  const mask = { updateMask: { fieldPaths: ["home", "key"] } };
  assert.equal(await write(`pets/${id}`, { home, key: { stringValue: "a".repeat(32) } }, mask), 403);
  assert.equal(await write(`pets/${id}`, { home, name: { stringValue: "Not Kopi" }, key: { stringValue: key } },
    { updateMask: { fieldPaths: ["home", "key", "name"] } }), 403);
  await list.foundHome(id);
  assert.equal((await list.readOne(id)).pet.home, true);
  assert.ok((await list.readShared()).pets.every(({ madeUp }) => madeUp)); // it left the list
  await refused(list.foundHome(id));
});

test("staff can remove a pet, and nobody else can", async () => {
  const id = await list.sendPet({ ...kopi, name: "Spam" });
  await refused(list.removePet(id));
  await list.removePet(id, await list.signIn(PASSWORD));
  assert.equal((await list.readOne(id)).pet, null);
});

test("a pet that isn't in order is refused", async () => {
  for (const bad of [
    { listing: "1_2_3" }, { name: "x".repeat(81) }, { story: "x".repeat(401) }, { since: today() + 2 },
    { photo: Buffer.alloc(80001).toString("base64") }, { look: Buffer.alloc(385).toString("base64") },
  ]) await refused(list.sendPet({ ...kopi, ...bad }));
  const fields = { name: { stringValue: "Bare" }, shown: { booleanValue: true } };
  assert.equal(await write(`pets/${"b".repeat(20)}`, fields), 403);
});

test("gifts add up for everyone", async () => {
  const gift = (who, meals, madeUp = true) => ({ who, meals, madeUp });
  await list.giveFood([gift("kopi", 13), gift("dogs", 4)]);
  await Promise.all([list.giveFood([gift("kopi", 6)]), list.giveFood([gift("kopi", 2), gift("cats", 5)])]); // at the same moment
  const { food } = await list.readShared();
  assert.deepEqual(food.kopi, { day: today(), meals: 21, gifts: 3 });
  assert.deepEqual([food.dogs.meals, food.cats.meals], [4, 5]);
  await list.giveFood([gift("kopi", 100)]);
  assert.equal((await list.readShared()).food.kopi.meals, 100); // never more than 100 days ahead
  assert.equal(food.oren, undefined);
});

test("a gift for many pets reaches all of them", async () => {
  const pets = Array.from({ length: 23 }, (_, i) => "d".repeat(19) + "abcdefghijklmnopqrstuvwxyz"[i]);
  const food = await list.giveFood(pets.map((who) => ({ who, meals: 2, madeUp: false })));
  assert.equal(Object.keys(food).length, 23);
  for (const id of pets) assert.deepEqual((await list.readOne(id)).food[id], { day: today(), meals: 2, gifts: 1 });
});

test("pages read only what they need", async (t) => {
  const pass = await list.signIn(PASSWORD);
  const id = await list.sendPet({ ...kopi, name: "Mina" });
  await list.showPet(id, pass);
  await list.giveFood([{ who: id, meals: 3, madeUp: false }]);
  assert.equal(await write("food/junk", { day: { integerValue: today() }, meals: { integerValue: 1 }, gifts: { integerValue: 1 } }), 200);
  const { pets, food } = await list.readShared({ photos: false });
  const mina = pets.find((pet) => pet.id === id);
  assert.deepEqual([mina.name, mina.photo], ["Mina", null]);
  assert.equal(food[id].meals, 3);
  assert.equal(food.junk, undefined); // nobody asks for it
  for (const kind of ["food", "pets"]) {
    assert.equal((await plainFetch(`${store.url}v1/projects/local/databases/(default)/documents/${kind}`)).status, 403);
  }
  const one = await list.readOne(id);
  assert.deepEqual([one.pet.photo, one.pet.shown, one.food[id].meals], [`data:image/jpeg;base64,${kopi.photo}`, true, 3]);
  await list.removePet(id, pass);
});

test("nobody can take food away from a real pet, or give silly amounts", async () => {
  const id = "c".repeat(20);
  const food = (meals, day = today(), gifts = 1) =>
    ({ day: { integerValue: day }, meals: { integerValue: meals }, gifts: { integerValue: gifts } });
  assert.equal(await write(`food/${id}`, food(13)), 200);
  for (const bad of [food(12), food(101), food(0), food(20, today() + 1), food(20, today() - 1), food(20, today(), 5)]) {
    assert.equal(await write(`food/${id}`, bad), 403);
  }
  assert.equal(await write("food/dogs", food(105)), 403); // it has 4, and a gift adds 100 at most
  assert.equal(await write(`food/${id}`, { ...food(14), note: { stringValue: "hello" } }), 403);
});

test("the site carries on when the list can't be reached", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { fetch } = globalThis;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (/^\/v1/.test(path)) throw new TypeError("offline");
    return fetch(path, options);
  });
  const { pets, food, online } = await list.readShared();
  assert.deepEqual([pets.length, food, online], [10, {}, false]);
});

test("the stand-in and firestore.rules name the same limits", () => {
  const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  for (const part of ["size() <= 80000", "size() <= 384", "size() <= 400", "size() <= 80", "left + 100", "[a-z2-7]{20}",
    "staff@example.com"]) assert.ok(rules.includes(part), part);
  assert.equal(JSON.parse(readFileSync(new URL("../web/store.json", import.meta.url))).staff, "staff@example.com");
});
