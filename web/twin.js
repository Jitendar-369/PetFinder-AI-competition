import { DOWNLOAD_MB, describe, modelReady, readPixels } from "./photo.js";
import { ageText, breakdown, daysText } from "./sponsor-core.js";
import { findTwins, guessType, showsPet } from "./twin-core.js";

const $ = (id) => document.getElementById(id);
const SUGGESTED = 20;
const MORE = 3;

let data;
let prices;
let photo = null; // the photo on show: { url, label, file, numbers }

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

const picture = ({ id }) => `twins/${id}.jpg`;
const facts = ({ breed, Age, state }) => `${breed}, ${ageText(Age)}, ${state}`;

// The sponsor page shows the photo in this tab only. Anyone who opens a shared link gets a drawing.
function keepPhoto(animal) {
  try {
    sessionStorage.setItem("sponsor-photo", JSON.stringify({ hash: `#x=${animal.id}`, photo: picture(animal) }));
  } catch (error) {
    console.warn("The sponsor page will open with a drawing.", error);
  }
}

const sponsorLink = (animal) => ({
  textContent: `Sponsor ${animal.name}`, href: `sponsor.html#x=${animal.id}`, onclick: () => keepPhoto(animal),
});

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

function show(type) {
  const [twin, ...others] = findTwins(photo.numbers, data.animals, type);
  const gift = breakdown(SUGGESTED, "fpx", { Type: type, Quantity: 1 }, prices);
  document.querySelector(`#type [value="${type}"]`).checked = true;
  $("meet").textContent = `Meet ${twin.name}`;
  Object.assign($("pair-mine"), { src: photo.url, alt: photo.label });
  $("mine-name").textContent = photo.label;
  Object.assign($("pair-twin"), { src: picture(twin), alt: `Photo of ${twin.name}` });
  $("twin-name").textContent = twin.name;
  $("closest").textContent =
    `${twin.name} is the closest match of ${others.length + 1} ${type === 1 ? "dogs" : "cats"}. ${facts(twin)}.`;
  $("covers").textContent = `RM${SUGGESTED} covers ${daysText(gift.days)} of care, at a shelter's sponsorship rate`;
  Object.assign($("sponsor"), sponsorLink(twin));
  $("alike").replaceChildren(...others.slice(0, MORE).map((animal) =>
    make("li", {},
      make("img", { className: "face", src: picture(animal), alt: `Photo of ${animal.name}` }),
      make("div", {},
        make("h4", { textContent: animal.name }),
        make("p", { className: "note", textContent: facts(animal) }),
        make("a", { className: "second button", ...sponsorLink(animal) })))));
  $("empty").hidden = true;
  $("filled").hidden = false;
}

async function find() {
  if (!data) return;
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
    if (!showsPet(current.numbers, data)) {
      problem("No cat or dog found in this photo. Try one where your pet fills more of the picture.");
      return;
    }
    show(guessType(current.numbers, data.type));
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
  [data, prices] = await Promise.all(["twins/animals.json", "prices.json"].map(load));
  $("faces").append(...data.animals.map((animal) =>
    make("li", {}, make("img", { className: "face", loading: "lazy", src: picture(animal), alt: animal.name }))));
  $("sample-list").append(...data.samples.map((sample) => {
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
