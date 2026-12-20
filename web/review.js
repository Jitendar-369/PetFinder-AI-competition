import { findReuse, photoBits, textGrams } from "./abuse.js";
import { ageText, callName, decodeLink, encodeLink } from "./sponsor-core.js";

const $ = (id) => document.getElementById(id);
const LONG_SIDE = 1024;

let features;
let site;
let entries = [];

const load = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
};

const make = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

async function readPhoto(blob) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = make("canvas", {
    width: Math.max(1, Math.round(bitmap.width * scale)),
    height: Math.max(1, Math.round(bitmap.height * scale)),
  });
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { bits: photoBits(data, width, height), url: URL.createObjectURL(blob) };
}

// Returns an error message, or null when the page was added.
async function addPage(text, blob) {
  const at = text.indexOf("#");
  const hash = at < 0 ? "" : text.slice(at).trim();
  const page = decodeLink(hash, features, site);
  if (!page) return "That isn't a complete sponsor link. Copy it again from the sponsor page.";
  if (entries.some((e) => e.hash === hash)) return "That page is already in the list.";
  let photo = null;
  if (blob) {
    try {
      photo = await readPhoto(blob);
    } catch {
      return "That photo couldn't be opened. Try a JPG or PNG.";
    }
  }
  entries.push({
    hash, page, hasPhoto: Boolean(photo), bits: photo?.bits ?? null, url: photo?.url, grams: textGrams(page.story),
  });
  return null;
}

const label = (index) => `${index + 1}, ${callName(entries[index].page)}`;

function describe(finding) {
  switch (finding.kind) {
    case "photo": return `Same photo as page ${label(finding.other)}.`;
    case "text": return `Story is similar to page ${label(finding.other)} (${Math.round(finding.overlap * 100)}% overlap). Could be a shared template.`;
    case "no-photo": return "No photo to compare. Ask the rescuer for one.";
    default: return "The photo is too small or plain to compare. Ask for another.";
  }
}

function render() {
  const results = findReuse(entries);
  const held = results.filter((r) => r.some((f) => f.kind === "photo")).length;
  const total = `${entries.length} ${entries.length === 1 ? "page" : "pages"}`;
  $("summary").textContent = entries.length ? `${total}, ${held} to hold` : "No pages added yet";
  $("clear").hidden = !entries.length;
  $("pages").replaceChildren(...entries.map((entry, i) => {
    const findings = results[i];
    const [state, text] = findings.some((f) => f.kind === "photo")
      ? ["hold", "Hold: photo used twice"]
      : findings.length ? ["look", "Look closer"] : ["clear", "No reuse found"];
    const { animal, breed, state: place } = entry.page;
    const name = callName(entry.page);
    const picture = entry.url
      ? make("img", { src: entry.url, alt: `Photo for ${name}` })
      : make("div", { className: "no-photo", textContent: "No photo" });
    const list = make("ul", {}, ...(findings.length
      ? findings.map((f) => make("li", { textContent: describe(f) }))
      : [make("li", { textContent: "Next, confirm the rescuer and ask for a receipt." })]));
    const remove = make("button", { type: "button", className: "quiet", textContent: "Remove" });
    remove.setAttribute("aria-label", `Remove page ${label(i)}`);
    remove.addEventListener("click", () => {
      if (entry.url) URL.revokeObjectURL(entry.url);
      entries = entries.filter((e) => e !== entry);
      render();
    });
    return make("li", {}, picture, make("div", {},
      make("p", { className: `verdict ${state}`, textContent: text }),
      make("h3", { textContent: `${i + 1}. ${name[0].toUpperCase()}${name.slice(1)}` }),
      make("p", { className: "note", textContent: `${breed}, ${ageText(animal.Age)}, ${place}` }),
      list, remove));
  }));
}

function fail(message) {
  $("add-error").textContent = message ?? "";
  $("add-error").hidden = !message;
}

$("add").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("add-button").disabled = true;
  const problem = await addPage($("link").value, $("file").files[0]);
  $("add-button").disabled = false;
  fail(problem);
  if (!problem) {
    $("add").reset();
    render();
  }
  $("link").focus();
});

function clearAll() {
  entries.forEach((e) => e.url && URL.revokeObjectURL(e.url));
  entries = [];
}

$("clear").addEventListener("click", () => {
  clearAll();
  fail(null);
  render();
  $("link").focus();
});

// Made-up drawings, so no real animal or listing appears in the demo.
function drawing(body, background, side, { light = 1, indoors = false } = {}) {
  const canvas = make("canvas", { width: 640, height: 480 });
  const ctx = canvas.getContext("2d");
  ctx.filter = `brightness(${light})`;
  const sky = ctx.createLinearGradient(0, 0, 640 * side, 480);
  sky.addColorStop(0, background[0]);
  sky.addColorStop(1, background[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 640, 480);
  if (indoors) {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? background[0] : background[1];
      ctx.fillRect(i * 80, 0, 80, 330);
      ctx.fillRect(560 - i * 80, 330, 80, 150);
    }
  }
  const x = 320 + 110 * (side - 0.5);
  ctx.fillStyle = body;
  for (const [dx, dy, rx, ry] of [[0, 140, 130, 150], [0, -20, 95, 85], [-80, -90, 32, 60], [80, -90, 32, 60]]) {
    ctx.beginPath();
    ctx.ellipse(x + dx, 240 + dy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#14181c";
  for (const [dx, dy, r] of [[-34, -35, 10], [34, -35, 10], [0, 5, 14]]) {
    ctx.beginPath();
    ctx.arc(x + dx, 240 + dy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", light === 1 ? 0.9 : 0.5));
}

$("batch").addEventListener("click", async () => {
  if (!site) return;
  $("batch").disabled = true;
  clearAll();
  fail(null);
  $("add").reset();
  const base = {
    ...Object.fromEntries(features.map((f) => [f, 1])),
    Breed1: 307, Breed2: 0, State: site.states.find((s) => s.name === "Selangor").id, HasName: 1,
  };
  const sabah = site.states.find((s) => s.name === "Sabah").id;
  const story = "Found beside the main road with a hurt leg. Gentle with children and slowly learning to walk on a lead. Needs food and one more vet visit.";
  const pages = [
    ["Kopi", { Age: 24 }, story, await drawing("#7a4b25", ["#dfe9c8", "#86a36a"], 0.3)],
    ["Bintang", { Age: 18, State: sabah }, "Sweet brown boy who loves everyone he meets. Please help us pay for his food this month while he waits.",
      await drawing("#7a4b25", ["#dfe9c8", "#86a36a"], 0.3, { light: 1.25 })],
    ["Milo", { Age: 9, State: sabah }, story.replace("main road", "market").replace("children", "other dogs"),
      await drawing("#d8c3a0", ["#3c5878", "#b9cbe0"], 0.9)],
    ["Suria", { Age: 36 }, "Retired guard dog, calm and house trained. Likes naps in the sun, boiled chicken and short evening walks.",
      await drawing("#2e2b2a", ["#f0c9a0", "#a8613f"], 0.6, { indoors: true })],
  ];
  for (const [name, details, text, photo] of pages) {
    await addPage(encodeLink(features, { ...base, ...details }, name, text), photo);
  }
  render();
  $("batch").disabled = false;
});

try {
  const [model, data] = await Promise.all(["model.json", "site-data.json"].map(load));
  features = model.features;
  site = data;
  $("add-button").textContent = "Add to review";
  $("add-button").disabled = false;
} catch (error) {
  console.error(error);
  $("add-button").textContent = "Unavailable";
  fail("This page couldn't load. Check your connection and reload.");
}
