import { rankAnimals } from "./browse-core.js";
import { $, load, make } from "./dom.js";
import { drawing } from "./drawing.js";
import { ageText, callName, upperFirst } from "./pet-core.js";
import { DOWNLOAD_MB, describe, modelReady, readPixels } from "./photo.js";
import { readShared } from "./store.js";
import { findTwins, findWaiting, guessType, showsPet } from "./twin-core.js";

const MORE = 3;

let animals; // the past listings with photos
let waiting; // the pets on the list now
let matching;
let photo = null; // the photo on show: { url, label, file, numbers }

const picture = ({ id }) => `twins/${id}.jpg`;
const facts = ({ breed, Age, state }) => `${breed}, ${ageText(Age)}, ${state}`;

function problem(text) {
  $("error").textContent = text;
  $("error").hidden = !text;
}

function choose(next) {
  if (photo?.file) URL.revokeObjectURL(photo.url);
  photo = next;
  problem("");
  $("wait").hidden = true;
  $("go").disabled = false;
  $("mine").hidden = !photo;
  if (photo) Object.assign($("mine"), { src: photo.url, alt: photo.label });
  $("filled").hidden = true;
  $("empty").hidden = false;
}

function progress(share) {
  $("bar").value = share;
  $("bar").hidden = share === 1;
  const text = share === 1
    ? "Looking for the twin…"
    : `Downloading the photo model, about ${DOWNLOAD_MB} MB. This happens only the first time.`;
  if ($("wait-text").textContent !== text) $("wait-text").textContent = text; // or a screen reader repeats it
}

// The messages are shown to the visitor.
async function read(file) {
  let pixels;
  try {
    pixels = await readPixels(file);
  } catch (cause) {
    throw new Error("That photo couldn't be opened. Try a JPG or PNG.", { cause });
  }
  try {
    return await describe(pixels, progress);
  } catch (cause) {
    throw new Error("The photo model couldn't load. Check your connection and try again.", { cause });
  }
}

// Below the twin: a pet that can be fed today.
function showWaiting(type, twin) {
  const pets = waiting.filter(({ page }) => page.animal.Type === type);
  const found = findWaiting(photo.numbers, pets, matching.match[type], matching.close, twin.coat);
  $("waiting").hidden = !found;
  if (!found) return;
  const { pet: { page }, by } = found;
  const name = callName(page);
  const [looks, has, comes, is] = !page.name && page.animal.Quantity > 1 ? ["look", "have", "come", "are"] : ["looks", "has", "comes", "is"];
  const why = { photo: `${looks} most like your pet`, colour: `${has} the same colour as ${twin.name}` }[by] ?? `${comes} next in line for food`;
  $("waiting-picture").replaceChildren(page.photo
    ? make("img", { src: page.photo, alt: `Photo of ${name}` }) : drawing(page.animal, waiting.findIndex((entry) => entry.page === page)));
  $("waiting-title").textContent = `Feed ${name} today`;
  $("waiting-text").textContent =
    `${twin.name} is from a past listing, so a gift can't reach it any more. ${upperFirst(name)} ${why} and ${is} waiting for a home now.`;
  Object.assign($("feed"), { textContent: `Feed ${name}`, href: `feed.html#pet=${page.id}` });
}

function show(type) {
  const found = findTwins(photo.numbers, animals, matching.match[type]);
  const [{ animal: twin, likeness }] = found;
  const close = likeness >= matching.close;
  const group = `${found.length} ${type === 1 ? "dogs" : "cats"}`;
  document.querySelector(`#type [value="${type}"]`).checked = true;
  Object.assign($("pair-mine"), { src: photo.url, alt: photo.label });
  $("mine-name").textContent = photo.label;
  $("pair").classList.toggle("alone", !close);
  if (close) {
    $("meet").textContent = `Meet ${twin.name}`;
    Object.assign($("pair-twin"), { src: picture(twin), alt: `Photo of ${twin.name}` });
    $("twin-name").textContent = twin.name;
    $("closest").textContent = `${twin.name} is the closest match of ${group}. ${facts(twin)}.`;
  } else {
    $("meet").textContent = "No close twin yet";
    $("closest").textContent = `None of the ${group} here looks much like this pet. Try another photo.`;
  }
  showWaiting(type, twin);
  $("next").textContent = close ? "Next closest matches" : "Nearest matches";
  $("alike").replaceChildren(...found.slice(close ? 1 : 0).slice(0, MORE).map(({ animal }) =>
    make("li", {},
      make("img", { className: "face", src: picture(animal), alt: `Photo of ${animal.name}` }),
      make("div", {},
        make("h4", { textContent: animal.name }),
        make("p", { className: "note", textContent: facts(animal) })))));
  $("empty").hidden = true;
  $("filled").hidden = false;
}

async function find() {
  if (!matching) return;
  if (!photo) {
    problem("Choose a photo of your pet first.");
    $("file").focus();
    return;
  }
  const current = photo; // choosing another photo meanwhile drops this one
  problem("");
  $("go").disabled = true;
  try {
    if (!current.numbers) {
      progress(modelReady() ? 1 : 0);
      $("wait").hidden = false;
      $("size").hidden = true;
      await new Promise((resolve) => setTimeout(resolve, 50)); // lets the page draw first
      current.numbers = await read(current.file);
    }
    if (current !== photo) return;
    if (!showsPet(current.numbers, matching)) {
      problem("No cat or dog found in this photo. Try one where your pet fills more of the picture.");
      return;
    }
    show(guessType(current.numbers, matching.type));
    $("result").focus({ preventScroll: true });
    const { top } = $("result").getBoundingClientRect();
    if (top < 0 || top > innerHeight / 2) $("result").scrollIntoView();
  } catch (error) {
    console.error(error);
    if (current === photo) problem(error.message);
  } finally {
    $("size").hidden = modelReady();
    if (current === photo) {
      $("wait").hidden = true;
      $("go").disabled = false;
    }
  }
}

$("find").addEventListener("submit", (event) => {
  event.preventDefault();
  find();
});

$("file").addEventListener("change", () => {
  const [file] = $("file").files;
  choose(file ? { url: URL.createObjectURL(file), label: "Your pet", file } : null);
});

$("mine").addEventListener("error", () => { $("mine").hidden = true; });
$("type").addEventListener("change", (event) => show(Number(event.target.value)));

$("size").textContent = `Downloads about ${DOWNLOAD_MB} MB the first time.`;

try {
  const [past, numbers, model, site, { pets, food }] = await Promise.all([
    ...["twins/animals.json", "twins/matching.json", "model.json", "site-data.json"].map(load), readShared(),
  ]);
  ({ animals } = past);
  matching = numbers;
  waiting = rankAnimals(pets, model, site, food);
  $("faces").append(make("img", { src: "twins/all.jpg", alt: "Small photos of 50 cats and 50 dogs" }));
  $("sample-list").append(...matching.samples.map((sample) => {
    const label = sample.Type === 1 ? "Sample dog" : "Sample cat";
    const button = make("button", { type: "button", className: "second" },
      make("img", { className: "face", src: picture(sample), alt: "" }), label);
    button.addEventListener("click", () => {
      $("file").value = "";
      choose({ url: picture(sample), label, numbers: sample.numbers });
      find();
    });
    return button;
  }));
  $("samples").hidden = false;
  $("go").textContent = "Find the twin";
  $("go").disabled = false;
} catch (error) {
  console.error(error);
  $("go").textContent = "Unavailable";
  problem("The animals couldn't load. Check your connection and reload the page.");
}
