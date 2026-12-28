import { filterAnimals, pickOne, rankAnimals } from "./browse-core.js";
import { $, link, load, make } from "./dom.js";
import { drawing } from "./drawing.js";
import { untilText } from "./food-core.js";
import { callName, factsText, plural, waitWords } from "./pet-core.js";
import { myPets, readShared } from "./store.js";

let ranked = [];

const pageOf = ({ id }) => `feed.html#pet=${id}`;

function card({ page, risk, left, picture }) {
  const name = callName(page);
  const { so, next, chance } = waitWords(page, risk);
  return make("li", {},
    picture,
    make("div", { className: "about-animal" },
      make("h2", { textContent: name }),
      make("p", { className: "note", textContent: factsText(page) }),
      make("p", { className: "tale", textContent: page.story }),
      make("p", { className: "wait" }, make("strong", { textContent: so }), next && make("span", { textContent: `${next} (${chance})` })),
      make("p", { className: left ? "fed" : "unfed", textContent: left ? `Has food until ${untilText(left)}` : "No food paid for yet" }),
      make("a", { className: "main button", href: pageOf(page), textContent: `Feed ${name}` })));
}

const shown = () => filterAnimals(ranked, { type: Number($("filters").elements.type.value), state: $("state").value });

function render() {
  const pets = shown();
  const unfed = pets.filter(({ left }) => !left).length;
  $("count").textContent = pets.length
    ? `${plural(pets.length, "pet")}, ${unfed || "none"} without food`
    : "No pets match. Try another state, or show all of them.";
  $("pick").disabled = !pets.length;
  $("animals").replaceChildren(...pets.map(card));
}

$("filters").addEventListener("input", render);
$("filters").addEventListener("submit", (event) => event.preventDefault());
$("pick").addEventListener("click", () => { location.href = pageOf(pickOne(shown()).page); });

try {
  const [model, site, { pets, food }] = await Promise.all([...["model.json", "site-data.json"].map(load), readShared()]);
  ranked = rankAnimals(pets, model, site, food);
  ranked.forEach((entry, i) => {
    const { photo, animal } = entry.page;
    const name = callName(entry.page);
    entry.picture = photo ? make("img", { src: photo, alt: `Photo of ${name}` }) : drawing(animal, i);
    if (photo) return;
    entry.picture.setAttribute("role", "img");
    entry.picture.setAttribute("aria-label", `Drawing of ${name}`);
  });
  const states = [...new Set(ranked.map(({ page }) => page.state))].sort();
  $("state").append(...states.map((name) => new Option(name, name)));
  const mine = myPets();
  mine.forEach((pet, i) => $("mine").append(i ? ", " : "", link(pet.name || "a pet without a name", pageOf(pet))));
  $("mine").hidden = !mine.length;
  render();
} catch (error) {
  console.error(error);
  $("count").textContent = "The pets couldn't load. Check your connection and reload the page.";
}
