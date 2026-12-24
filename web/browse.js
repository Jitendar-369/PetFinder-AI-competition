import { filterAnimals, pickOne, rankAnimals } from "./browse-core.js";
import { drawing } from "./drawing.js";
import { ageText, breakdown, callName, daysText } from "./sponsor-core.js";

const $ = (id) => document.getElementById(id);
const SUGGESTED = 20;

let prices;
let ranked = [];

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

// Hands the picture to the sponsor page, the same way index.html does.
function keepPicture({ hash, picture }) {
  try {
    sessionStorage.setItem("sponsor-photo", JSON.stringify({ hash, photo: picture }));
  } catch (error) {
    console.warn("The sponsor page will open without the picture.", error);
  }
}

function card(entry) {
  const { page, hash, risk, picture } = entry;
  const { animal, breed, state } = page;
  const name = callName(page);
  const species = animal.Type === 1 ? "dog" : "cat";
  const kind = animal.Quantity > 1 ? `${animal.Quantity} ${species}s, ` : "";
  const count = Math.round(risk * 100);
  const gift = breakdown(SUGGESTED, "fpx", animal, prices);
  const sponsor = make("a", { className: "main button", href: `sponsor.html${hash}`, textContent: `Sponsor ${name}` });
  sponsor.addEventListener("click", () => keepPicture(entry));
  return make("li", {},
    make("img", { src: picture, alt: `Drawing of ${name}`, width: 640, height: 480 }),
    make("div", { className: "about-animal" },
      make("h2", { textContent: name }),
      make("p", { className: "note", textContent: `${kind}${breed}, ${ageText(animal.Age)}, ${state}` }),
      make("p", { className: "tale", textContent: page.story }),
      make("div", { className: "wait" },
        make("meter", { min: 0, max: 100, value: count, ariaHidden: "true" }),
        make("p", { textContent: `Of 100 similar past listings, about ${count} waited more than 100 days` })),
      make("p", { className: "covers", textContent: `RM${SUGGESTED} covers ${daysText(gift.days)} of care, at a shelter's sponsorship rate` }),
      sponsor));
}

const shown = () => filterAnimals(ranked, { type: Number($("filters").elements.type.value), state: $("state").value });

function render() {
  const list = shown();
  $("count").textContent = list.length
    ? `${list.length} ${list.length === 1 ? "listing" : "listings"}, longest expected wait first`
    : "No animals match. Try another state, or show all animals.";
  $("pick").disabled = !list.length;
  $("animals").replaceChildren(...list.map(card));
}

$("filters").addEventListener("input", render);
$("filters").addEventListener("submit", (event) => event.preventDefault());

$("pick").addEventListener("click", () => {
  const entry = pickOne(shown());
  if (!entry) return;
  keepPicture(entry);
  location.href = `sponsor.html${entry.hash}`;
});

try {
  const [model, site, priceData, { animals }] =
    await Promise.all(["model.json", "site-data.json", "prices.json", "animals.json"].map(load));
  prices = priceData;
  ranked = rankAnimals(animals, model, site);
  ranked.forEach((entry, i) => { entry.picture = drawing(entry.page.animal, i).toDataURL("image/jpeg", 0.85); });
  const states = [...new Set(ranked.map(({ page }) => page.state))].sort();
  $("state").append(...states.map((name) => new Option(name, name)));
  render();
} catch (error) {
  console.error(error);
  $("count").textContent = "The animals couldn't load. Check your connection and reload the page.";
}
