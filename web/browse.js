import { filterAnimals, pickOne, rankAnimals } from "./browse-core.js";
import { ageText, breakdown, callName, daysText } from "./sponsor-core.js";

const $ = (id) => document.getElementById(id);
const SUGGESTED = 20;
// Coat colours by the ids in site-data.json: black, brown, golden, yellow, cream, gray, white.
const COATS = { 1: "#33302f", 2: "#7a4b25", 3: "#c9822f", 4: "#d9b45a", 5: "#e3cfa8", 6: "#7d858c", 7: "#f7f5f0" };
const SCENES = [["#dfe9c8", "#8fae72"], ["#f3dcc0", "#c98f63"], ["#cfe0ee", "#6f94b5"], ["#eadff0", "#a58bb8"]];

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

// A drawing stands in for a photo, so no real animal appears in the demo.
function drawing({ animal }, scene) {
  const canvas = make("canvas", { width: 640, height: 480 });
  const ctx = canvas.getContext("2d");
  const [light, dark] = SCENES[scene % SCENES.length];
  const back = ctx.createLinearGradient(0, 0, 640, 480);
  back.addColorStop(0, light);
  back.addColorStop(1, dark);
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, 640, 480);

  const oval = (x, y, rx, ry, color, turn = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
    ctx.fill();
  };
  const coat = COATS[animal.Color1];
  const patch = COATS[animal.Color2] ?? coat;
  const eyes = animal.Color1 === 1 ? "#e9c46a" : "#14181c";
  const one = (x, y, size) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    oval(0, 190, 125, 150, coat);
    oval(0, 205, 62, 105, patch);
    if (animal.Type === 1) {
      oval(-88, -8, 30, 68, patch, 0.25);
      oval(88, -8, 30, 68, patch, -0.25);
    } else {
      for (const side of [-1, 1]) {
        ctx.fillStyle = coat;
        ctx.beginPath();
        ctx.moveTo(side * 92, 0);
        ctx.lineTo(side * 82, -112);
        ctx.lineTo(side * 18, -66);
        ctx.fill();
      }
    }
    oval(0, 0, 97, 84, coat);
    if (patch !== coat) oval(38, -18, 34, 32, patch);
    if (animal.Type === 1) oval(0, 34, 44, 32, animal.Color1 === 7 ? "#e8e3d8" : "#f1e6d6");
    oval(-37, -14, 10, 12, eyes);
    oval(37, -14, 10, 12, animal.Color2 === 1 && animal.Color1 !== 1 ? "#e9c46a" : eyes);
    oval(0, 20, animal.Type === 1 ? 15 : 9, animal.Type === 1 ? 11 : 7, animal.Type === 1 ? "#14181c" : "#d98880");
    ctx.restore();
  };
  if (animal.Quantity > 1) {
    one(150, 250, 0.72);
    one(490, 250, 0.72);
  }
  one(320, animal.Quantity > 1 ? 290 : 215, animal.Quantity > 1 ? 0.8 : 1);
  return canvas.toDataURL("image/jpeg", 0.85);
}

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
  ranked.forEach((entry, i) => { entry.picture = drawing(entry.page, i); });
  const states = [...new Set(ranked.map(({ page }) => page.state))].sort();
  $("state").append(...states.map((name) => new Option(name, name)));
  render();
} catch (error) {
  console.error(error);
  $("count").textContent = "The animals couldn't load. Check your connection and reload the page.";
}
