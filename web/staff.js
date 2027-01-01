// The shared list as staff use it. firestore.rules lets only the main sign-in and the people on the staff list do this.
import {
  change, commit, findAll, findSome, idOf, nameOf, readAndWrite, replace, send, setup, toPet, unwrap, wrap,
} from "./firebase.js";
import { sortNames } from "./names-core.js";

const DETAILS = ["listing", "name", "story", "since", "look"];
const FIELDS = [...DETAILS, ...DETAILS.map((name) => `fix.${name}`), "home", "shown", "check", "seen", "why", "print"];
const TOGETHER = 9; // pets deleted in one request. For each record in it, the rules may look at the staff list, 20 times at most

// Passwords go only to Firebase.
async function account(action, body) {
  const { login, key } = await setup();
  return send(`${login}accounts:${action}?key=${key}`, { body });
}

// Firebase gives back a pass that works for an hour. Without an address, this is the main sign-in.
export async function signIn(password, email) {
  const { staff } = await setup();
  const { idToken } = await account("signInWithPassword", { email: email || staff, password, returnSecureToken: true });
  return { token: idToken, main: !email || email === staff };
}

// If there is an account with this address, Firebase sends it a link to choose a new password.
export const askNewPassword = (email) => account("sendOobCode", { requestType: "PASSWORD_RESET", email });

// Only the main sign-in can read and change the staff list. Someone who is taken off it stays in it with on: false, so
// that they can come back.
export const readStaff = async (token) =>
  (await findAll("staff", { fields: ["email", "on"], token })).map((person) => ({ id: idOf(person), ...unwrap(person) }));

export const saveStaff = async (token, { id, email, on }) =>
  commit([{ update: { name: await nameOf(`staff/${id}`), fields: wrap({ email, on }) } }], { token });

// Makes an account and puts it on the staff list. If an earlier try got only halfway, the same password opens the account.
export async function addStaff(token, email, password) {
  const details = { email, password, returnSecureToken: true };
  const { localId } = await account("signUp", details).catch((error) => {
    if (error.reason !== "EMAIL_EXISTS") throw error;
    return account("signInWithPassword", details);
  });
  const person = { id: localId, email, on: true };
  await saveStaff(token, person);
  return person;
}

// Every pet without its photo, and how often visitors reported it.
export async function readAllPets(token) {
  const [pets, reports] = await Promise.all([
    findAll("pets", { fields: FIELDS, token }), findAll("reports", { fields: ["times"], token }),
  ]);
  const times = new Map(reports.map((report) => [idOf(report), unwrap(report).times]));
  return pets.map((pet) => ({
    ...toPet(pet), arrived: pet.createTime, version: pet.updateTime, reported: times.get(idOf(pet)) ?? 0,
  }));
}

// Every step also sets how many new pets still wait for a check, so a wrong count never lasts. Returns the new version of
// the first record.
async function step(token, waiting, writes) {
  const { writeResults: [{ updateTime }] } = await commit([
    ...await Promise.all(writes),
    { update: { name: await nameOf("counts/new"), fields: { waiting: { integerValue: String(waiting) }, last: { stringValue: "" } } } },
  ], { token });
  return updateTime;
}

// details are those of the correction, if there is one. print is the fingerprint of the photo, for later checks. If the
// rescuer changed the pet meanwhile, this and sendBack fail with status 400.
export const showPet = ({ id, version }, { print, ...details }, { token, waiting }) => step(token, waiting, [
  change(`pets/${id}`, { ...details, print, shown: true, check: false, fix: undefined, why: undefined }, version),
]);

// The rescuer reads the reason on their page, and can send a correction. A pet that donors see already can stay.
export const sendBack = ({ id, version }, { why, stays }, { token, waiting }) =>
  step(token, waiting, [change(`pets/${id}`, { why, shown: stays, check: false }, version)]);

export async function removePets(ids, { token, waiting }) {
  for (let i = 0; i < ids.length; i += TOGETHER) {
    await step(token, waiting, ids.slice(i, i + TOGETHER).flatMap((id) =>
      ["pets", "reports"].map(async (kind) => ({ delete: await nameOf(`${kind}/${id}`) }))));
  }
}

export async function clearReports(id, { token }) {
  await commit([{ delete: await nameOf(`reports/${id}`) }], { token });
}

// The names of donors, as { waiting, shown }. web/names-core.js says what a name is.
const NAMES = ["waiting", "shown"];
const findNames = (token) => findSome("names", NAMES, { token });
const toLists = (found) => Object.fromEntries(NAMES.map((id) => [id, found.has(id) ? unwrap(found.get(id)).list : []]));

export const readNames = async (token) => toLists(await findNames(token));

// Shows or removes names, as sortNames does, and returns the new lists. If a donor adds a name meanwhile, this starts
// again with that one in the list.
export const changeNames = (token, changes) => readAndWrite(() => findNames(token), async (found) => {
  const lists = sortNames(toLists(found), changes);
  await commit(await Promise.all(NAMES.map((id) => replace(`names/${id}`, { list: lists[id] }, found.get(id)))), { token });
  return lists;
});
