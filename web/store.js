// The shared list as donors use it: the pets that wait for food, their photos, gifts, and the names of donors.
import { load } from "./dom.js";
import {
  call, commit, findAll, findSome, LONG_PATIENCE, nameOf, photoUrl, readAndWrite, replace, toPet, unwrap, wrap,
} from "./firebase.js";
import { daysLeft, MOST, SHARED, today } from "./food-core.js";
import { isFresh } from "./pet-core.js";

const DETAILS = ["listing", "name", "story", "since", "seen"];
const SHOWN = { fieldFilter: { field: { fieldPath: "shown" }, op: "EQUAL", value: { booleanValue: true } } };
const TOGETHER = 3; // food records in one request. Firebase's rules may take 1,000 steps for it, and each record needs up to 250
const PHOTOS_AT_ONCE = 4;

export const readFood = async (ids) =>
  Object.fromEntries(Array.from(await findSome("food", ids), ([id, document]) => [id, unwrap(document)]));

// The names of donors that a person has checked. The pages work without them too.
async function readNames() {
  try {
    const found = await findSome("names", ["shown"]);
    return found.has("shown") ? unwrap(found.get("shown")).list : [];
  } catch (error) {
    console.warn("The page goes on without the names of donors.", error);
    return [];
  }
}

async function readList(madeUp, looks) {
  try {
    const [pets, food, names] = await Promise.all([
      findAll("pets", { fields: looks ? [...DETAILS, "look"] : DETAILS, where: SHOWN }), readFood([...Object.values(SHARED), ...madeUp]),
      readNames(),
    ]);
    const waiting = pets.map(toPet).filter((pet) => isFresh(pet));
    return { pets: waiting, food: { ...food, ...await readFood(waiting.map(({ id }) => id)) }, names, online: true };
  } catch (error) {
    console.warn("The page goes on without the shared list.", error);
    return { pets: [], food: {}, names: [], online: false };
  }
}

// Every pet that donors can feed: the made-up ones of this site, and the ones on the list. If the list can't be reached,
// the made-up ones still work, and online is false. Photos come later, one by one. looks is for the twin page.
export async function readShared({ looks = false } = {}) {
  const { animals } = await load("animals.json");
  const { pets, ...rest } = await readList(animals.map(({ id }) => id), looks);
  return { ...rest, pets: [...animals.map((pet) => ({ ...pet, madeUp: true })), ...pets] };
}

// One pet with its photo, and its food. pet is null if there is no such pet.
export async function readOne(id) {
  const [pets, food] = await Promise.all([findSome("pets", [id], { patience: LONG_PATIENCE }), readFood([id])]);
  return { pet: pets.has(id) ? toPet(pets.get(id)) : null, food };
}

const queue = [];
let loading = 0;

async function loadNext() {
  if (loading === PHOTOS_AT_ONCE || !queue.length) return;
  loading++;
  const { path, resolve, reject } = queue.shift();
  await call(path, { patience: LONG_PATIENCE }).then(resolve, reject);
  loading--;
  loadNext();
}

// The photo of one pet as an address for an <img>, or null if it has none. Only a few load at a time, so on a slow phone
// the first ones are there soon. field is "fix.photo" for the photo of a correction.
export async function readPhoto(id, field = "photo") {
  const document = await new Promise((resolve, reject) => {
    queue.push({ path: `/pets/${id}?mask.fieldPaths=${field}`, resolve, reject });
    loadNext();
  });
  const pet = unwrap(document);
  return photoUrl(field === "photo" ? pet.photo : pet.fix?.photo);
}

// Saves a gift for everyone. parts comes from giftParts: [{ who, meals, madeUp }]. Returns the new food of these pets.
export async function giveFood(parts) {
  const groups = [];
  for (let i = 0; i < parts.length; i += TOGETHER) groups.push(parts.slice(i, i + TOGETHER));
  return Object.assign({}, ...await Promise.all(groups.map((group) =>
    readAndWrite(() => findSome("food", group.map(({ who }) => who)), (found) => saveFood(group, found)))));
}

// found is the food these pets have now.
async function saveFood(parts, found) {
  const day = today();
  const food = {};
  await commit(await Promise.all(parts.map(({ who, meals, madeUp }) => {
    const before = found.has(who) ? unwrap(found.get(who)) : null;
    const left = daysLeft(before, madeUp, day);
    food[who] = {
      day, meals: Object.values(SHARED).includes(who) ? left + meals : Math.min(MOST, left + meals),
      gifts: (madeUp && before?.day !== day ? 0 : before?.gifts ?? 0) + 1,
    };
    return replace(`food/${who}`, food[who], found.get(who));
  })));
  return food;
}

// Puts a donor's name on the list that staff check. Sending the same one again changes nothing. When many donors do this at
// the same moment, Firebase turns some of them away, and they try again.
export const sendName = (entry) => readAndWrite(async () => [], async () => commit([{
  transform: {
    document: await nameOf("names/waiting"),
    fieldTransforms: [{ fieldPath: "list", appendMissingElements: wrap({ list: [entry] }).list.arrayValue }],
  },
}]));

// Tells the staff that something is wrong with a pet. They see how often that happened.
export const reportPet = async (id) => commit([{
  transform: { document: await nameOf(`reports/${id}`), fieldTransforms: [{ fieldPath: "times", increment: { integerValue: "1" } }] },
}]);
