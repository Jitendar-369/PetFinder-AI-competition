// Talks to the shared list, a free Firebase database, with plain fetch. firestore.rules decides what a visitor may read
// and write.
import { load } from "./dom.js";
import { today } from "./food-core.js";

const PATIENCE = 8000; // milliseconds, before a page goes on without an answer
export const LONG_PATIENCE = 30000; // for photos on a slow phone
const PAGE = 300; // records in one answer
const BYTES = ["photo", "look"];

let settings;
export function setup() {
  settings ??= load("store.json");
  settings.catch(() => { settings = null; }); // so a second try can work
  return settings;
}

export async function send(url, { body, token, patience = PATIENCE } = {}) {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
    headers: { ...(body && { "Content-Type": "application/json" }), ...(token && { Authorization: `Bearer ${token}` }) },
    signal: AbortSignal.timeout(patience),
  });
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer) {
    throw Object.assign(new Error(`The shared list answered ${response.status}`), { status: response.status, reason: answer?.error?.message ?? "" });
  }
  return answer;
}

const root = async () => `projects/${(await setup()).project}/databases/(default)/documents`;
export const call = async (path, options) => send(`${(await setup()).list}${await root()}${path}`, options);
export const nameOf = async (path) => `${await root()}/${path}`;
export const idOf = ({ name }) => name.split("/").at(-1);

// Firestore wants a type with every value.
function wrapValue(key, value) {
  if (BYTES.includes(key)) return { bytesValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map((each) => wrapValue("", each)) } };
  if (typeof value === "number") return { integerValue: String(value) };
  if (typeof value === "boolean") return { booleanValue: value };
  return typeof value === "object" ? { mapValue: { fields: wrap(value) } } : { stringValue: value };
}

export const wrap = (record) => Object.fromEntries(
  Object.entries(record).filter(([, value]) => value !== undefined).map(([key, value]) => [key, wrapValue(key, value)]));

function unwrapValue(value) {
  const [[type, inside]] = Object.entries(value);
  if (type === "integerValue") return Number(inside);
  if (type === "arrayValue") return (inside.values ?? []).map(unwrapValue);
  return type === "mapValue" ? unwrap(inside) : inside;
}

export const unwrap = ({ fields = {} }) => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, unwrapValue(value)]));

export const photoUrl = (base64) => (base64 ? `data:image/jpeg;base64,${base64}` : null);

// A pet as the pages use it. sent is the day it arrived.
export function toPet(document) {
  const { photo, ...pet } = unwrap(document);
  return { ...pet, id: idOf(document), sent: today(Date.parse(document.createTime)), ...(photo !== undefined && { photo: photoUrl(photo) }) };
}

// Every record of a kind, however many there are. Reads only these fields.
export async function findAll(kind, { fields, where, token }) {
  const found = [];
  for (let last; ;) {
    const rows = await call(":runQuery", {
      token,
      body: {
        structuredQuery: {
          from: [{ collectionId: kind }],
          select: { fields: fields.map((fieldPath) => ({ fieldPath })) },
          where,
          orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
          limit: PAGE,
          startAt: last && { values: [{ referenceValue: last.name }], before: false },
        },
      },
    });
    const page = rows.flatMap(({ document }) => document ?? []);
    found.push(...page);
    if (page.length < PAGE) return found;
    last = page.at(-1);
  }
}

// These records, by id. The ones that don't exist are left out.
export async function findSome(kind, ids, { fields, patience, token } = {}) {
  const groups = Array.from({ length: Math.ceil(ids.length / PAGE) }, (_, i) => ids.slice(i * PAGE, (i + 1) * PAGE));
  const answers = await Promise.all(groups.map(async (group) => call(":batchGet", {
    patience,
    token,
    body: { documents: await Promise.all(group.map((id) => nameOf(`${kind}/${id}`))), ...(fields && { mask: { fieldPaths: fields } }) },
  })));
  return new Map(answers.flat().flatMap(({ found }) => (found ? [[idOf(found), found]] : [])));
}

// Several changes in one step, all or none of them.
export const commit = (writes, options) => call(":commit", { ...options, body: { writes } });

// One change for commit. A field that is undefined gets deleted. With version, the time of the record's last change, it
// goes through only if nobody has changed the record since.
export const change = async (path, record, version) => ({
  update: { name: await nameOf(path), fields: wrap(record) },
  updateMask: { fieldPaths: Object.keys(record) },
  currentDocument: version ? { updateTime: version } : { exists: true },
});

// Writes a whole record, but only if it is still as it was read. before is its document, or undefined if there was none.
export const replace = async (path, record, before) => ({
  update: { name: await nameOf(path), fields: wrap(record) },
  currentDocument: before ? { updateTime: before.updateTime } : { exists: false },
});

const TRIES = 12; // enough for 20 visitors who pay in the same second over slow connections
const LONGEST_PAUSE = 4000; // milliseconds

// Writes what follows from what was read. Two visitors can do that at the same moment. Then the second one starts again
// with the new numbers. Firebase looks at its rules first, and the old numbers can break them, so a 403 can mean this
// too. But if nothing has changed since, trying again won't help, unless Firebase was only busy (409). The pause differs
// for everyone, or a crowd would try again all at once.
export async function readAndWrite(read, write) {
  let seen = await read();
  for (let tries = 1; ; tries++) {
    try {
      return await write(seen);
    } catch (error) {
      if (tries === TRIES || ![400, 403, 409].includes(error.status)) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * Math.min(200 * 2 ** tries, LONGEST_PAUSE)));
      const now = await read();
      if (error.status !== 409 && version(now) === version(seen)) throw error;
      seen = now;
    }
  }
}

// When each of these records was changed last, as text.
const version = (records) => JSON.stringify(Array.from(records, ([id, { updateTime }]) => [id, updateTime]));
