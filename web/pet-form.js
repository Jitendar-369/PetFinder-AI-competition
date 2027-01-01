// The form on check.html: its lists, its photos, and what the rescuer filled in.
import { $, make } from "./dom.js";
import { today } from "./food-core.js";
import { textFeatures } from "./model.js";
import { longestWait } from "./pet-core.js";

const MAX_AGE_MONTHS = 255; // oldest animal in the training data
const COMMON_BREEDS = 5;
const THUMBS = 12;
const [LONG_SIDE, PHOTO_BYTES] = [640, 60000]; // of the photo that donors see
const DAY = 86400000;

const form = $("form");
export const field = (name) => form.elements[name];

let site;
const options = (items) => items.map((item) => new Option(item.name, item.id));

export function fillBreeds() {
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

export function fillSelects(data) {
  site = data;
  fillBreeds();
  field("Color1").replaceChildren(...options(site.colors));
  for (const name of ["Color2", "Color3"]) {
    field(name).replaceChildren(new Option("None", 0), ...options(site.colors));
  }
  field("State").replaceChildren(...options(site.states));
  field("State").value = site.states.find((s) => s.name === "Selangor").id;
  field("Since").max = dateValue(today());
}

// The photos

let photos = []; // the chosen ones that this browser can open
const copies = new WeakMap();

export const firstPhoto = () => photos[0];

function openThumb(file) {
  return new Promise((resolve) => {
    const src = URL.createObjectURL(file);
    const done = (result) => {
      URL.revokeObjectURL(src);
      resolve(result);
    };
    const image = make("img", { alt: "", src, onload: () => done(image), onerror: () => done(null) });
  });
}

// Shows the chosen photos, and names the ones that can't be opened. Returns how many can.
export async function openPhotos() {
  const files = [...$("files").files];
  const images = await Promise.all(files.map(openThumb));
  photos = files.filter((_, i) => images[i]);
  $("thumbs").replaceChildren(...images.filter(Boolean).slice(0, THUMBS));
  $("thumbs").hidden = !photos.length;
  const closed = files.filter((_, i) => !images[i]).map(({ name }) => name);
  $("files-note").textContent = `This browser can't open ${closed.join(", ")}. Choose a JPG or PNG instead.`;
  $("files-note").hidden = !closed.length;
  return photos.length;
}

// A smaller copy for donors, as base64. Drawing it again also drops hidden data such as the place it was taken.
export function smallPhoto(file) {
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

// Puts a small copy from before back into the form. It is sent again as it is.
async function usePhoto(base64) {
  const file = new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], "photo.jpg", { type: "image/jpeg" });
  copies.set(file, Promise.resolve(base64));
  const files = new DataTransfer();
  files.items.add(file);
  $("files").files = files.files;
  copies.set($("files").files[0], Promise.resolve(base64)); // some browsers hand back a new object
  await openPhotos();
}

// The values

export const dateValue = (day) => new Date(day * DAY).toISOString().slice(0, 10);
export const sinceDay = () => (field("Since").value ? Date.parse(field("Since").value) / DAY : today());
const ageInMonths = () => Number(field("AgeValue").value) * Number(field("AgeUnit").value);

// Type comes first, because it decides which breeds there are.
export function setValues(values) {
  for (const [name, value] of values) {
    if (!field(name)) continue;
    field(name).value = value;
    if (name === "Type") fillBreeds();
  }
}

// Puts a pet from the list into the form. animal has the numbers of its listing, and photo is base64.
export async function fillPet({ animal, name, story, since, photo }) {
  const years = animal.Age >= 24 && animal.Age % 12 === 0;
  setValues(Object.entries({
    Type: animal.Type, ...animal, Name: name, Description: story, Since: dateValue(since),
    AgeUnit: years ? 12 : 1, AgeValue: years ? animal.Age / 12 : animal.Age,
  }));
  if (photo) await usePhoto(photo);
}

export function readAnimal(features) {
  const animal = textFeatures(field("Name").value, field("Description").value);
  for (const name of features) {
    if (!(name in animal) && name !== "Age") animal[name] = Number(field(name).value);
  }
  animal.Age = ageInMonths();
  return animal;
}

// Returns [field name, message] for the first problem, or null.
export function findProblem() {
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
  if (ageInMonths() > MAX_AGE_MONTHS) {
    return ["AgeValue", "Age must be 21 years or less. Check whether you meant months."];
  }
  if (!field("Since").validity.valid || sinceDay() > today()) {
    return ["Since", "\"Waiting for a home since\" needs a day in the past."];
  }
  if (today() - sinceDay() > longestWait(ageInMonths())) {
    return ["Since", "It would have waited longer than it has lived. Check this day and the age."];
  }
  if (field("Gender").value === "3" && Number(field("Quantity").value) === 1) {
    return ["Gender", "Mixed group needs more than one animal. Change the sex or the number of animals."];
  }
  return null;
}

// The draft: the form survives a reload and the Back button, with the first photo. It stays in this tab.

export async function keepDraft(key) {
  if (!site) return; // while the page still loads, typing must not replace the saved form
  const values = [...form.elements].filter(({ name, type }) => name && type !== "radio").map(({ name, value }) => [name, value]);
  const file = firstPhoto();
  try {
    const photo = file && await smallPhoto(file).catch(() => null);
    sessionStorage.setItem(key, JSON.stringify({ values: [["Type", field("Type").value], ...values], photo }));
  } catch (error) {
    console.warn("The form won't survive a reload.", error);
  }
}

// Returns false if there was none.
export async function openDraft(key) {
  try {
    const { values, photo } = JSON.parse(sessionStorage.getItem(key)) ?? {};
    if (!values) return false;
    setValues(values);
    if (photo) await usePhoto(photo);
    return true;
  } catch (error) {
    console.warn("Couldn't bring back the form.", error);
    return false;
  }
}
