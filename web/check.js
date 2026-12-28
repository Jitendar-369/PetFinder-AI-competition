// check.html: a rescuer fills in a pet, sees how long it may wait and what to improve, and sends it to donors.
import { afterWaiting } from "./browse-core.js";
import { buildChecklist } from "./checklist.js";
import { $, load, make } from "./dom.js";
import { today } from "./food-core.js";
import { predictRisk, textFeatures, toValues } from "./model.js";
import { callName, encodeLink, packListing, plural, shorten } from "./pet-core.js";
import { describe, DOWNLOAD_MB, modelReady, readPixels, scoreFrom } from "./photo.js";
import { sendPet } from "./store.js";
import { packLook } from "./twin-core.js";

const form = $("form");
const field = (name) => form.elements[name];
const DRAFT = "pet-draft";
const MAX_AGE_MONTHS = 255; // oldest animal in the training data
const COMMON_BREEDS = 5;
const [LONG_SIDE, PHOTO_BYTES] = [640, 60000]; // of the photo that donors see
const DAY = 86400000;

let model;
let site;
let photoModel;
let checked; // the animal in the result
let turn = 0; // goes up when the form changes, so a slow photo can't overwrite a newer result
const looks = new WeakMap(); // what the photo model said about each file

const options = (items) => items.map((item) => new Option(item.name, item.id));

function fillBreeds() {
  const breeds = site.breeds.filter((b) => b.type === Number(field("Type").value));
  const common = [...breeds].sort((a, b) => b.n - a.n).slice(0, COMMON_BREEDS);
  for (const name of ["Breed1", "Breed2"]) {
    const group = (label, items) => make("optgroup", { label }, ...options(items));
    field(name).replaceChildren(
      ...(name === "Breed2" ? [new Option("None", 0)] : []),
      group("Most common", common),
      group("All others", breeds.filter((b) => !common.includes(b))),
    );
    field(name).selectedIndex = 0;
  }
}

function fillSelects() {
  fillBreeds();
  field("Color1").replaceChildren(...options(site.colors));
  for (const name of ["Color2", "Color3"]) {
    field(name).replaceChildren(new Option("None", 0), ...options(site.colors));
  }
  field("State").replaceChildren(...options(site.states));
  field("State").value = site.states.find((s) => s.name === "Selangor").id;
}

const firstPhoto = () => [...$("files").files].find((file) => file.type.startsWith("image/"));

function showThumbs() {
  const images = [...$("files").files].filter((file) => file.type.startsWith("image/"));
  $("thumbs").replaceChildren(...images.slice(0, 12).map((file) => {
    const src = URL.createObjectURL(file);
    return make("img", { alt: "", src, onload: () => URL.revokeObjectURL(src) });
  }));
  $("thumbs").hidden = !images.length;
  return images.length;
}

// A smaller copy for donors, as base64. Drawing it again also drops hidden data such as the place it was taken.
const copies = new WeakMap();
function smallPhoto(file) {
  if (!copies.has(file)) copies.set(file, makeCopy(file));
  return copies.get(file);
}

async function makeCopy(file) {
  const bitmap = await createImageBitmap(file);
  for (let size = LONG_SIDE; ; size *= 0.8) {
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
    const canvas = make("canvas", { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.65, 0.5]) {
      const [, base64] = canvas.toDataURL("image/jpeg", quality).split(",");
      if (base64.length * 0.75 <= PHOTO_BYTES) return base64;
    }
  }
}

// The form survives a reload and the Back button, with the first photo. It stays in this tab.
async function keepDraft() {
  if (!site) return; // while the page still loads, typing must not replace the saved form
  const values = [...form.elements].filter(({ name, type }) => name && type !== "radio").map(({ name, value }) => [name, value]);
  const file = firstPhoto();
  try {
    const photo = file && await smallPhoto(file).catch(() => null);
    sessionStorage.setItem(DRAFT, JSON.stringify({ values: [["Type", field("Type").value], ...values], photo }));
  } catch (error) {
    console.warn("The form won't survive a reload.", error);
  }
}

function setValues(values) {
  for (const [name, value] of values) {
    if (!field(name)) continue;
    field(name).value = value;
    if (name === "Type") fillBreeds();
  }
}

function openDraft() {
  try {
    const { values, photo } = JSON.parse(sessionStorage.getItem(DRAFT)) ?? {};
    if (!values) return;
    setValues(values);
    if (!photo) return;
    const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob(photo), (c) => c.charCodeAt(0))], "photo.jpg", { type: "image/jpeg" }));
    $("files").files = files.files;
    showThumbs();
  } catch (error) {
    console.warn("Couldn't bring back the form.", error);
  }
}

// Returns [field name, message] for the first problem, or null.
function findProblem() {
  const numbers = [
    ["AgeValue", "Age"], ["Quantity", "Animals in this listing"], ["PhotoAmt", "Photos in the listing"],
    ["VideoAmt", "Videos in the listing"], ["Fee", "Adoption fee"],
  ];
  for (const [name, label] of numbers) {
    const input = field(name);
    if (input.validity.valid) continue;
    const range = input.max ? `from ${input.min} to ${input.max}` : `of ${input.min} or more`;
    return [name, `${label} needs a whole number ${range}.`];
  }
  if (Number(field("AgeValue").value) * Number(field("AgeUnit").value) > MAX_AGE_MONTHS) {
    return ["AgeValue", "Age must be 21 years or less. Check whether you meant months."];
  }
  if (!field("Since").validity.valid || sinceDay() > today()) {
    return ["Since", "\"Waiting for a home since\" needs a day in the past."];
  }
  if (field("Gender").value === "3" && Number(field("Quantity").value) === 1) {
    return ["Gender", "Mixed group needs more than one animal. Change the sex or the number of animals."];
  }
  return null;
}

const dateValue = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const sinceDay = () => (field("Since").value ? Date.parse(field("Since").value) / DAY : today());

function readAnimal() {
  const animal = textFeatures(field("Name").value, field("Description").value);
  for (const name of model.features) {
    if (!(name in animal) && name !== "Age") animal[name] = Number(field(name).value);
  }
  animal.Age = Number(field("AgeValue").value) * Number(field("AgeUnit").value);
  return animal;
}

const who = () => callName({ name: field("Name").value.trim(), animal: checked });

function show(animal, firstDay) {
  const waited = today() - sinceDay();
  const risk = afterWaiting(firstDay, waited, site.order.left);
  const count = Math.round(risk * 100);
  const [low, high] = site.bands;
  $("band").textContent = risk === 1 ? "Already a long wait"
    : risk >= high ? "Will probably wait long" : risk >= low ? "Could wait long" : "Will probably find a home soon";
  $("reading").textContent = risk === 1
    ? `Most adoptions happen in the first 90 days. This pet has waited ${plural(waited, "day")}, so it goes to the front of the line for food.`
    : `Of 100 similar listings${waited ? ` still open after ${plural(waited, "day")}` : ""}, about ${count} would wait more than 100 days. For all new listings it is ${Math.round(site.average * 100)}.`;
  $("dots").hidden = risk === 1;
  $("dots").setAttribute("aria-label", `${count} of 100 dots filled`);
  $("dots").replaceChildren(...Array.from({ length: 100 }, (_, i) => make("i", { className: i < count ? "on" : "" })));

  const breed = site.breeds.find((b) => b.id === animal.Breed1);
  $("rare").hidden = !breed.few;
  $("rare").textContent = `The past data has few listings for ${breed.name}, so this guess is less certain.`;

  $("checklist").replaceChildren(...buildChecklist(animal, site.rates).map((item) =>
    make("li", { className: item.done ? "done" : "todo" },
      make("span", { className: "state", textContent: item.done ? "Done" : "Improve" }),
      make("div", {}, make("strong", { textContent: item.title }), item.detail ? make("p", { textContent: item.detail }) : ""))));

  checked = animal;
  $("send-title").textContent = `3. Let donors feed ${who()}`;
  $("send-text").textContent = `Donors see the details above${firstPhoto() ? " and the first photo" : ". A photo helps them most, and you can still add one"}. A person looks at each new pet first.`;
  $("send-button").textContent = "Send to donors";
  $("send-error").hidden = true;
  $("alone").hidden = true;
  $("empty").hidden = true;
  $("filled").hidden = false;
  $("stale").hidden = true;
  $("send").hidden = false;
}

function photoNote(text) {
  $("photo-note").textContent = text;
  $("photo-note").hidden = !text;
}

// Shows the guess from the details first, then again once the photo has been read.
async function addPhoto(animal, file, before) {
  const mine = ++turn;
  photoNote(modelReady() ? "Looking at the photo…" : `Looking at the photo. The first time downloads about ${DOWNLOAD_MB} MB…`);
  await new Promise((resolve) => setTimeout(resolve, 50)); // lets the page draw first
  let note;
  try {
    photoModel ??= await load("photo-trees.json");
    if (!looks.has(file)) looks.set(file, await describe(await readPixels(file)));
    if (mine !== turn) return;
    const PhotoScore = scoreFrom(looks.get(file), photoModel.photo);
    show(animal, predictRisk(photoModel, toValues(photoModel, { ...animal, PhotoScore })));
    const waited = today() - sinceDay();
    note = `This includes the first photo. From the details alone, it would be ${Math.round(afterWaiting(before, waited, site.order.left) * 100)}.`;
  } catch (error) {
    console.error(error);
    if (mine !== turn) return;
    note = "The photo couldn't be read, so this uses only the details.";
  }
  photoNote(note);
}

function clearError() {
  $("error").hidden = true;
  form.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!model) return;
  clearError();
  const problem = findProblem();
  if (problem) {
    const [name, message] = problem;
    $("error").textContent = message;
    $("error").hidden = false;
    if ($("more").contains(field(name))) $("more").open = true;
    field(name).setAttribute("aria-invalid", "true");
    field(name).focus();
    return;
  }
  const animal = readAnimal();
  const risk = predictRisk(model, toValues(model, animal));
  keepDraft(); // the made-up example fires no input event
  turn += 1;
  photoNote("");
  show(animal, risk);
  if (firstPhoto() && $("look").checked) addPhoto(animal, firstPhoto(), risk);
  $("result").focus({ preventScroll: true });
  if (matchMedia("(max-width: 899px)").matches) $("result").scrollIntoView();
});

form.addEventListener("input", (event) => {
  turn += 1;
  if ($("photo-note").textContent.startsWith("Looking")) photoNote("");
  if (event.target.name === "Type") fillBreeds();
  clearError();
  keepDraft();
  if (!$("filled").hidden) {
    $("stale").hidden = false;
    $("send").hidden = true;
  }
});

$("files").addEventListener("change", () => {
  field("PhotoAmt").value = showThumbs();
  keepDraft();
});

function sendProblem(text) {
  $("send-error").textContent = text;
  $("send-error").hidden = !text;
}

$("send").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!$("mine").checked) {
    sendProblem("Tick the box first, so that nobody sends someone else's pet.");
    $("mine").focus();
    return;
  }
  const file = firstPhoto();
  let photo = "";
  try {
    if (file) photo = await smallPhoto(file);
  } catch (error) {
    console.error(error);
    sendProblem("That photo couldn't be opened. Choose a JPG or PNG, or send the pet without a photo.");
    return;
  }
  sendProblem("");
  $("send-button").disabled = true;
  $("send-button").textContent = "Sending…";
  try {
    const id = await sendPet({
      listing: packListing(model.features, checked),
      name: checked.HasName ? field("Name").value.trim() : "",
      story: shorten(field("Description").value),
      since: sinceDay(),
      photo,
      look: looks.has(file) ? packLook(looks.get(file)) : "",
    });
    sessionStorage.removeItem(DRAFT);
    location.href = `feed.html#pet=${id}`;
  } catch (error) {
    console.error(error);
    sendProblem("The list couldn't be reached, so donors can't see this pet yet. Try again in a moment. You can also make a page that works only through its link.");
    $("alone").hidden = false;
    $("send-button").textContent = "Try again";
    $("send-button").disabled = false;
  }
});

$("alone").addEventListener("click", () => {
  location.href = `feed.html${encodeLink(model.features, checked, field("Name").value, field("Description").value, sinceDay())}`;
});

$("sample").addEventListener("click", () => {
  if (!site) return;
  form.reset();
  showThumbs();
  fillSelects();
  setValues(Object.entries({
    Name: "Kopi", AgeValue: 2, AgeUnit: 12, Gender: 1, Color1: 2, Color2: 7,
    Vaccinated: 1, Dewormed: 1, Sterilized: 3, PhotoAmt: 1,
    Since: dateValue(today() - 23),
    Description: "Friendly brown dog found near a market. Good with people. Looking for a home.",
  }));
  form.requestSubmit();
});

$("look").checked = !navigator.connection?.saveData;
$("look-hint").textContent = `Downloads about ${DOWNLOAD_MB} MB the first time. It runs in your browser.`;

try {
  [model, site] = await Promise.all([load("model.json"), load("site-data.json")]);
  fillSelects();
  field("Since").max = dateValue(today());
  openDraft();
  $("submit").textContent = "See how long it may wait";
  $("submit").disabled = false;
} catch (error) {
  console.error(error);
  $("submit").textContent = "Unavailable";
  $("error").textContent = "The page couldn't load. Check your connection and reload it.";
  $("error").hidden = false;
}
