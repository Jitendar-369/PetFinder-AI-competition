import { findReuse, photoBits, textGrams } from "./abuse.js";
import { drawing } from "./drawing.js";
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

// Made-up dogs, so no real animal or listing appears in the demo.
const dog = (Color1, Color2, scene, options, quality = 0.9) => new Promise((resolve) =>
  drawing({ Type: 1, Quantity: 1, Color1, Color2 }, scene, options).toBlob(resolve, "image/jpeg", quality));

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
    ["Kopi", { Age: 24 }, story, await dog(2, 7, 2)], // as on browse.html
    ["Bintang", { Age: 18, State: sabah }, "Sweet brown boy who loves everyone he meets. Please help us pay for his food this month while he waits.",
      await dog(2, 7, 2, { light: 1.25 }, 0.5)],
    ["Milo", { Age: 9, State: sabah }, story.replace("main road", "market").replace("children", "other dogs"),
      await dog(5, 3, 0, { flip: true, at: [250, 235, 1.1] })],
    ["Suria", { Age: 36 }, "Retired guard dog, calm and house trained. Likes naps in the sun, boiled chicken and short evening walks.",
      await dog(1, 2, 1, { at: [430, 270, 0.85] })],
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
