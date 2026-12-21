import { predictRisk, textFeatures, toValues } from "./model.js";
import { buildChecklist } from "./checklist.js";
import { encodeLink } from "./sponsor-core.js";
import { DOWNLOAD_MB, modelReady, photoScore } from "./photo.js";

const $ = (id) => document.getElementById(id);
const form = $("form");
const field = (name) => form.elements[name];
const MAX_AGE_MONTHS = 255; // oldest animal in the training data
const COMMON_BREEDS = 5;

let model;
let site;
let thumbUrls = [];
let checked; // the link for the last checked listing
let turn = 0; // goes up when the form changes, so a slow photo can't overwrite a newer result
let photoModel;
const photoScores = new WeakMap();

const load = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
};

const options = (items) => items.map((item) => new Option(item.name, item.id));

function fillBreeds() {
  const breeds = site.breeds.filter((b) => b.type === Number(field("Type").value));
  const common = [...breeds].sort((a, b) => b.n - a.n).slice(0, COMMON_BREEDS);
  for (const name of ["Breed1", "Breed2"]) {
    const group = (label, items) => {
      const node = document.createElement("optgroup");
      node.label = label;
      node.append(...options(items));
      return node;
    };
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

// Returns [field name, message] for the first problem, or null.
function findProblem() {
  const numbers = [
    ["AgeValue", "Age"], ["Quantity", "Animals in this listing"], ["PhotoAmt", "Number of photos"],
    ["VideoAmt", "Number of videos"], ["Fee", "Adoption fee"],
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
  if (field("Gender").value === "3" && Number(field("Quantity").value) === 1) {
    return ["Gender", "Mixed group needs more than one animal. Change the sex or the number of animals."];
  }
  return null;
}

function readAnimal() {
  const animal = textFeatures(field("Name").value, field("Description").value);
  for (const name of model.features) {
    if (!(name in animal) && name !== "Age") animal[name] = Number(field(name).value);
  }
  animal.Age = Number(field("AgeValue").value) * Number(field("AgeUnit").value);
  return animal;
}

function show(animal, risk) {
  const count = Math.round(risk * 100);
  const [low, high] = site.bands;
  $("band").textContent =
    risk >= high ? "Higher risk of a long wait" : risk >= low ? "Medium risk of a long wait" : "Lower risk of a long wait";

  const sentence = `Of 100 similar listings, about ${count} would wait more than 100 days. The average is ${Math.round(site.average * 100)}.`;
  $("reading").textContent = sentence;
  $("dots").setAttribute("aria-label", `${count} of 100 dots filled`);
  $("dots").replaceChildren(...Array.from({ length: 100 }, (_, i) => {
    const dot = document.createElement("i");
    if (i < count) dot.className = "on";
    return dot;
  }));

  const breed = site.breeds.find((b) => b.id === animal.Breed1);
  $("rare").hidden = !breed.few;
  $("rare").textContent = `The past data has few listings for ${breed.name}, so this estimate is less certain.`;

  $("checklist").replaceChildren(...buildChecklist(animal, site.rates).map((item) => {
    const row = document.createElement("li");
    row.className = item.done ? "done" : "todo";
    const state = document.createElement("span");
    state.className = "state";
    state.textContent = item.done ? "Done" : "Improve";
    const body = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = item.title;
    body.append(title);
    if (item.detail) {
      const detail = document.createElement("p");
      detail.textContent = item.detail;
      body.append(detail);
    }
    row.append(state, body);
    return row;
  }));

  $("empty").hidden = true;
  $("filled").hidden = false;
  $("stale").hidden = true;
  $("fund").hidden = false;
}

const firstPhoto = () => [...$("files").files].find((file) => file.type.startsWith("image/"));

function photoNote(text) {
  $("photo-note").textContent = text;
  $("photo-note").hidden = !text;
}

// Shows the estimate from the details first, then again once the photo has been read.
async function addPhoto(animal, file, before) {
  const mine = ++turn;
  $("fund").hidden = true;
  photoNote(modelReady() ? "Reading the photo…" : `Reading the photo. The first time downloads about ${DOWNLOAD_MB} MB…`);
  await new Promise((resolve) => setTimeout(resolve, 50)); // lets the page draw first
  let note;
  try {
    photoModel ??= await load("photo-trees.json");
    if (!photoScores.has(file)) photoScores.set(file, await photoScore(file, photoModel.photo));
    if (mine !== turn) return;
    const score = photoScores.get(file);
    checked = encodeLink(model.features, animal, field("Name").value, field("Description").value, score);
    show(animal, predictRisk(photoModel, toValues(photoModel, { ...animal, PhotoScore: score })));
    note = `This includes the first photo. From the details alone, it would be ${Math.round(before * 100)}.`;
  } catch (error) {
    console.error(error);
    if (mine !== turn) return;
    $("fund").hidden = false;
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
    field(name).setAttribute("aria-invalid", "true");
    field(name).focus();
    return;
  }
  const animal = readAnimal();
  checked = encodeLink(model.features, animal, field("Name").value, field("Description").value);
  const risk = predictRisk(model, toValues(model, animal));
  turn += 1;
  photoNote("");
  show(animal, risk);
  if (firstPhoto() && $("look").checked) addPhoto(animal, firstPhoto(), risk);
  $("result").focus({ preventScroll: true });
  if (matchMedia("(max-width: 899px)").matches) $("result").scrollIntoView();
});

form.addEventListener("input", (event) => {
  turn += 1;
  if ($("photo-note").textContent.startsWith("Reading")) photoNote("");
  if (event.target.name === "Type") fillBreeds();
  clearError();
  if (!$("filled").hidden) {
    $("stale").hidden = false;
    $("fund").hidden = true;
  }
});

function clearThumbs() {
  thumbUrls.forEach((url) => URL.revokeObjectURL(url));
  thumbUrls = [];
  $("thumbs").replaceChildren();
  $("thumbs").hidden = true;
  $("look-row").hidden = true;
}

$("files").addEventListener("change", () => {
  clearThumbs();
  const images = [...$("files").files].filter((file) => file.type.startsWith("image/"));
  field("PhotoAmt").value = images.length;
  for (const file of images.slice(0, 12)) {
    const image = new Image();
    image.alt = "";
    image.src = URL.createObjectURL(file);
    thumbUrls.push(image.src);
    $("thumbs").append(image);
  }
  $("thumbs").hidden = images.length === 0;
  $("look-row").hidden = images.length === 0;
});

// Re-encoding also drops hidden photo data such as the location it was taken.
async function smallPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1080 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

$("sponsor").addEventListener("click", async () => {
  const hash = checked;
  const file = firstPhoto();
  try {
    sessionStorage.removeItem("sponsor-photo");
    if (file) sessionStorage.setItem("sponsor-photo", JSON.stringify({ hash, photo: await smallPhoto(file) }));
  } catch (error) {
    console.warn("The sponsor page will open without the photo.", error);
  }
  location.href = `sponsor.html${hash}`;
});

$("sample").addEventListener("click", () => {
  if (!site) return;
  form.reset();
  clearThumbs();
  fillSelects();
  const sample = {
    Name: "Kopi", AgeValue: 2, AgeUnit: 12, Gender: 1, Color1: 2, Color2: 7,
    Vaccinated: 1, Dewormed: 1, Sterilized: 3, PhotoAmt: 1,
    Description: "Friendly brown dog found near a market. Good with people. Looking for a home.",
  };
  for (const [name, value] of Object.entries(sample)) field(name).value = value;
  form.requestSubmit();
});

$("look").checked = !navigator.connection?.saveData;
$("look-hint").textContent = `Downloads about ${DOWNLOAD_MB} MB the first time. The photo is not uploaded.`;

try {
  [model, site] = await Promise.all([load("model.json"), load("site-data.json")]);
  fillSelects();
  $("submit").textContent = "Check this listing";
  $("submit").disabled = false;
} catch (error) {
  console.error(error);
  $("submit").textContent = "Unavailable";
  $("error").textContent = "The estimate couldn't load. Check your connection and reload the page.";
  $("error").hidden = false;
}
