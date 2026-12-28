// Serves the site on this computer, with a stand-in for the shared list that follows the same rules as firestore.rules.
// Nothing reaches the real list, and everything is forgotten when it stops.
// Run: node tests/store-server.mjs 5173      The staff password here is "staff".
// With "real" at the end, the pages use the real list of web/store.json instead, and nothing is a stand-in.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = fileURLToPath(new URL("../web", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".png": "image/png", ".wasm": "application/wasm",
};
const DAY = 86400000;
const PASS = "local-staff-pass";
export const PASSWORD = "staff";

const plain = (fields = {}) => Object.fromEntries(Object.entries(fields).map(([key, value]) => {
  const [[type, inside]] = Object.entries(value);
  if (type === "integerValue") return [key, Number(inside)];
  return [key, type === "bytesValue" ? Buffer.from(inside, "base64") : inside];
}));
const isText = (value, longest) => typeof value === "string" && [...value].length <= longest;
const same = (list, names) => list.every((name) => names.includes(name));

// The three parts of firestore.rules, in JavaScript.
export function allowed({ kind, id, before, after, staff, now = Date.now() }) {
  const old = before && plain(before.fields);
  const next = after && plain(after.fields);
  const day = Math.floor((now + 8 * 3600000) / DAY);
  const changed = () => [...new Set([...Object.keys(old), ...Object.keys(next)])]
    .filter((key) => JSON.stringify(before.fields[key]) !== JSON.stringify(after.fields[key]));
  if (kind === "pets") {
    if (!after) return Boolean(before) && staff;
    if (!before) {
      return /^[a-z2-7]{20}$/.test(id) && Object.keys(next).length === 9
        && same(Object.keys(next), ["listing", "name", "story", "since", "photo", "look", "home", "shown", "lock"])
        && next.shown === false && next.home === false
        && isText(next.listing, 200) && /^[0-9]{1,5}(_[0-9]{1,5}){20}$/.test(next.listing)
        && isText(next.name, 80) && isText(next.story, 400)
        && Number.isInteger(next.since) && next.since >= 0 && next.since * DAY <= now + 8 * 3600000
        && Buffer.isBuffer(next.photo) && next.photo.length <= 80000
        && Buffer.isBuffer(next.look) && next.look.length <= 384
        && /^[0-9a-f]{64}$/.test(next.lock);
    }
    return (staff && same(changed(), ["shown"]))
      || (old.home === false && next.home === true && same(changed(), ["home", "key"])
        && isText(next.key, 32) && createHash("sha256").update(next.key).digest("hex") === old.lock);
  }
  if (kind === "food") {
    if (!after || !/^[a-z2-7]{2,20}$/.test(id) || !same(Object.keys(next), ["day", "meals", "gifts"])) return false;
    const shared = ["dogs", "cats"].includes(id);
    const left = old ? Math.max(0, old.meals - (next.day - old.day)) : 0;
    return next.day === day && [next.meals, next.gifts].every((n) => Number.isInteger(n) && n >= 1)
      && next.meals <= left + 100 && (shared || next.meals <= 100) && (id.length < 20 || next.meals >= left)
      && next.gifts <= (old?.gifts ?? 0) + 1;
  }
  return false;
}

export function startStore({ port = 0, web = WEB, real = false } = {}) {
  const documents = new Map(); // by path, such as pets/abc
  let clock = 0;
  const stamp = () => new Date(Date.now() + clock++).toISOString();
  const refuse = (status, message) => Object.assign(new Error(message), { status });
  const mayRead = (kind, document, staff) => kind === "food" || staff || document?.fields.shown.booleanValue === true;

  function answer(path, body, staff) {
    const short = (name) => name.split("/documents/")[1];
    if (path === ":runQuery") {
      const { from: [{ collectionId: kind }], where, select } = body.structuredQuery;
      const wanted = where?.fieldFilter;
      const found = [...documents].filter(([key]) => key.startsWith(`${kind}/`)).map(([, document]) => document)
        .filter(({ fields }) => !wanted || JSON.stringify(fields[wanted.field.fieldPath]) === JSON.stringify(wanted.value));
      const asksShown = wanted?.field.fieldPath === "shown" && wanted.value.booleanValue === true;
      if (!staff && !asksShown) throw refuse(403, "Rules are not filters");
      const only = ({ fields, ...rest }) => ({
        ...rest, fields: select ? Object.fromEntries(select.fields.map(({ fieldPath }) => [fieldPath, fields[fieldPath]])) : fields,
      });
      return found.length ? found.map((document) => ({ document: only(document) })) : [{ readTime: stamp() }];
    }
    if (path === ":batchGet") {
      return body.documents.map((name) => {
        const document = documents.get(short(name));
        if (document && !mayRead(short(name).split("/")[0], document, staff)) throw refuse(403, "Hidden");
        return document ? { found: document } : { missing: name };
      });
    }
    if (path === ":commit") {
      const changes = body.writes.map((write) => {
        const name = write.delete ?? write.update.name;
        const [kind, id] = short(name).split("/");
        const before = documents.get(short(name));
        const expect = write.currentDocument ?? {};
        if (expect.exists === true && !before) throw refuse(404, "Missing");
        if (expect.exists === false && before) throw refuse(409, "Already there");
        if (expect.updateTime && before?.updateTime !== expect.updateTime) throw refuse(400, "Changed meanwhile");
        const after = write.delete ? null : {
          name, fields: write.updateMask ? { ...before?.fields, ...write.update.fields } : write.update.fields,
          createTime: before?.createTime ?? stamp(), updateTime: stamp(),
        };
        if (!allowed({ kind, id, before, after, staff })) throw refuse(403, "Against the rules");
        return [short(name), after];
      });
      for (const [key, after] of changes) after ? documents.set(key, after) : documents.delete(key);
      return { writeResults: changes.map(() => ({})), commitTime: stamp() };
    }
    const [, kind, id] = path.split("/");
    if (!id) throw refuse(403, "No full lists");
    const document = documents.get(`${kind}/${id}`);
    if (document && !mayRead(kind, document, staff)) throw refuse(403, "Hidden");
    if (!document) throw refuse(404, "Missing");
    return document;
  }

  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const send = (status, value) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      response.end(JSON.stringify(value));
    };
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    if (pathname === "/store.json" && !real) {
      return send(200, { ...JSON.parse(readFileSync(join(web, "store.json"))), project: "local", key: "local", list: "/v1/", login: "/login/" });
    }
    if (pathname.startsWith("/login/")) {
      return body.password === PASSWORD ? send(200, { idToken: PASS }) : send(400, { error: { message: "INVALID_PASSWORD" } });
    }
    const [, path] = decodeURIComponent(pathname).split("/v1/projects/local/databases/(default)/documents");
    if (path !== undefined) {
      try {
        return send(200, answer(path, body, request.headers.authorization === `Bearer ${PASS}`));
      } catch (error) {
        return send(error.status ?? 500, { error: { message: error.message } });
      }
    }
    const file = normalize(join(web, pathname === "/" ? "index.html" : decodeURIComponent(pathname)));
    if (!file.startsWith(normalize(web)) || !existsSync(file) || statSync(file).isDirectory()) return send(404, {});
    response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
    createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({
    url: `http://localhost:${server.address().port}/`, documents, close: () => server.close(),
  })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const real = process.argv[3] === "real";
  const { url } = await startStore({ port: Number(process.argv[2] ?? 5173), real });
  console.log(`The site is on ${url} and uses ${real ? "the real list" : "a stand-in for the list"}.`);
}
