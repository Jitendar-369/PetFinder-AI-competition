// review.html: staff look at each new pet before donors see it. Visitors can try the check with made-up pets.
import { findReuse, hasContact, photoBits, textGrams } from "./abuse.js";
import { $, load, make } from "./dom.js";
import { drawing } from "./drawing.js";
import { dateText, today } from "./food-core.js";
import { callName, factsText, packListing, plural, readPet, upperFirst } from "./pet-core.js";
import { readAllPets, removePet, showPet, signIn } from "./store.js";
import { lookShowsPet } from "./twin-core.js";

const LONG_SIDE = 1024;

let model;
let site;
let matching; // tells a photo of a cat or dog from others
let pass = null; // from the sign-in, or null for the made-up pets
let entries = []; // { page, shown, alarms, hasPhoto, bits, grams }

async function readBits(src) {
  const image = make("img", { src });
  await new Promise((resolve, reject) => Object.assign(image, { onload: resolve, onerror: reject }));
  const scale = Math.min(1, LONG_SIDE / Math.max(image.width, image.height));
  const canvas = make("canvas", {
    width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)),
  });
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return photoBits(data, width, height);
}

// A pet that can't be read is still listed, so that staff can remove it.
async function toEntry({ id, photo, look, shown, home, sent, story = "", ...details }) {
  const page = readPet({ story, ...details }, model.features, site);
  const bits = photo ? await readBits(photo).catch(() => null) : null;
  const alarms = [
    hasContact(story) && "The story has a long number, a mail address or a link. Donors should pay only through the site.",
    look && matching && !lookShowsPet(look, matching) && "The AI sees no cat or dog in the photo.",
  ].filter(Boolean);
  return { id, page, photo, shown, home, sent, alarms, hasPhoto: Boolean(photo), bits, grams: textGrams(story) };
}

// A pet that found a home before its check doesn't need one any more.
const needsCheck = ({ shown, home }) => !shown && !home;

const nameAt = (i) => (entries[i].page ? callName(entries[i].page) : "a damaged entry");

function describe(finding) {
  switch (finding.kind) {
    case "photo": return `Same photo as number ${finding.other + 1}, ${nameAt(finding.other)}.`;
    case "text": return `Story is similar to number ${finding.other + 1}, ${nameAt(finding.other)} (${Math.round(finding.overlap * 100)}% overlap). Could be a shared template.`;
    case "no-photo": return "No photo to compare.";
    default: return "The photo is too small or plain to compare.";
  }
}

async function act(button, job) {
  button.disabled = true;
  try {
    await job();
  } catch (error) {
    console.error(error);
    fail([401, 403].includes(error.status) ? "Your sign-in has run out. Sign in again." : "The list couldn't be reached. Try again in a moment.");
    $("door").hidden = false;
  }
  render();
}

function buttonsFor(entry) {
  const name = entry.page ? callName(entry.page) : "this entry";
  const show = make("button", { type: "button", className: "main", textContent: "Show to donors" });
  show.addEventListener("click", () => act(show, async () => {
    if (pass) await showPet(entry.id, pass);
    entry.shown = true;
  }));
  const remove = make("button", { type: "button", className: "second", textContent: "Remove" });
  let sure = false;
  remove.addEventListener("click", () => {
    if (!sure) {
      sure = true;
      remove.textContent = `Yes, delete ${name}`;
      return;
    }
    act(remove, async () => {
      if (pass) await removePet(entry.id, pass);
      entries = entries.filter((each) => each !== entry);
    });
  });
  return make("div", { className: "buttons" }, ...(needsCheck(entry) && entry.page ? [show] : []), remove);
}

const factsOf = ({ page, shown, home, sent }) => (page ? [
  factsText(page), page.waited ? `Waiting for ${plural(page.waited, "day")}` : "New",
  sent && `Sent on ${dateText(today(Date.parse(sent)))}`, home ? "Found a home" : shown ? "Donors see it" : "Hidden from donors",
].filter(Boolean).map((part) => `${part}.`).join(" ") : "These details can't be read.");

function render() {
  const results = findReuse(entries);
  const waiting = entries.filter(needsCheck).length;
  const onList = entries.filter(({ shown, home }) => shown && !home).length;
  $("summary").textContent = entries.length
    ? `${waiting || "No"} ${waiting === 1 ? "pet" : "pets"} to check, ${onList} on the list`
    : "No pets to check";
  $("pages").replaceChildren(...entries.map((entry, i) => {
    const { page, photo, alarms } = entry;
    const notes = [...results[i].map(describe), ...alarms];
    const [state, text] = results[i].some(({ kind }) => kind === "photo") ? ["hold", "Hold: photo used twice"]
      : notes.length ? ["look", "Look closer"] : ["clear", "No warnings"];
    return make("li", {},
      photo ? make("img", { src: photo, alt: `Photo of ${nameAt(i)}` }) : make("div", { className: "no-photo", textContent: "No photo" }),
      make("div", {},
        make("p", { className: `verdict ${state}`, textContent: text }),
        make("h3", { textContent: `${i + 1}. ${upperFirst(nameAt(i))}` }),
        make("p", { className: "note", textContent: factsOf(entry) }),
        page?.story ? make("p", { className: "tale", textContent: page.story }) : "",
        make("ul", {}, ...notes.map((note) => make("li", { textContent: note }))),
        buttonsFor(entry)));
  }));
}

function fail(message) {
  $("enter-error").textContent = message ?? "";
  $("enter-error").hidden = !message;
}

$("enter").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!model) return;
  $("enter-button").disabled = true;
  fail(null);
  try {
    pass = await signIn($("password").value);
    matching ??= await load("twins/matching.json").catch(() => null);
    const pets = await readAllPets(pass);
    pets.sort((a, b) => needsCheck(b) - needsCheck(a) || a.sent.localeCompare(b.sent)); // new ones first, the oldest on top
    entries = await Promise.all(pets.map(toEntry));
    $("password").value = "";
    $("door").hidden = true;
    render();
  } catch (error) {
    console.error(error);
    fail(error.status === 400 ? "That password isn't right." : "The list couldn't be reached. Try again in a moment.");
  } finally {
    $("enter-button").disabled = false;
  }
});

// Made-up dogs, so no real animal or listing appears in the demo.
$("batch").addEventListener("click", async () => {
  $("batch").disabled = true;
  pass = null;
  fail(null);
  const base = {
    ...Object.fromEntries(model.features.map((f) => [f, 1])),
    Breed1: 307, Breed2: 0, State: site.states.find((s) => s.name === "Selangor").id, HasName: 1,
  };
  const sabah = site.states.find((s) => s.name === "Sabah").id;
  const story = "Found beside the main road with a hurt leg. Gentle with children and slowly learning to walk on a lead. Needs food while he gets better.";
  const pets = [
    ["Kopi", { Age: 24, Color1: 2, Color2: 7 }, story, 23, 2],
    ["Bintang", { Age: 18, State: sabah, Color1: 2, Color2: 7 }, "Sweet brown boy who loves everyone he meets. Please send the money for his food straight to my account, 123 456 7890.",
      4, 2, { light: 1.25 }, 0.5],
    ["Milo", { Age: 9, State: sabah, Color1: 5, Color2: 3 }, story.replace("main road", "market").replace("children", "other dogs"),
      12, 0, { flip: true, at: [250, 235, 1.1] }],
    ["Suria", { Age: 36, Color1: 1, Color2: 2 }, "Retired guard dog, calm and house trained. Likes naps in the sun, boiled chicken and short evening walks.",
      41, 1, { at: [430, 270, 0.85] }],
  ];
  entries = await Promise.all(pets.map(([name, details, text, waited, scene, options, quality = 0.9]) => {
    const animal = { ...base, ...details };
    return toEntry({
      name, story: text, since: today() - waited, listing: packListing(model.features, animal), shown: false,
      photo: drawing(animal, scene, options).toDataURL("image/jpeg", quality),
    });
  }));
  render();
  $("batch").disabled = false;
});

try {
  [model, site] = await Promise.all(["model.json", "site-data.json"].map(load));
  $("batch").textContent = "Load four made-up pets";
  $("batch").disabled = false;
} catch (error) {
  console.error(error);
  $("batch").textContent = "Unavailable";
  fail("This page couldn't load. Check your connection and reload it.");
}
