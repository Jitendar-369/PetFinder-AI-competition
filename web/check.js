// check.html: a rescuer fills in a pet, sees how long it may wait and what to improve, and sends it to donors.
// With #pet=<id>, the page corrects a pet that this device sent before.
import { afterWaiting } from "./browse-core.js";
import { buildChecklist } from "./checklist.js";
import { myPet } from "./device.js";
import { $, load, make } from "./dom.js";
import { today } from "./food-core.js";
import { stateOf } from "./mine-core.js";
import { predictRisk, toValues } from "./model.js";
import { callName, encodeLink, packListing, plural, readPet, shorten } from "./pet-core.js";
import {
  dateValue, field, fillBreeds, fillPet, fillSelects, findProblem, firstPhoto, keepDraft, openDraft, openPhotos, readAnimal,
  setValues, sinceDay, smallPhoto,
} from "./pet-form.js";
import { describe, DOWNLOAD_MB, modelReady, readPixels, scoreFrom } from "./photo.js";
import { correctPet, prepare, sendPet } from "./rescue.js";
import { readOne } from "./store.js";
import { packLook, unpackLook } from "./twin-core.js";
import { showYours } from "./yours.js";

const form = $("form");
const wanted = new URLSearchParams(location.hash.slice(1)).get("pet");

let model;
let site;
let photoModel;
let old = null; // the pet that is being corrected
let draft = "pet-draft";
let checked; // the animal in the result
let turn = 0; // goes up when the form changes, so a slow photo can't overwrite a newer result
let opening = Promise.resolve(); // until the chosen photos are open
const looks = new WeakMap(); // what the photo model said about each file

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
  $("send-title").textContent = old ? "3. Send the correction" : `3. Let donors feed ${who()}`;
  $("send-text").textContent = old?.shown
    ? "Donors keep seeing the old details until a person has looked at the new ones."
    : `Donors see the details above${firstPhoto() ? " and the first photo" : ". A photo helps them most, and you can still add one"}. A person looks at each pet first.`;
  $("send-button").textContent = old ? "Send the correction" : "Send to donors";
  $("send-error").hidden = true;
  $("alone").hidden = true;
  $("empty").hidden = true;
  $("filled").hidden = false;
  $("stale").hidden = true;
  $("send").hidden = false;
  if (!old) prepare().catch(() => {}); // "Send" tries again
}

function photoNote(text) {
  $("photo-note").textContent = text;
  $("photo-note").hidden = !text;
}

// Shows the guess from the details first, then again once the photo has been read.
async function addPhoto(animal, file, before) {
  const mine = ++turn;
  if (!looks.has(file)) photoNote(modelReady() ? "Looking at the photo…" : `Looking at the photo. The first time downloads about ${DOWNLOAD_MB} MB…`);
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

form.addEventListener("submit", async (event) => {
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
  await opening;
  const animal = readAnimal(model.features);
  if (old && field("Description").value === old.story) animal.DescriptionLength = old.animal.DescriptionLength; // the list keeps only its start
  const risk = predictRisk(model, toValues(model, animal));
  keepDraft(draft); // the made-up example fires no input event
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
  keepDraft(draft);
  if (!$("filled").hidden) {
    $("stale").hidden = false;
    $("send").hidden = true;
  }
});

$("files").addEventListener("change", () => {
  opening = openPhotos().then((count) => {
    field("PhotoAmt").value = count;
    return keepDraft(draft);
  });
});

function sendProblem(text) {
  $("send-error").textContent = text;
  $("send-error").hidden = !text;
}

function failedText({ status, full }) {
  if (full) return "100 new pets already wait for a check, so the list takes no more right now. What you filled in stays in this tab. Try again later, or make a page that works only through its link.";
  if (old) return status === 404 ? "The staff took this pet off the list for good." : "The list couldn't be reached, so your correction isn't there yet. Try again in a moment.";
  return "The list couldn't be reached, so donors can't see this pet yet. Try again in a moment. You can also make a page that works only through its link.";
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
  const pet = {
    listing: packListing(model.features, checked),
    name: checked.HasName ? field("Name").value.trim() : "",
    story: shorten(field("Description").value),
    since: sinceDay(),
    photo,
    look: looks.has(file) ? packLook(looks.get(file)) : "",
  };
  try {
    const id = old ? old.id : await sendPet(pet);
    if (old) await correctPet(id, pet);
    sessionStorage.removeItem(draft);
    location.href = `feed.html#pet=${id}`;
  } catch (error) {
    console.error(error);
    sendProblem(failedText(error));
    $("alone").hidden = Boolean(old);
    $("send-button").textContent = "Try again";
    $("send-button").disabled = false;
  }
});

$("alone").addEventListener("click", () => {
  location.href = `feed.html${encodeLink(model.features, checked, field("Name").value, field("Description").value, sinceDay())}`;
});

$("sample").addEventListener("click", async () => {
  if (!site) return;
  form.reset();
  await openPhotos();
  fillSelects(site);
  setValues(Object.entries({
    Name: "Kopi", AgeValue: 2, AgeUnit: 12, Gender: 1, Color1: 2, Color2: 7,
    Vaccinated: 1, Dewormed: 1, Sterilized: 3, PhotoAmt: 1,
    Since: dateValue(today() - 23),
    Description: "Friendly brown dog found near a market. Good with people. Looking for a home.",
  }));
  form.requestSubmit();
});

// Brings a pet of this device back into the form. A correction that still waits for a check comes first.
async function startCorrecting(id) {
  const pet = myPet(id) ? (await readOne(id)).pet : null;
  const record = pet && { ...pet, ...pet.fix, photo: pet.fix ? pet.fix.photo : pet.photo?.split(",")[1] };
  const page = record && readPet(record, model.features, site);
  if (!page) {
    $("notice").textContent = myPet(id)
      ? "The staff took this pet off the list for good."
      : "Only the phone or computer that sent this pet can change it. Open your private link on this one first.";
    $("notice").hidden = false;
    return;
  }
  const back = ["home", "off"].includes(stateOf(pet));
  const name = callName(page);
  old = { ...page, id, shown: pet.shown };
  draft = `pet-draft-${id}`;
  document.title = `${back ? "Bring back" : "Correct"} ${name}: Tails Win`;
  $("title").textContent = back ? `Bring back ${name}` : `Correct ${name}`;
  $("lead").textContent = `Change what isn't right any more, and send it again. ${back ? "Donors see it again once a person has looked at it." : "A person looks at it before donors do."}`;
  $("sample").hidden = true;
  if (!await openDraft(draft)) await fillPet({ ...page, since: record.since, photo: record.photo });
  if (record.look && firstPhoto() && await smallPhoto(firstPhoto()) === record.photo) looks.set(firstPhoto(), unpackLook(record.look));
}

$("look").checked = !navigator.connection?.saveData;
$("look-hint").textContent = `Downloads about ${DOWNLOAD_MB} MB the first time. It runs in your browser.`;
addEventListener("hashchange", () => location.reload());

try {
  [model, site] = await Promise.all([load("model.json"), load("site-data.json")]);
  fillSelects(site);
  if (wanted) await startCorrecting(wanted);
  if (!old) {
    await openDraft(draft);
    showYours();
  }
  $("submit").textContent = "See how long it may wait";
  $("submit").disabled = false;
} catch (error) {
  console.error(error);
  $("submit").textContent = "Unavailable";
  $("error").textContent = "The page couldn't load. Check your connection and reload it.";
  $("error").hidden = false;
}
