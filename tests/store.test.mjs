// Run: node --test tests/store.test.mjs
// Tries the shared list as a donor, a rescuer, a staff member and someone who wants to break it. This checks the stand-in.
// To check firestore.rules itself, start Google's Firestore emulator with that file and set FIRESTORE_EMULATOR_HOST to
// its address, such as 127.0.0.1:8080.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after } from "node:test";
import { today } from "../web/food-core.js";
import { firstLock, letters, newId, openerOf, sha256 } from "../web/lock.js";
import { PASSWORD, startStore } from "./store-server.mjs";

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const zeros = emulator ? 4 : 2; // easier ids for the stand-in, so that the tests don't take long
const store = await startStore({ zeros, emulator });
if (emulator) await store.empty();
after(() => store.close());
const plainFetch = fetch;
globalThis.fetch = (path, options) => plainFetch(new URL(path, store.url), options);
const box = new Map();
globalThis.localStorage = { getItem: (key) => box.get(key) ?? null, setItem: (key, value) => box.set(key, value) };
const list = { ...await import("../web/store.js"), ...await import("../web/device.js"), ...await import("../web/rescue.js"), ...await import("../web/staff.js") };

const kopi = {
  listing: "1_307_0_1_2_7_0_2_1_1_1_3_1_41326_24_1_0_1_0_78_1", name: "Kopi", story: "Good with people.",
  since: today() - 23, photo: Buffer.from("a small photo").toString("base64"), look: "",
};
const refused = (promise) => assert.rejects(promise, ({ status }) => status === 403);
const post = (action, body) => plainFetch(`${store.url}v1/projects/local/databases/(default)/documents:${action}`, {
  method: "POST", body: JSON.stringify(body),
}).then(({ status }) => status);
const toName = (path) => `projects/local/databases/(default)/documents/${path}`;
const read = (path) => plainFetch(`${store.url}v1/${toName(path)}`).then((response) => response.json());
const write = (path, fields, rest = {}) => post("commit", { writes: [{ update: { name: toName(path), fields }, ...rest }] });
const int = (n) => ({ integerValue: n });
const text = (stringValue) => ({ stringValue });
const yes = { booleanValue: true };
const no = { booleanValue: false };
const photoOf = (base64) => `data:image/jpeg;base64,${base64}`;
const staff = async (waiting = 0) => ({ token: (await list.signIn(PASSWORD)).token, waiting }); // the main sign-in
const onList = async () => (await list.readShared()).pets.filter(({ madeUp }) => !madeUp).map(({ name }) => name);

async function listed(details = {}) {
  const id = await list.sendPet({ ...kopi, ...details });
  await list.showPet({ id }, { print: "00" }, await staff());
  return id;
}

test("donors see a pet only after staff has checked it", async () => {
  const id = await list.sendPet(kopi);
  assert.deepEqual(await onList(), []);
  await refused(list.showPet({ id }, {}, { waiting: 0 })); // the rescuer can't do it, and neither can anyone else

  const pass = await staff();
  const [entry] = await list.readAllPets(pass.token);
  assert.deepEqual([entry.id, entry.check, entry.shown, entry.photo], [id, true, false, undefined]);
  await list.showPet({ id }, { print: "00" }, pass);
  const { pets, online } = await list.readShared();
  assert.ok(online);
  assert.equal(pets.length, 11); // and the ten made-up ones
  assert.deepEqual([pets[10].id, pets[10].name, pets[10].since, pets[10].photo], [id, "Kopi", kopi.since, undefined]);
  assert.equal(await list.readPhoto(id), photoOf(kopi.photo));
  assert.equal((await list.readOne(id)).pet.photo, photoOf(kopi.photo));
  assert.equal((await list.readOne("z".repeat(20))).pet, null);
});

test("a rescuer sees how a pet is doing, and can correct it", async () => {
  const [{ id }] = list.myPets();
  await list.giveFood([{ who: id, meals: 3, madeUp: false }]);
  const [mine] = await list.readMine();
  assert.deepEqual([mine.shown, mine.check, mine.food.meals, mine.food.gifts, mine.gifts], [true, false, 3, 1, 0]);

  const photo = Buffer.from("a better photo").toString("base64");
  await list.correctPet(id, { ...kopi, name: "Kopi Susu", photo });
  assert.deepEqual(await onList(), ["Kopi"]); // donors see the old details until a person has looked
  assert.equal(await list.readPhoto(id), photoOf(kopi.photo));
  assert.equal(await list.readPhoto(id, "fix.photo"), photoOf(photo));
  const pass = await staff();
  const { fix } = (await list.readAllPets(pass.token)).find((pet) => pet.id === id);
  assert.deepEqual([fix.name, fix.photo], ["Kopi Susu", undefined]);

  await list.sendBack({ id }, { why: "photo", stays: true }, pass);
  assert.deepEqual([await onList(), (await list.readMine())[0].why], [["Kopi"], "photo"]);
  await list.correctPet(id, { ...kopi, name: "Kopi Susu", photo });
  await list.showPet({ id }, { ...kopi, name: "Kopi Susu", photo, print: "11" }, pass);
  assert.deepEqual(await onList(), ["Kopi Susu"]);
  const { pet } = await list.readOne(id);
  assert.deepEqual([pet.fix, pet.why, pet.photo, pet.print], [undefined, undefined, photoOf(photo), "11"]);

  // What staff saw may be out of date
  const seen = (await list.readAllPets(pass.token)).find((each) => each.id === id);
  await list.stillWaiting(id);
  await assert.rejects(list.sendBack(seen, { why: "odd", stays: false }, pass), ({ status }) => status === 400);
  await assert.rejects(list.showPet(seen, { print: "22" }, pass), ({ status }) => status === 400);
  const { version } = (await list.readAllPets(pass.token)).find((each) => each.id === id);
  seen.version = await list.showPet({ id, version }, { print: "22" }, pass);
  await list.showPet(seen, { print: "11" }, pass); // the new version comes back
});

test("a pet leaves the list when nobody says that it still waits", async () => {
  const [{ id }] = list.myPets();
  const { fields } = await read(`pets/${id}`);
  await store.fill({ [`pets/${id}`]: { ...fields, seen: int(today() - 61) } });
  assert.deepEqual(await onList(), []);
  await list.stillWaiting(id);
  assert.deepEqual(await onList(), ["Kopi Susu"]);
});

test("only the rescuer who sent a pet can change it", async () => {
  const [{ id, key }] = list.myPets();
  const { lock } = (await read(`pets/${id}`)).fields;
  const opener = text(openerOf(lock.stringValue, key));
  const mask = (...fieldPaths) => ({ updateMask: { fieldPaths } });
  const home = { home: yes, shown: no, check: no };
  const names = Object.keys(home);
  assert.equal(await write(`pets/${id}`, home, mask(...names)), 403);
  for (const wrong of ["a".repeat(64), lock.stringValue, key]) {
    assert.equal(await write(`pets/${id}`, { ...home, lock: text(wrong) }, mask(...names, "lock")), 403);
  }
  for (const extra of [{ name: text("Not Kopi") }, { shown: yes }, { print: text("00") }]) { // the right key allows no more
    assert.equal(await write(`pets/${id}`, { ...home, ...extra, lock: opener }, mask(...names, ...Object.keys(extra), "lock")), 403);
  }
  assert.equal(await write(`pets/${id}`, { seen: int(today() + 1), lock: opener }, mask("seen", "lock")), 403);

  assert.equal(await list.takeKey(id, "b".repeat(32)), false);
  box.clear(); // another phone, opened with the private link
  assert.equal(await list.takeKey(id, key), true);
  await list.foundHome(id);
  assert.deepEqual(await onList(), []);
  assert.equal((await list.readOne(id)).pet.home, true);
  assert.equal(await write(`pets/${id}`, { ...home, lock: opener }, mask(...names, "lock")), 403); // a text opens a lock only once
});

test("a pet can leave the list and come back after another check", async () => {
  const id = await listed({ name: "Mina" });
  await list.takeOff(id);
  assert.deepEqual(await onList(), []);
  await list.correctPet(id, { ...kopi, name: "Mina" });
  assert.deepEqual(await onList(), []);
  await list.showPet({ id }, { ...kopi, name: "Mina", print: "00" }, await staff());
  assert.deepEqual(await onList(), ["Mina"]);
  await list.removePets([id], await staff());
  assert.equal((await list.readMine()).find((pet) => pet.id === id).removed, true);
  await assert.rejects(list.stillWaiting(id), ({ status }) => status === 404);
});

test("only the test copy says its password on the staff page", async () => {
  const page = await (await plainFetch(`${store.url}review.html`)).text();
  assert.ok(page.includes(`Type <strong>${PASSWORD}</strong> as the password`));
  assert.ok(!readFileSync(new URL("../web/review.html", import.meta.url), "utf8").includes("test copy"));
});

test("only the main sign-in adds and removes staff", async () => {
  const { token, main } = await list.signIn(PASSWORD);
  assert.ok(main);
  for (const [password, email] of [["wrong"], [PASSWORD, "aina@example.com"], ["", "aina@example.com"]]) {
    await assert.rejects(list.signIn(password, email), ({ status, reason }) => status === 400 && reason === "INVALID_LOGIN_CREDENTIALS");
  }

  const aina = await list.addStaff(token, "aina@example.com", "first-password");
  const { token: hers, main: isMain } = await list.signIn("first-password", "aina@example.com");
  assert.ok(!isMain);
  assert.deepEqual(await list.readStaff(token), [aina]);
  const id = await list.sendPet({ ...kopi, name: "Aina's" });
  await list.showPet({ id }, { print: "00" }, { token: hers, waiting: 0 });
  assert.ok((await onList()).includes("Aina's"));
  await list.reportPet(id);
  await list.clearReports(id, { token: hers });
  await list.sendBack({ id }, { why: "photo", stays: true }, { token: hers, waiting: 0 });

  // A colleague can't see or change the staff list, and neither can anyone else who makes an account
  await refused(list.readStaff(hers));
  await refused(list.addStaff(hers, "ben@example.com", "first-password")); // this makes an account, but not on the list
  const { token: strange } = await list.signIn("first-password", "ben@example.com");
  for (const pass of [strange, undefined]) {
    await refused(list.readStaff(pass));
    await refused(list.readAllPets(pass));
    await refused(list.saveStaff(pass, { id: "ben", email: "ben@example.com", on: true }));
    await refused(list.removePets([id], { token: pass, waiting: 0 }));
  }

  // Whoever is removed is out at once, also with the page still open
  await list.saveStaff(token, { ...aina, on: false });
  for (const pass of [hers, (await list.signIn("first-password", "aina@example.com")).token]) {
    await refused(list.readAllPets(pass));
    await refused(list.showPet({ id }, { print: "00" }, { token: pass, waiting: 0 }));
    await refused(list.removePets([id], { token: pass, waiting: 0 }));
    await refused(list.saveStaff(pass, aina));
  }
  await list.saveStaff(token, aina);
  await list.removePets([id], { token: hers, waiting: 0 });

  // Nobody takes over an account that somebody else has made. An account that was only half added works with its password
  await assert.rejects(list.addStaff(token, "ben@example.com", "another-password"), ({ status }) => status === 400);
  await list.addStaff(token, "ben@example.com", "first-password");
  assert.equal((await list.readAllPets(strange)).length, (await list.readAllPets(token)).length);
  await assert.rejects(list.addStaff(token, "chen@example.com", "short"), ({ reason }) => reason.startsWith("WEAK_PASSWORD"));
  await assert.rejects(list.addStaff(token, "chen", "first-password"), ({ reason }) => reason === "INVALID_EMAIL");
  await list.askNewPassword("nobody@example.com"); // gives no hint that there is no such account
  assert.equal((await list.readStaff(token)).length, 2);
});

test("staff can remove pets, also many at once, and nobody else can", async () => {
  const main = await staff();
  await list.addStaff(main.token, "dewi@example.com", "first-password");
  const { token } = await list.signIn("first-password", "dewi@example.com");
  for (const pass of [main, { token, waiting: 0 }]) await removeMany(pass);
});

async function removeMany(pass) {
  const others = await list.readAllPets(pass.token);
  const ids = [await list.sendPet({ ...kopi, name: "Spam" }), await list.sendPet({ ...kopi, name: "Spam" })];
  await refused(list.removePets(ids, { waiting: 0 }));
  const { fields } = await read(`pets/${ids[0]}`);
  const more = Array.from({ length: 98 }, (_, i) => `s${String(i).replace(/[0-9]/g, (n) => "abcdefghij"[n])}`.padEnd(20, "z"));
  await store.fill(Object.fromEntries(more.map((id) => [`pets/${id}`, fields])));
  assert.equal((await list.readAllPets(pass.token)).length, others.length + 100);
  await list.removePets([...ids, ...more], pass);
  assert.deepEqual(await list.readAllPets(pass.token), others);
}

test("a pet that isn't in order is refused", async () => {
  const wrong = [
    { listing: "1_2_3" }, { name: "x".repeat(81) }, { story: "x".repeat(401) }, { since: today() + 2 },
    { photo: Buffer.alloc(80001).toString("base64") }, { look: Buffer.alloc(385).toString("base64") },
  ];
  await Promise.all(wrong.map((bad) => refused(list.sendPet({ ...kopi, ...bad }))));
  const id = await listed({ name: "Tidy" });
  for (const bad of wrong) await refused(list.correctPet(id, { ...kopi, ...bad }));
  assert.equal(await write(`pets/${await newId(zeros)}`, { name: text("Bare"), shown: yes }), 403);
  await list.removePets([id], await staff());
});

test("a flood of pets is stopped", async () => {
  const id = await list.sendPet(kopi);
  const pet = (await read(`pets/${id}`)).fields;
  const count = (waiting, last) => ({ update: { name: toName("counts/new"), fields: { waiting: int(waiting), last: text(last) } } });
  const send = (name, ...more) => post("commit", { writes: [{ update: { name: toName(`pets/${name}`), fields: pet } }, ...more] });
  const [next, other] = [await newId(zeros), await newId(zeros)];
  let easy;
  do easy = `${next.slice(0, 14)}${Math.random().toString(36).replace(/[^a-z2-7]/g, "").padEnd(6, "a").slice(0, 6)}`; while (sha256(easy).startsWith("0".repeat(zeros)));

  const two = 2;
  await store.fill({ "counts/new": count(1, "").update.fields }); // one pet waits now
  assert.equal(await send(easy, count(two, easy)), 403); // an id that didn't take any work
  assert.equal(await send(next), 403); // a pet that nobody counted
  assert.equal(await send(next, count(1, next)), 403); // or not in the right way
  assert.equal(await post("commit", { writes: [count(two, next)] }), 403); // a count without a pet
  assert.equal(await post("commit", { writes: [count(two, id)] }), 403); // or with an old one
  assert.equal(await post("commit", { writes: [...[next, other].map((name) => ({ update: { name: toName(`pets/${name}`), fields: pet } })), count(two, next)] }), 403);
  assert.equal(await send(next, count(two, next)), 200);

  await list.removePets([next], await staff(100));
  await assert.rejects(list.sendPet(kopi), ({ full }) => full); // the page says so
  assert.equal(await send(other, count(101, other)), 403); // and the rules refuse it too
  await list.removePets([id], await staff(0));
  assert.ok(await list.sendPet(kopi));
  await store.empty();
});

test("a pet arrives once, even if the answer gets lost", async (t) => {
  const { fetch } = globalThis;
  let lost = 0;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    const answer = await fetch(path, options);
    if (/:commit$/.test(path) && !lost++) throw new DOMException("too slow", "TimeoutError");
    return answer;
  });
  const id = await list.sendPet({ ...kopi, name: "Slow" });
  assert.deepEqual([lost, (await list.readOne(id)).pet.name, list.myPet(id).name], [1, "Slow", "Slow"]);
  await store.empty();
});

test("two pets sent at the same moment both arrive", async (t) => {
  await list.sendPet(kopi);
  const { fetch } = globalThis;
  const other = await newId(zeros);
  let sent;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (/:commit$/.test(path) && !sent) { // another rescuer is a moment faster
      const { writes: [pet, count] } = JSON.parse(options.body);
      sent = await post("commit", { writes: [
        { update: { ...pet.update, name: toName(`pets/${other}`) } },
        { update: { ...count.update, fields: { ...count.update.fields, last: text(other) } } },
      ] });
    }
    return fetch(path, options);
  });
  const id = await list.sendPet({ ...kopi, name: "Second" });
  assert.deepEqual([sent, (await list.readOne(id)).pet.name], [200, "Second"]);
  assert.equal((await read("counts/new")).fields.waiting.integerValue, "3");
  await store.empty();
});

test("gifts add up for everyone", async () => {
  const gift = (who, meals, madeUp = true) => ({ who, meals, madeUp });
  await list.giveFood([gift("kopi", 13), gift("dogs", 4)]);
  await Promise.all([list.giveFood([gift("kopi", 6)]), list.giveFood([gift("kopi", 2), gift("cats", 5)])]); // at the same moment
  const real = await listed();
  await Promise.all([4, 3, 2, 1, 5, 6].map((meals) => list.giveFood([gift(real, meals, false)])));
  assert.deepEqual((await list.readShared()).food[real], { day: today(), meals: 21, gifts: 6 });
  await list.removePets([real], await staff());
  const { food } = await list.readShared();
  assert.deepEqual(food.kopi, { day: today(), meals: 21, gifts: 3 });
  assert.deepEqual([food.dogs.meals, food.cats.meals], [4, 5]);
  await list.giveFood([gift("kopi", 100)]);
  assert.equal((await list.readShared()).food.kopi.meals, 100); // never more than 100 days ahead
  assert.equal(food.oren, undefined);
});

test("a long list and a gift for many pets reach everyone", async () => {
  const fields = {
    ...Object.fromEntries(["listing", "name", "story"].map((name) => [name, text(kopi[name])])), since: int(kopi.since), shown: yes,
    seen: int(today()), photo: { bytesValue: kopi.photo }, look: { bytesValue: "AAAA" },
  };
  const ids = Array.from({ length: 640 }, (_, i) => `d${String(i).replace(/[0-9]/g, (n) => "abcdefghij"[n])}`.padEnd(20, "z"));
  await store.fill(Object.fromEntries(ids.map((id) => [`pets/${id}`, fields])));
  const { pets } = await list.readShared();
  assert.equal(pets.length, 650);
  assert.deepEqual([pets[649].photo, pets[649].look], [undefined, undefined]); // pages ask for more only when they need it
  assert.equal((await list.readShared({ looks: true })).pets[649].look, "AAAA");
  const some = ids.slice(0, 23);
  const food = await list.giveFood(some.map((who) => ({ who, meals: 2, madeUp: false })));
  assert.equal(Object.keys(food).length, 23);
  assert.deepEqual((await list.readShared()).food[some[22]], { day: today(), meals: 2, gifts: 1 });
  await store.empty();
});

test("nobody can take food away from a real pet, or give silly amounts", async () => {
  const id = await listed();
  const food = (meals, day = today(), gifts = 1) => ({ day: int(day), meals: int(meals), gifts: int(gifts) });
  assert.equal(await write(`food/${id}`, food(13)), 200);
  for (const bad of [food(12), food(101), food(0), food(20, today() + 1), food(20, today() - 1), food(20, today(), 5)]) {
    assert.equal(await write(`food/${id}`, bad), 403);
  }
  assert.equal(await write("food/dogs", food(4)), 200);
  assert.equal(await write("food/dogs", food(105)), 403); // a gift adds 100 at most
  assert.equal(await write(`food/${id}`, { ...food(14), note: text("hello") }), 403);
  for (const who of ["junk", "c".repeat(20)]) assert.equal(await write(`food/${who}`, food(1)), 403); // no such pet
  const hidden = await list.sendPet(kopi);
  await refused(list.giveFood([{ who: hidden, meals: 2, madeUp: false }])); // nobody has checked it yet
  for (const kind of ["food", "pets", "reports"]) {
    assert.equal((await plainFetch(`${store.url}v1/projects/local/databases/(default)/documents/${kind}`)).status, 403);
  }
});

test("staff hear how often a pet was reported", async () => {
  const id = await listed();
  await list.reportPet(id);
  await list.reportPet(id);
  await refused(list.reportPet("c".repeat(20)));
  assert.equal(await write(`reports/${id}`, { times: int(50) }), 403);
  assert.equal((await plainFetch(`${store.url}v1/${toName(`reports/${id}`)}`)).status, 403);
  const pass = await staff();
  const times = async () => (await list.readAllPets(pass.token)).find((pet) => pet.id === id).reported;
  assert.equal(await times(), 2);
  await list.clearReports(id, pass);
  assert.equal(await times(), 0);
});

// A donor's name after a gift to Biskut.
const nameFor = (details) => ({ id: letters(8), name: "Liya", who: "biskut", fed: 9, day: today(), until: today() + 8, ...details });
const shownNames = async () => (await list.readShared()).names;

test("others see a donor's name only after staff has checked it", async () => {
  const [liya, john] = [nameFor(), nameFor({ name: "John", who: "everyone", fed: 100, until: today() + 6 })];
  assert.deepEqual(await shownNames(), []);
  for (const entry of [liya, john, liya]) await list.sendName(entry); // the same one again changes nothing
  assert.deepEqual(await shownNames(), []);

  const { token } = await staff();
  await list.addStaff(token, "farah@example.com", "first-password");
  const { token: hers } = await list.signIn("first-password", "farah@example.com");
  await list.addStaff(token, "gina@example.com", "first-password");
  const { token: removed } = await list.signIn("first-password", "gina@example.com");
  const gina = (await list.readStaff(token)).find(({ email }) => email === "gina@example.com");
  await list.saveStaff(token, { ...gina, on: false });
  for (const pass of [undefined, removed]) { // a donor, and someone who is no longer staff
    await refused(list.readNames(pass));
    await refused(list.changeNames(pass, { show: [liya] }));
  }

  assert.deepEqual(await list.readNames(token), { waiting: [liya, john], shown: [] });
  assert.deepEqual(await list.changeNames(hers, { show: [john] }), { waiting: [liya], shown: [john] });
  assert.deepEqual(await shownNames(), [john]);
  await list.changeNames(token, { show: [liya] });
  assert.deepEqual(await shownNames(), [liya, john]);
  await list.changeNames(hers, { remove: [john] });
  assert.deepEqual(await list.readNames(hers), { waiting: [], shown: [liya] });
});

test("a donor can only add one proper name", async () => {
  const bad = [
    ...["", "Liya7", "a.com", "x".repeat(31), 5].map((name) => ({ name })), ...[0, 10, 101, "9"].map((fed) => ({ fed })),
    { day: today() - 1 }, { day: today() + 1 }, { until: today() - 1 }, { until: today() + 100 }, { id: "ABCDEFGH" }, { id: "abc" },
    ...["junk", "c".repeat(20), "everybody"].map((who) => ({ who })), { note: "hello" },
  ];
  await Promise.all(bad.map((details) => refused(list.sendName(nameFor(details)))));
  const hidden = await list.sendPet(kopi);
  await refused(list.sendName(nameFor({ who: hidden }))); // nobody has checked this pet yet
  const real = await listed();
  await list.sendName(nameFor({ who: real }));

  const asRecord = (names) => ({ list: { arrayValue: { values: names.map((entry) => ({ mapValue: { fields: Object.fromEntries(
    Object.entries(entry).map(([key, value]) => [key, typeof value === "number" ? int(value) : text(value)])) } })) } } });
  const append = (path, ...names) => post("commit", { writes: [{
    transform: { document: toName(path), fieldTransforms: [{ fieldPath: "list", appendMissingElements: asRecord(names).list.arrayValue }] },
  }] });
  assert.equal(await append("names/waiting", nameFor(), nameFor()), 403); // one at a time
  assert.equal(await append("names/shown", nameFor()), 403); // nobody skips the check
  for (const names of [[], [nameFor()]]) { // nobody takes the others away
    for (const path of ["names/waiting", "names/shown"]) assert.equal(await write(path, asRecord(names)), 403);
  }
  for (const writes of [["names/waiting"], ["names/shown"]].map((paths) => paths.map((path) => ({ delete: toName(path) })))) {
    assert.equal(await post("commit", { writes }), 403);
  }
  assert.equal((await plainFetch(`${store.url}v1/projects/local/databases/(default)/documents/names`)).status, 403);

  const { token } = await staff();
  assert.equal((await list.readNames(token)).waiting.length, 1);
  const crowd = Array.from({ length: 99 }, () => nameFor({ name: "Bot" }));
  await store.fill({ "names/waiting": asRecord(crowd) });
  await list.sendName(nameFor());
  await refused(list.sendName(nameFor())); // at most 100 wait
  assert.equal((await list.changeNames(token, { remove: crowd })).waiting.length, 1);
  await list.sendName(nameFor());
  await store.empty();
});

test("names that arrive at the same moment are all kept", async () => {
  const names = Array.from({ length: 12 }, (_, i) => nameFor({ name: `Donor ${"abcdefghijkl"[i]}` }));
  const { token } = await staff();
  await list.sendName(names[0]);
  await Promise.all([list.changeNames(token, { show: [names[0]] }), ...names.slice(1).map((entry) => list.sendName(entry))]);
  const { waiting, shown } = await list.readNames(token);
  assert.deepEqual([shown, waiting.length], [[names[0]], 11]);
  await store.empty();
});

test("the site carries on when the list can't be reached", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { fetch } = globalThis;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (/^\/v1/.test(path)) throw new TypeError("offline");
    return fetch(path, options);
  });
  const { pets, food, names, online } = await list.readShared();
  assert.deepEqual([pets.length, food, names, online], [10, {}, [], false]);
});

test("pets and food are there without the names of donors", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { fetch } = globalThis;
  t.mock.method(globalThis, "fetch", (path, options) =>
    (options?.body?.includes("names/shown") ? Promise.resolve(new Response("{}", { status: 403 })) : fetch(path, options)));
  await list.giveFood([{ who: "kopi", meals: 3, madeUp: true }]);
  const { food, names, online } = await list.readShared();
  assert.deepEqual([food.kopi.meals, names, online], [3, [], true]);
});

test("a key opens 999 locks, one after the other", () => {
  const key = "k".repeat(32);
  const first = firstLock(key);
  const second = openerOf(first, key);
  assert.equal(sha256(second), first);
  assert.equal(sha256(openerOf(second, key)), second);
  assert.throws(() => openerOf(first, "x".repeat(32)));
  assert.throws(() => openerOf(sha256(key), key)); // the key itself is never shown
});

test("the stand-in, the site and firestore.rules name the same limits", () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const rules = read("firestore.rules");
  const { staff: account, zeros } = JSON.parse(read("web/store.json"));
  const { animals } = JSON.parse(read("web/animals.json"));
  for (const part of ["size() <= 80000", "size() <= 384", "size() <= 400", "size() <= 80", "left + 100", "[a-z2-7]{20}",
    "count.waiting <= 100", "names.list.size() <= 100", "'^[a-z2-7]{8}$'", "['everyone', 'pets', 'dogs', 'cats']", `'${account}'`, `'^0{${zeros}}.*'`, `'${["dogs", "cats", ...animals.map(({ id }) => id)].join("', '")}'`]) {
    assert.ok(rules.includes(part), part);
  }
  assert.match(read("web/rescue.js"), /MOST_NEW = 100;/);
  const [, letter] = read("web/names-core.js").match(/isName = \(name\) => \/(.+)\/u/);
  assert.ok(rules.includes(`name.matches("${letter.replaceAll("\\", "\\\\")}")`), letter);
});
