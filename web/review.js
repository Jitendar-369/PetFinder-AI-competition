// review.html: staff look at each new pet before donors see it. Visitors can try the check with made-up pets.
import { findReuse, PHOTO_LIMIT, photoBits, photoDistance, textGrams } from "./abuse.js";
import { closeStaff, openStaff } from "./colleagues.js";
import { $, load, make } from "./dom.js";
import { closeNames, openNames, waitingNames } from "./donors.js";
import { drawing } from "./drawing.js";
import { dateText, today } from "./food-core.js";
import { REASONS } from "./mine-core.js";
import { callName, factsText, packListing, plural, readPet, speciesOf, upperFirst } from "./pet-core.js";
import { whenNear } from "./picture.js";
import { alarmsOf, changesOf, detailsOf, fromPrint, groupOf, isNew, statusOf, toPrint } from "./review-core.js";
import { askNewPassword, clearReports, readAllPets, removePets, sendBack, showPet, signIn } from "./staff.js";
import { readPhoto } from "./store.js";
import { lookShowsPet } from "./twin-core.js";

const LONG_SIDE = 1024;
const JPEG = "data:image/jpeg;base64,/9j/"; // the site sends only these. Other kinds can move, or open in some browsers only
const FLOOD = 10; // from this many pets to check, staff can delete several at once
const MOST_NAMED = 3; // of the pets with the same photo or a similar story
const LISTS = { check: "pages", listed: "listed", rest: "rest" };

let model;
let site;
let matching; // tells a photo of a cat or dog from others
let token = null; // from the sign-in, or null for the made-up pets
let entries = []; // one per pet, from toEntry
let sure = false; // whether the next click deletes the ticked pets

async function readBits(src) {
  if (!src.startsWith(JPEG)) throw new Error("Not a JPEG");
  const image = make("img", { src });
  await image.decode();
  const scale = Math.min(1, LONG_SIDE / Math.max(image.width, image.height));
  const canvas = make("canvas", {
    width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)),
  });
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return photoBits(data, width, height);
}

// pet is the record on the list. page has the details that staff look at, or null if they can't be read. photo is
// undefined until it has loaded, and null if there is none. bits has the fingerprints of the photo that staff saw before
// and of this one.
function setPet(entry, pet) {
  const details = detailsOf(pet);
  const page = readPet(details, model.features, site);
  const seesPet = !details.look || !matching || lookShowsPet(details.look, matching);
  return Object.assign(entry, {
    pet, page, corrects: details !== pet, photo: undefined, trouble: "", findings: [],
    bits: pet.print ? [fromPrint(pet.print)] : [], grams: textGrams(details.story ?? ""), alarms: alarmsOf(pet, page, seesPet),
  });
}

const toEntry = (pet) => setPet({ card: make("li", { tabIndex: -1 }), ticked: false }, pet);
const nameOf = ({ page }) => (page ? callName(page) : "a damaged entry");
const countNew = (list) => list.filter(({ pet }) => isNew(pet)).length;

async function openPhoto(entry) {
  const { pet, corrects, bits } = entry;
  try {
    entry.photo = pet.photo ?? await readPhoto(pet.id, corrects ? "fix.photo" : "photo");
  } catch (error) {
    console.error(error);
    entry.trouble = "The photo couldn't load. Load the list again.";
  }
  if (entry.photo) {
    bits.push(await readBits(entry.photo).catch(() => {
      entry.trouble = "This isn't a photo that every browser can open.";
      return null;
    }));
  }
  entry.findings = findReuse(entry, entries);
  fill(entry);
  for (const { kind, other } of entry.findings) { // the other one may have been compared before this photo was there
    if (kind !== "photo" || other.photo === undefined) continue;
    other.findings = findReuse(other, entries);
    fill(other);
  }
}

// The photos of pets to check are all compared right away. The others wait until their card comes near the screen.
const open = (entry) => (groupOf(entry.pet) === "check" ? openPhoto(entry) : whenNear(entry.card, () => openPhoto(entry)));

// Does a step on the list, and then shows it on this page. Without change, the pet is gone. The made-up pets are only here.
async function act(entry, job, change) {
  for (const control of entry.card.querySelectorAll("button, select, input")) control.disabled = true;
  try {
    const version = token && await job({ token, waiting: countNew(entries.filter((other) => other !== entry)) });
    if (change) open(setPet(entry, { ...entry.pet, ...change, ...(version && { version }) }));
    else entries = entries.filter((other) => other !== entry);
    tell("");
  } catch (error) {
    await explain(error);
  }
  arrange();
}

async function explain(error) {
  console.error(error);
  if ([401, 403].includes(error.status)) signInAgain(error);
  else if ([400, 404].includes(error.status)) {
    await openList().catch(() => {});
    tell("This pet has changed since you opened the list, so nothing was saved. Here is the new list.");
  } else tell("The list couldn't be reached. Try again in a moment.");
}

function makeButton(className, textContent, job) {
  const button = make("button", { type: "button", className, textContent });
  button.addEventListener("click", job);
  return button;
}

function buttonsFor(entry) {
  const { pet, page, corrects, photo, trouble, bits } = entry;
  const buttons = [];
  if (pet.check && page) {
    const show = makeButton("main", corrects && pet.shown ? "Show the new details" : "Show to donors", () => {
      const { listing, name, story, since, look } = detailsOf(pet);
      const details = { ...(corrects && { listing, name, story, since, look }), print: toPrint(photo && bits.at(-1)) };
      act(entry, (pass) => showPet(pet, { ...details, ...(corrects && { photo: photo?.split(",")[1] ?? "" }) }, pass),
        { ...details, shown: true, check: false, fix: undefined, why: undefined });
    });
    show.disabled = photo === undefined || Boolean(trouble); // nobody shows a photo that they haven't seen
    buttons.push(show);
  } else if (pet.reported) {
    buttons.push(makeButton("main", "It's fine", () => act(entry, (pass) => clearReports(pet.id, pass), { reported: 0 })));
  }
  let certain = false;
  const remove = makeButton("second", "Delete", () => {
    if (certain) return act(entry, (pass) => removePets([pet.id], pass));
    certain = true;
    remove.textContent = `Yes, delete ${nameOf(entry)}`;
  });
  return make("div", { className: "buttons" }, ...buttons, remove);
}

// The rescuer reads the reason, and can send a correction.
function backFor(entry) {
  const { pet, corrects } = entry;
  const stays = Boolean(pet.shown && corrects); // donors then keep the old details
  const why = make("select", { ariaLabel: `Why ${nameOf(entry)} goes back to its rescuer` }, new Option("Send it back, because…", ""),
    ...Object.entries(REASONS).map(([key, text]) => new Option(text, key)));
  const back = makeButton("second", "Send back", () =>
    act(entry, (pass) => sendBack(pet, { why: why.value, stays }, pass), { why: why.value, shown: stays, check: false }));
  back.disabled = true;
  why.addEventListener("change", () => { back.disabled = !why.value; });
  return make("div", { className: "back" }, why, back);
}

const jumpTo = (other) => makeButton("quiet", nameOf(other), () => {
  const part = other.card.closest("details");
  if (part) part.open = true;
  other.card.scrollIntoView({ block: "center" });
  other.card.focus({ preventScroll: true });
});

// The other pets of one kind of finding, with buttons that lead to them.
function describe(findings, kind, before, after) {
  const found = findings.filter((finding) => finding.kind === kind && entries.includes(finding.other));
  if (!found.length) return [];
  const others = found.slice(0, MOST_NAMED).flatMap(({ other, overlap }, i) =>
    [i ? ", " : "", jumpTo(other), ` (number ${other.number}${overlap ? `, ${Math.round(overlap * 100)}% overlap` : ""})`]);
  const more = found.length - MOST_NAMED;
  return [make("li", {}, before, ...others, more > 0 ? ` and ${more} more` : "", after)];
}

function notesFor({ pet, corrects, photo, trouble, bits, findings, alarms }) {
  const [before, now] = [bits.at(-2), bits.at(-1)];
  const texts = [
    changesOf(pet, model.features),
    corrects && before && now && (photoDistance(before, now) <= PHOTO_LIMIT ? "The photo is the same as before." : "The photo is new."),
    ...alarms, photo === null && "No photo to compare.", photo && !now && !trouble && "The photo is too small or plain to compare.",
  ];
  return [
    ...describe(findings, "photo", "Same photo as ", "."),
    ...describe(findings, "text", "Story is similar to ", ". Could be a shared template."),
    ...texts.filter(Boolean).map((text) => make("li", { textContent: text })),
  ];
}

function verdictOf({ photo, trouble, findings }, notes) {
  if (trouble) return ["hold", trouble];
  if (photo === undefined) return ["look", "Loading the photo…"];
  if (findings.some(({ kind, other }) => kind === "photo" && entries.includes(other))) return ["hold", "Hold: photo used twice"];
  return notes.length ? ["look", "Look closer"] : ["clear", "No warnings"];
}

function factsOf({ pet, page }) {
  if (!page) return "These details can't be read.";
  const facts = page.animal.Quantity > 1 ? factsText(page) : `${upperFirst(speciesOf(page.animal))}, ${factsText(page)}`;
  const waited = page.waited ? `Waiting for ${plural(page.waited, "day")}` : "Just started waiting";
  return [facts, waited, `Sent on ${dateText(pet.sent)}`, statusOf(pet)].map((part) => `${part}.`).join(" ");
}

function fill(entry) {
  const { card, page, photo, trouble, pet, number } = entry;
  const notes = notesFor(entry);
  const [state, verdict] = verdictOf(entry, notes);
  const tick = make("input", { type: "checkbox", checked: entry.ticked });
  tick.addEventListener("change", () => {
    entry.ticked = tick.checked;
    countTicks();
  });
  card.replaceChildren(
    photo && !trouble ? make("img", { src: photo, alt: `Photo of ${nameOf(entry)}` })
      : make("div", { className: "no-photo", textContent: photo === null ? "No photo" : "" }),
    make("div", {},
      make("p", { className: `verdict ${state}`, textContent: verdict }),
      make("h3", { textContent: `${number}. ${upperFirst(nameOf(entry))}` }),
      make("p", { className: "note", textContent: factsOf(entry) }),
      page?.story ? make("p", { className: "tale", textContent: page.story }) : "",
      make("ul", {}, ...notes),
      buttonsFor(entry),
      page && (pet.check || pet.shown) ? backFor(entry) : "",
      make("label", { className: "check tick" }, tick, make("span", { textContent: "Tick to delete" }))));
}

// The heading, such as "2 pets and 1 name to check".
function summarize() {
  const pets = entries.filter(({ pet }) => groupOf(pet) === "check").length;
  const names = waitingNames();
  const parts = [pets && plural(pets, "pet"), names && plural(names, "name")].filter(Boolean);
  $("summary").textContent = token || entries.length ? `${parts.join(" and ") || "No pets"} to check` : "No pets to show yet";
}

// Puts every pet into its list: to check, on the list, and the rest.
function arrange() {
  let number = 0;
  for (const [group, list] of Object.entries(LISTS)) {
    const found = entries.filter(({ pet }) => groupOf(pet) === group);
    for (const entry of found) entry.number = ++number;
    $(list).replaceChildren(...found.map(({ card }) => card));
    if (group === "check") {
      $("flood").hidden = found.length < FLOOD;
      $(list).classList.toggle("ticks", found.length >= FLOOD);
    } else {
      $(`${list}-part`).hidden = !found.length;
      $(`${list}-count`).textContent = found.length;
    }
  }
  entries.forEach(fill);
  countTicks();
  summarize();
}

function showPets(pets) {
  entries = pets.map(toEntry);
  arrange();
  entries.forEach(open);
}

// The names of donors, for this sign-in or made-up ones.
const petName = (id) => entries.filter(({ pet }) => pet.id === id).map(nameOf)[0];
const showDonors = (madeUp) => openNames({ token, petName, signInAgain, changed: summarize }, madeUp);

async function openList() {
  const pets = await readAllPets(token);
  showPets(pets.sort((a, b) => a.arrived.localeCompare(b.arrived))); // the oldest first
  await showDonors();
}

// Many pets at once

const ticked = () => entries.filter((entry) => entry.ticked && groupOf(entry.pet) === "check");

function countTicks() {
  const count = ticked().length;
  sure = false;
  $("delete-ticked").disabled = !count;
  $("delete-ticked").textContent = count ? `Delete ${plural(count, "ticked pet")}` : "Delete the ticked pets";
  $("tick-all").textContent = count ? "Take all ticks off" : "Tick all";
}

$("tick-all").addEventListener("click", () => {
  const on = !ticked().length;
  for (const entry of entries) entry.ticked = on;
  for (const tick of document.querySelectorAll(".tick input")) tick.checked = on;
  countTicks();
});

$("delete-ticked").addEventListener("click", async () => {
  const gone = ticked();
  if (!sure) {
    sure = true;
    $("delete-ticked").textContent = `Yes, delete ${plural(gone.length, "pet")}`;
    return;
  }
  $("delete-ticked").disabled = true;
  try {
    const rest = entries.filter((entry) => !gone.includes(entry));
    if (token) await removePets(gone.map(({ pet }) => pet.id), { token, waiting: countNew(rest) });
    entries = rest;
    tell("");
  } catch (error) {
    await explain(error);
  }
  arrange();
});

// The door

function write(id, message) {
  $(id).textContent = message;
  $(id).hidden = !message;
}
const tell = (message) => write("problem", message);
const fail = (message) => write("enter-error", message);

const TRY_LATER = "Too many tries. Wait a few minutes, then try again.";
const typedEmail = () => $("email").value.trim().toLowerCase();

// Closes the list. Firebase answers 401 after an hour, and 403 when somebody has been taken off the staff list.
function signInAgain({ status }) {
  token = null;
  closeStaff();
  closeNames();
  showPets([]);
  $("signed-in").hidden = true;
  $("door").hidden = false;
  $("door").scrollIntoView();
  fail(status === 401 ? "Your sign-in has run out. Sign in again." : "This sign-in doesn't work any more. Ask the person with the main password.");
}

$("enter").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!model) return;
  $("enter-button").disabled = true;
  fail("");
  write("forgot-news", "");
  let pass;
  try {
    pass = await signIn($("password").value, typedEmail());
    matching ??= await load("twins/matching.json").catch(() => null);
    token = pass.token;
    await openList();
    $("password").value = "";
    $("door").hidden = true;
    $("signed-in").hidden = false;
    tell("");
    if (pass.main) openStaff(token, signInAgain);
  } catch (error) {
    console.error(error);
    token = null;
    if (pass && error.status === 403) fail("This sign-in can't open the list. Ask the person with the main password to add you.");
    else if (/^TOO_MANY/.test(error.reason)) fail(TRY_LATER);
    else if (error.status !== 400) fail("The list couldn't be reached. Try again in a moment.");
    else if (typedEmail()) fail("That e-mail or password isn't right.");
    else fail("That isn't the main password. If you have a sign-in of your own, type your e-mail too.");
  }
  $("enter-button").disabled = false;
});

$("forgot").addEventListener("click", async () => {
  const email = typedEmail();
  if (!email) return write("forgot-news", "Type your e-mail above first. The main password can only be changed in Firebase.");
  $("forgot").disabled = true;
  try {
    await askNewPassword(email);
    write("forgot-news", `If ${email} has a sign-in, an e-mail with a link for a new password is on its way. Look in the spam folder too.`);
  } catch (error) {
    console.error(error);
    write("forgot-news", /^INVALID_EMAIL/.test(error.reason) ? "That isn't an e-mail address."
      : /^(TOO_MANY|RESET_PASSWORD_EXCEED)/.test(error.reason) ? TRY_LATER : "The e-mail couldn't be sent. Try again in a moment.");
  }
  $("forgot").disabled = false;
});

$("leave").addEventListener("click", () => location.reload());

$("reload").addEventListener("click", async () => {
  $("reload").disabled = true;
  tell("");
  await openList().catch(explain);
  $("reload").disabled = false;
});

// Made-up dogs and donors, so nobody real appears in the demo.
$("batch").addEventListener("click", () => {
  token = null;
  fail("");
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
  showPets(pets.map(([name, details, text, waited, scene, options, quality = 0.9]) => {
    const animal = { ...base, ...details };
    return {
      name, story: text, since: today() - waited, listing: packListing(model.features, animal), home: false, shown: false,
      check: true, seen: today(), sent: today(), photo: drawing(animal, scene, options).toDataURL("image/jpeg", quality),
    };
  }));
  const gift = { day: today(), until: today() + 12 };
  showDonors({
    waiting: [{ ...gift, id: "a", name: "Liya", who: "biskut", fed: 9 }, { ...gift, id: "b", name: "John", who: "everyone", fed: 100 }],
    shown: [],
  });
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
