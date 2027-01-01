// Serves the site on this computer, with a stand-in for the shared list that follows the same rules as firestore.rules.
// Nothing reaches the real list, and everything is forgotten when it stops.
// Run: node tests/store-server.mjs 5173      The main password here is "staff".
// With "real" at the end, the pages use the real list of web/store.json instead, and nothing is a stand-in.
// With the address of Google's Firestore emulator, the emulator keeps the list and checks firestore.rules itself.
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const WEB = fileURLToPath(new URL("../web", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".txt": "text/plain; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".png": "image/png", ".wasm": "application/wasm",
};
const DAY = 86400000;
export const PASSWORD = "staff"; // of the main sign-in
const plainFetch = fetch; // tests replace the global one

function plainValue(value) {
  const [[type, inside]] = Object.entries(value);
  if (type === "integerValue") return Number(inside);
  if (type === "doubleValue") return { double: inside }; // so that it isn't taken for a whole number
  if (type === "arrayValue") return (inside.values ?? []).map(plainValue);
  if (type === "mapValue") return plain(inside.fields);
  return type === "bytesValue" ? Buffer.from(inside, "base64") : inside;
}
const plain = (fields = {}) => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, plainValue(value)]));
const isText = (value, longest) => typeof value === "string" && value.length <= longest;
const isCount = (value, least) => Number.isInteger(value) && value >= least;
const hash = (text) => createHash("sha256").update(text).digest("hex");
const same = (list, names) => list.every((name) => names.includes(name));

// The emulator believes a token without a signature.
const token = (claims) => `${[{ alg: "none" }, claims].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".")}.`;

const DETAILS = ["listing", "name", "story", "since", "photo", "look"];
const MADE_UP = ["dogs", "cats", "kopi", "mocha", "biskut", "oren", "awan", "hitam", "bella", "tompok", "jaguh", "putih"];

// firestore.rules in JavaScript, in the same order. was and will give any record before and after the whole step.
export function allowed({ kind, id, before, after, main, staff, was, will, zeros = 4, now = Date.now() }) {
  const old = before && plain(before.fields);
  const next = after && plain(after.fields);
  const day = Math.floor((now + 8 * 3600000) / DAY);
  const changes = (names) => same([...new Set([...Object.keys(old), ...Object.keys(next)])]
    .filter((key) => JSON.stringify(before.fields[key]) !== JSON.stringify(after.fields[key])), names);
  const hasDetails = (pet) => isText(pet.listing, 200) && /^[0-9]{1,5}(_[0-9]{1,5}){20}$/.test(pet.listing)
    && isText(pet.name, 80) && isText(pet.story, 400)
    && isCount(pet.since, 0) && pet.since * DAY <= now + 8 * 3600000
    && Buffer.isBuffer(pet.photo) && pet.photo.length <= 80000
    && Buffer.isBuffer(pet.look) && pet.look.length <= 384;
  const isOnList = (who) => MADE_UP.includes(who) || (isText(who, 20) && who.length === 20 && was(`pets/${who}`)?.fields.shown.booleanValue === true);
  const isNewName = ({ id: letters, name, who, fed, day: given, until, ...others }) => !Object.keys(others).length
    && isText(letters, 8) && /^[a-z2-7]{8}$/.test(letters) && isText(name, 60) && /^\p{L}[\p{L}\p{M} '-]{0,29}$/u.test(name)
    && isCount(fed, 1) && fed <= 100 && given === day && isCount(until, day) && until < day + 100
    && (["everyone", "pets", "dogs", "cats"].includes(who) || (isOnList(who) && fed <= until - day + 1));

  if (kind === "staff") return main && Boolean(after);
  if (kind === "pets") {
    if (!after) return staff;
    if (!before) {
      return /^[a-z2-7]{20}$/.test(id) && hash(id).startsWith("0".repeat(zeros))
        && same(Object.keys(next), [...DETAILS, "home", "shown", "check", "seen", "lock"])
        && next.shown === false && next.home === false && next.check === true && next.seen === day
        && /^[0-9a-f]{64}$/.test(next.lock) && hasDetails(next)
        && plain(will("counts/new")?.fields).last === id;
    }
    if (staff) return true;
    if (typeof next.lock !== "string" || hash(next.lock) !== old.lock) return false;
    const stillWaiting = changes(["lock", "seen"]) && next.seen === day;
    const offTheList = changes(["lock", "home", "shown", "check"])
      && typeof next.home === "boolean" && next.shown === false && next.check === false;
    const correction = changes(["lock", "seen", "home", "check", "fix"])
      && next.home === false && next.check === true && next.seen === day
      && Object.keys(next.fix ?? {}).length === 6 && hasDetails(next.fix);
    return stillWaiting || offTheList || correction;
  }
  if (kind === "counts") {
    if (id !== "new" || !after) return false;
    return staff || (same(Object.keys(next), ["waiting", "last"]) && next.waiting === (old?.waiting ?? 0) + 1
      && next.waiting <= 100 && !was(`pets/${next.last}`) && Boolean(will(`pets/${next.last}`)));
  }
  if (kind === "food") {
    if (!after || !same(Object.keys(next), ["day", "meals", "gifts"]) || !isOnList(id)) return false;
    const left = old ? Math.max(0, old.meals - (next.day - old.day)) : 0;
    return next.day === day && isCount(next.meals, 1) && isCount(next.gifts, 1)
      && next.meals <= left + 100 && (["dogs", "cats"].includes(id) || next.meals <= 100) && (id.length < 20 || next.meals >= left)
      && next.gifts <= (old?.gifts ?? 0) + 1;
  }
  if (kind === "names") {
    if (!after || !["waiting", "shown"].includes(id)) return false;
    if (staff) return true;
    if (id === "shown" || !same(Object.keys(next), ["list"]) || !Array.isArray(next.list)) return false;
    const had = old?.list ?? [];
    return isDeepStrictEqual(next.list.slice(0, had.length), had) && (next.list.length === had.length
      || (next.list.length === had.length + 1 && next.list.length <= 100 && isNewName(next.list.at(-1))));
  }
  if (kind === "reports") {
    if (!after) return staff;
    return Boolean(was(`pets/${id}`)) && same(Object.keys(next), ["times"]) && next.times === (old?.times ?? 0) + 1;
  }
  return false;
}

// Only some fields of a record. A path such as fix.name means the name inside fix.
function pick(fields, paths) {
  const picked = {};
  for (const path of paths) {
    const [name, inside] = path.split(".");
    if (!fields[name]) continue;
    if (!inside) picked[name] = fields[name];
    else {
      picked[name] ??= { mapValue: { fields: {} } };
      Object.assign(picked[name].mapValue.fields, pick(fields[name].mapValue.fields, [inside]));
    }
  }
  return picked;
}

export function startStore({ port = 0, web = WEB, real = false, zeros = 4, emulator } = {}) {
  const documents = new Map(); // by path, such as pets/abc
  let clock = 0;
  const stamp = () => new Date(Date.now() + clock++).toISOString();
  const refuse = (status, message) => Object.assign(new Error(message), { status });
  const short = (name) => name.split("/documents/")[1];

  // What an account may do. The main sign-in may do everything that staff may, and change the staff list.
  function rightsOf(account) {
    const main = account?.email === settings.staff;
    return { main, staff: main || documents.get(`staff/${account?.uid}`)?.fields.on?.booleanValue === true };
  }

  function readOne(path, { main, staff }, paths) {
    const [kind] = path.split("/");
    const names = path === "names/shown" || (staff && path === "names/waiting");
    if (!{ pets: true, counts: true, food: true, names, reports: staff, staff: main }[kind]) throw refuse(403, "Hidden");
    const document = documents.get(path);
    return document && { ...document, fields: paths ? pick(document.fields, paths) : document.fields };
  }

  function runQuery({ from: [{ collectionId: kind }], where, select, limit = Infinity, startAt }, rights) {
    const wanted = where?.fieldFilter;
    const asksShown = kind === "pets" && wanted?.field.fieldPath === "shown" && wanted.value.booleanValue === true;
    if (!{ pets: rights.staff || asksShown, reports: rights.staff, staff: rights.main }[kind]) throw refuse(403, "Rules are not filters");
    const last = startAt && short(startAt.values[0].referenceValue);
    const found = [...documents.keys()].filter((path) => path.startsWith(`${kind}/`) && (!last || path > last)).sort()
      .filter((path) => !wanted || JSON.stringify(documents.get(path).fields[wanted.field.fieldPath]) === JSON.stringify(wanted.value))
      .slice(0, limit);
    if (!found.length) return [{ readTime: stamp() }];
    return found.map((path) => ({ document: readOne(path, rights, select?.fields.map(({ fieldPath }) => fieldPath)) }));
  }

  // The record as a write leaves it, or null if it is deleted.
  function written({ delete: gone, update, updateMask, transform }, before) {
    if (gone) return null;
    const { name = transform?.document, fields = {} } = update ?? {};
    const result = { ...(updateMask || transform ? before?.fields : {}), ...fields };
    for (const path of updateMask?.fieldPaths ?? []) if (!(path in fields)) delete result[path];
    for (const { fieldPath, increment, appendMissingElements: added } of transform?.fieldTransforms ?? []) {
      const had = result[fieldPath];
      if (increment) result[fieldPath] = { integerValue: String(Number(had?.integerValue ?? 0) + Number(increment.integerValue)) };
      if (!added) continue;
      const values = [...had?.arrayValue?.values ?? []];
      for (const value of added.values) if (!values.some((other) => isDeepStrictEqual(other, value))) values.push(value);
      result[fieldPath] = { arrayValue: { values } };
    }
    for (const [key, value] of Object.entries(result)) if (value.arrayValue?.values?.length === 0) result[key] = { arrayValue: {} }; // as Firestore does
    return { name, fields: result, createTime: before?.createTime ?? stamp(), updateTime: stamp() };
  }

  const pathOf = (write) => short(write.delete ?? write.transform?.document ?? write.update.name);

  // Firebase looks at the rules first, and only then whether somebody has changed the records meanwhile. The rules may
  // take 1,000 steps for a request. Google doesn't say whether each write in it may take that many, so here all share them.
  // In the emulator, a deletion took at most 37 steps and every other write at most 333.
  // It also allows only 20 looks at other records in a request, and staff need one for each write, at the staff list.
  function commit({ writes }, { main, staff }) {
    if (writes.reduce((steps, write) => steps + (write.delete ? 37 : 333), 0) > 1000) throw refuse(403, "Too much in one request");
    if (staff && !main && writes.length > 20) throw refuse(403, "Too many looks at the staff list");
    const was = (path) => documents.get(path);
    const changed = new Map(writes.map((write) => [pathOf(write), written(write, was(pathOf(write)))]));
    const will = (path) => (changed.has(path) ? changed.get(path) : was(path));
    for (const write of writes) {
      const path = pathOf(write);
      const [kind, id] = path.split("/");
      const { exists } = write.currentDocument ?? {}; // says which rule counts, the one for new records or for changes
      const before = exists === false ? undefined : was(path);
      const may = exists && !before && kind === "pets" ? staff
        : allowed({ kind, id, before, after: changed.get(path), main, staff, was, will, zeros });
      if (!may) throw refuse(403, `Against the rules: ${path}`);
    }
    for (const write of writes) {
      const before = was(pathOf(write));
      const { exists, updateTime } = write.currentDocument ?? {};
      if (exists && !before) throw refuse(404, "Missing");
      if (exists === false && before) throw refuse(409, "Already there");
      if (updateTime && before?.updateTime !== updateTime) throw refuse(400, "Changed meanwhile");
    }
    for (const [path, after] of changed) after ? documents.set(path, after) : documents.delete(path);
    return { writeResults: writes.map((write) => ({ updateTime: changed.get(pathOf(write))?.updateTime })), commitTime: stamp() };
  }

  function answer(path, body, rights, paths) {
    if (path === ":runQuery") return runQuery(body.structuredQuery, rights);
    if (path === ":commit") return commit(body, rights);
    if (path === ":batchGet") {
      return body.documents.map((name) => {
        const found = readOne(short(name), rights, body.mask?.fieldPaths);
        return found ? { found } : { missing: name };
      });
    }
    if (!path.slice(1).includes("/")) throw refuse(403, "No full lists");
    const document = readOne(path.slice(1), rights, paths.length ? paths : undefined);
    if (!document) throw refuse(404, "Missing");
    return document;
  }

  const settings = JSON.parse(readFileSync(join(web, "store.json")));

  // Accounts as Firebase keeps them. Anyone can make one.
  const accounts = new Map([[settings.staff, { uid: "main", email: settings.staff, password: PASSWORD }]]); // by e-mail address
  const passes = new Map(); // from a pass to its account
  function login(action, { email = "", password = "" }) {
    if (!/^\S+@\S+$/.test(email)) throw refuse(400, "INVALID_EMAIL");
    if (action === "accounts:sendOobCode") return { email }; // whether there is an account or not
    if (action === "accounts:signUp") {
      if (accounts.has(email)) throw refuse(400, "EMAIL_EXISTS");
      if (password.length < 6) throw refuse(400, "WEAK_PASSWORD : Password should be at least 6 characters");
      accounts.set(email, { uid: randomUUID().replaceAll("-", ""), email, password });
    } else if (action !== "accounts:signInWithPassword") throw refuse(404, "Missing");
    const account = accounts.get(email);
    if (account?.password !== password) throw refuse(400, "INVALID_LOGIN_CREDENTIALS");
    const idToken = randomUUID();
    passes.set(idToken, account);
    return { idToken, localId: account.uid, email };
  }

  const ask = (path, pass, body, method = body ? "POST" : "GET") => plainFetch(`http://${emulator}${path}`, {
    method, body: body && JSON.stringify(body), headers: { "Content-Type": "application/json", ...(pass && { Authorization: `Bearer ${pass}` }) },
  });

  // Puts records on the list, or empties it, without asking the rules. For tests.
  async function fill(records) {
    const updates = Object.entries(records).map(([path, fields]) => ({ name: `projects/local/databases/(default)/documents/${path}`, fields }));
    if (!emulator) {
      const time = stamp();
      for (const update of updates) documents.set(short(update.name), { ...update, createTime: time, updateTime: time });
      return;
    }
    while (updates.length) {
      const writes = updates.splice(0, 500).map((update) => ({ update }));
      const { ok } = await ask("/v1/projects/local/databases/(default)/documents:commit", "owner", { writes });
      if (!ok) throw new Error("The emulator didn't take the records");
    }
  }
  async function empty() {
    documents.clear();
    if (emulator) await ask("/emulator/v1/projects/local/databases/(default)/documents", "owner", null, "DELETE");
  }

  const server = createServer(async (request, response) => {
    const { pathname, searchParams } = new URL(request.url, "http://localhost");
    const send = (status, value) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      response.end(JSON.stringify(value));
    };
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    if (pathname === "/store.json" && !real) {
      return send(200, { ...settings, project: "local", key: "local", list: "/v1/", login: "/login/", zeros });
    }
    const [, path] = decodeURIComponent(pathname).split("/v1/projects/local/databases/(default)/documents");
    const account = passes.get(request.headers.authorization?.replace("Bearer ", ""));
    if (path !== undefined && emulator) {
      const checked = await ask(request.url, account && token({ sub: account.uid, email: account.email }), body);
      return send(checked.status, await checked.json());
    }
    try {
      if (pathname.startsWith("/login/")) return send(200, login(pathname.slice("/login/".length), body));
      if (path !== undefined) return send(200, answer(path, body, rightsOf(account), searchParams.getAll("mask.fieldPaths")));
    } catch (error) {
      return send(error.status ?? 500, { error: { message: error.message } });
    }
    const file = normalize(join(web, pathname === "/" ? "index.html" : decodeURIComponent(pathname)));
    if (!file.startsWith(normalize(web)) || !existsSync(file) || statSync(file).isDirectory()) return send(404, {});
    response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
    if (pathname === "/review.html" && !real) { // the real site has another password, so this one says its own
      return response.end(readFileSync(file, "utf8").replace("<h2>Staff sign-in</h2>",
        `$&\n      <p>This is a test copy. Type <strong>${PASSWORD}</strong> as the password, and leave the e-mail empty. No e-mails are sent from here.</p>`));
    }
    createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({
    url: `http://localhost:${server.address().port}/`, documents, fill, empty, close: () => server.close(),
  })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const real = process.argv[3] === "real";
  const { url } = await startStore({ port: Number(process.argv[2] ?? 5173), real });
  console.log(`The site is on ${url} and uses ${real ? "the real list" : "a stand-in for the list"}.`);
}
