// The shared list as rescuers use it: sending a pet, and changing it later. There are no accounts. The device that sent a
// pet keeps a key, and web/lock.js explains how the key proves whose pet it is.
import { myPet, myPets, remember } from "./device.js";
import { change, commit, findSome, LONG_PATIENCE, readAndWrite, replace, setup, toPet, unwrap } from "./firebase.js";
import { today } from "./food-core.js";
import { firstLock, letters, newId, openerOf } from "./lock.js";
import { readFood } from "./store.js";

const MOST_NEW = 100; // new pets that may wait for a check, as in firestore.rules
const DETAILS = ["listing", "name", "story", "since", "photo", "look"];
const STATE = ["name", "fix.name", "home", "shown", "check", "seen", "why"];

const onlyDetails = (pet) => Object.fromEntries(DETAILS.map((name) => [name, pet[name]]));

let ready;

// Finding an id takes some seconds on a phone, so a page can start before the rescuer presses "Send".
export function prepare() {
  ready ??= setup().then(async ({ zeros }) => ({ id: await newId(zeros), key: letters(32) }));
  ready.catch(() => { ready = null; });
  return ready;
}

// Sends a pet to the list. Donors can't see it until a person has checked it. Returns its id.
export async function sendPet(pet) {
  const { id, key } = await prepare();
  const record = { ...onlyDetails(pet), home: false, shown: false, check: true, seen: today(), lock: firstLock(key) };
  await readAndWrite(() => findSome("counts", ["new"]), async (counts) => {
    const count = counts.get("new");
    const waiting = count ? unwrap(count).waiting : 0;
    if (waiting >= MOST_NEW) throw Object.assign(new Error("Too many new pets wait for a check"), { full: true });
    try {
      await commit([await replace(`pets/${id}`, record), await replace("counts/new", { waiting: waiting + 1, last: id }, count)],
        { patience: LONG_PATIENCE });
    } catch (error) {
      const there = (await findSome("pets", [id], { fields: ["lock"] }).catch(() => new Map())).get(id);
      if (!there || unwrap(there).lock !== record.lock) throw error; // else it arrived, and only the answer got lost
    }
  });
  ready = null;
  remember({ id, key, name: pet.name, gifts: 0 });
  return id;
}

async function changeMine(id, record) {
  const pet = (await findSome("pets", [id], { fields: ["lock"] })).get(id);
  if (!pet) throw Object.assign(new Error("This pet was removed"), { status: 404 });
  const lock = openerOf(unwrap(pet).lock, myPet(id).key);
  await commit([await change(`pets/${id}`, { ...record, lock })], { patience: LONG_PATIENCE });
}

export const stillWaiting = (id) => changeMine(id, { seen: today() });
export const foundHome = (id) => changeMine(id, { home: true, shown: false, check: false });
export const takeOff = (id) => changeMine(id, { home: false, shown: false, check: false });

// Donors keep seeing the old details until a person has looked at the new ones.
export async function correctPet(id, pet) {
  await changeMine(id, { fix: onlyDetails(pet), check: true, home: false, seen: today() });
  remember({ id, name: pet.name });
}

// How the pets of this device are doing, with their food. removed means that staff deleted a pet. A pet that donors don't see
// has the name that its rescuer sent last.
export async function readMine() {
  const mine = myPets();
  const ids = mine.map(({ id }) => id);
  const [pets, food] = await Promise.all([findSome("pets", ids, { fields: STATE }), readFood(ids)]);
  return mine.map((pet) => {
    const now = pets.has(pet.id) ? toPet(pets.get(pet.id)) : { removed: true };
    return { ...pet, ...now, ...(!now.shown && now.fix), food: food[pet.id] };
  });
}

// A private link brings the key to another device. Returns false if the key doesn't fit the pet.
export async function takeKey(id, key) {
  const pet = (await findSome("pets", [id], { fields: ["lock", "name"] })).get(id);
  try {
    openerOf(unwrap(pet).lock, key);
  } catch {
    return false;
  }
  remember({ gifts: 0, id, key, name: unwrap(pet).name });
  return true;
}
