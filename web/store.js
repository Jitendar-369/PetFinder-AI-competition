// The shared list: the pets that rescuers send in, and the food people pay for. It lives in a free Firebase database,
// called here with plain fetch. firestore.rules decides what a visitor may read and write.
import { load } from "./dom.js";
import { daysLeft, MOST, SHARED, today } from "./food-core.js";

const PATIENCE = 6000; // milliseconds, before a page goes on without the list
const MINE = "tails-win-pets";
const BYTES = ["photo", "look"];
const DETAILS = ["listing", "name", "story", "since", "photo", "look", "home"];
const TOGETHER = 5; // food records in one request, because Firebase limits how much its rules may check per request

let settings;
const setup = () => (settings ??= load("store.json"));

async function call(path, { body, token } = {}) {
  const { list, project } = await setup();
  if (!project) throw new Error("The shared list isn't set up yet");
  const response = await fetch(`${list}projects/${project}/databases/(default)/documents${path}`, {
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
    headers: { ...(body && { "Content-Type": "application/json" }), ...(token && { Authorization: `Bearer ${token}` }) },
    signal: AbortSignal.timeout(PATIENCE),
  });
  if (!response.ok) throw Object.assign(new Error(`The shared list answered ${response.status}`), { status: response.status });
  return response.json();
}

const nameOf = async (path) => `projects/${(await setup()).project}/databases/(default)/documents/${path}`;
const idOf = ({ name }) => name.split("/").at(-1);

// Firestore wants a type with every value.
const wrap = (record) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key,
  BYTES.includes(key) ? { bytesValue: value }
    : typeof value === "number" ? { integerValue: String(value) }
      : typeof value === "boolean" ? { booleanValue: value } : { stringValue: value }]));

const unwrap = ({ fields = {} }) => Object.fromEntries(Object.entries(fields).map(([key, value]) => {
  const [[type, plain]] = Object.entries(value);
  return [key, type === "integerValue" ? Number(plain) : plain];
}));

// A pet as the pages use it. The photo is a small JPEG, and look is what photo.js says about it.
const toPet = (document) => {
  const { photo, ...pet } = unwrap(document);
  return { ...pet, id: idOf(document), photo: photo ? `data:image/jpeg;base64,${photo}` : null };
};

const query = (more) => ({ body: { structuredQuery: { from: [{ collectionId: "pets" }], limit: 300, ...more } } });

async function readPets(photos) {
  const fields = DETAILS.filter((name) => photos || name !== "photo").map((fieldPath) => ({ fieldPath }));
  const where = { fieldFilter: { field: { fieldPath: "shown" }, op: "EQUAL", value: { booleanValue: true } } };
  const rows = await call(":runQuery", query({ select: { fields }, where }));
  return rows.flatMap(({ document }) => (document ? [toPet(document)] : []));
}

// The food records of these pets, by id. Anyone can write such a record, so only the ones of known pets are read.
async function findFood(ids) {
  if (!ids.length) return new Map();
  const documents = await Promise.all(ids.map((id) => nameOf(`food/${id}`)));
  const rows = await call(":batchGet", { body: { documents } });
  return new Map(rows.flatMap(({ found }) => (found ? [[idOf(found), found]] : [])));
}

const readFood = async (ids) => Object.fromEntries(Array.from(await findFood(ids), ([id, document]) => [id, unwrap(document)]));

async function readList(madeUp, photos) {
  try {
    const [pets, food] = await Promise.all([readPets(photos), readFood([...Object.values(SHARED), ...madeUp])]);
    return { pets, food: { ...food, ...await readFood(pets.map(({ id }) => id)) }, online: true };
  } catch (error) {
    console.warn("The page goes on without the shared list.", error);
    return { pets: [], food: {}, online: false };
  }
}

// Every pet that donors can feed: the made-up ones of this site, and the ones on the list that have no home yet.
// If the list can't be reached, the made-up ones still work. Photos are most of the download, so a page can do without.
export async function readShared({ photos = true } = {}) {
  const { animals } = await load("animals.json");
  const { pets, ...rest } = await readList(animals.map(({ id }) => id), photos);
  return { ...rest, pets: [...animals.map((pet) => ({ ...pet, madeUp: true })), ...pets.filter(({ home }) => !home)] };
}

// One pet with its photo, and its food. pet is null if there is no such pet, or it is still waiting for a check.
export async function readOne(id) {
  const hidden = (error) => {
    if ([403, 404].includes(error.status)) return null;
    throw error;
  };
  const [pet, food] = await Promise.all([call(`/pets/${id}`).then(toPet).catch(hidden), readFood([id])]);
  return { pet, food };
}

// Saves a gift for everyone. parts comes from giftParts: [{ who, meals, madeUp }]. Returns the new food of these pets.
export async function giveFood(parts) {
  const groups = [];
  for (let i = 0; i < parts.length; i += TOGETHER) groups.push(parts.slice(i, i + TOGETHER));
  return Object.assign({}, ...await Promise.all(groups.map(saveFood)));
}

// If someone else gave at the same moment, this starts again with the new numbers.
async function saveFood(parts) {
  const day = today();
  for (let tries = 1; ; tries++) {
    const found = await findFood(parts.map(({ who }) => who));
    const food = {};
    const writes = await Promise.all(parts.map(async ({ who, meals, madeUp }) => {
      const now = found.get(who);
      const before = now ? unwrap(now) : null;
      const left = daysLeft(before, madeUp, day);
      food[who] = {
        day, meals: Object.values(SHARED).includes(who) ? left + meals : Math.min(MOST, left + meals),
        gifts: (madeUp && before?.day !== day ? 0 : before?.gifts ?? 0) + 1,
      };
      return {
        update: { name: await nameOf(`food/${who}`), fields: wrap(food[who]) },
        currentDocument: now ? { updateTime: now.updateTime } : { exists: false },
      };
    }));
    try {
      await call(":commit", { body: { writes } });
      return food;
    } catch (error) {
      if (tries === 4 || ![400, 409].includes(error.status)) throw error;
    }
  }
}

const letters = (count) => Array.from(crypto.getRandomValues(new Uint8Array(count)),
  (n) => "abcdefghijklmnopqrstuvwxyz234567"[n & 31]).join("");

async function lockFor(key) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}

// The pets sent from this device, with the key that proves it. The list itself holds only the lock.
export function myPets() {
  try {
    return JSON.parse(localStorage.getItem(MINE)) ?? [];
  } catch {
    return [];
  }
}

export const myPet = (id) => myPets().find((pet) => pet.id === id);

// Sends a pet to the list. Nobody else can see it until a person has checked it. Returns its id.
export async function sendPet(pet) {
  const [id, key] = [letters(20), letters(32)];
  const record = { ...Object.fromEntries(DETAILS.map((name) => [name, pet[name]])), home: false, shown: false, lock: await lockFor(key) };
  await call(":commit", {
    body: { writes: [{ update: { name: await nameOf(`pets/${id}`), fields: wrap(record) }, currentDocument: { exists: false } }] },
  });
  try {
    const photo = pet.photo && `data:image/jpeg;base64,${pet.photo}`;
    localStorage.setItem(MINE, JSON.stringify([...myPets(), { ...pet, id, key, photo }]));
  } catch (error) {
    console.warn("This device can't remember the pet, so its page opens only after the check.", error);
  }
  return id;
}

const change = async (id, record, token) => call(":commit", {
  token,
  body: {
    writes: [{
      update: { name: await nameOf(`pets/${id}`), fields: wrap(record) },
      updateMask: { fieldPaths: Object.keys(record) },
      currentDocument: { exists: true },
    }],
  },
});

// Showing the key once opens the lock. After that it opens nothing else.
export const foundHome = (id) => change(id, { home: true, key: myPet(id).key });

// For staff. The password goes only to Firebase, which gives back a pass that works for an hour.
export async function signIn(password) {
  const { login, key, staff, project } = await setup();
  if (!project) throw new Error("The shared list isn't set up yet");
  const response = await fetch(`${login}accounts:signInWithPassword?key=${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: staff, password, returnSecureToken: true }),
    signal: AbortSignal.timeout(PATIENCE),
  });
  if (!response.ok) throw Object.assign(new Error(`Sign-in answered ${response.status}`), { status: response.status });
  return (await response.json()).idToken;
}

export async function readAllPets(token) {
  const rows = await call(":runQuery", { ...query(), token });
  return rows.flatMap(({ document }) => (document ? [{ ...toPet(document), sent: document.createTime }] : []));
}

export const showPet = (id, token) => change(id, { shown: true }, token);

export const removePet = async (id, token) =>
  call(":commit", { token, body: { writes: [{ delete: await nameOf(`pets/${id}`) }] } });
