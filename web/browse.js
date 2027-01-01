import { filterAnimals, pickOne, rankAnimals } from "./browse-core.js";
import { myNames, myPets } from "./device.js";
import { $, link, listLinks, load, make } from "./dom.js";
import { untilText } from "./food-core.js";
import { petLine, weekLine, withMine } from "./names-core.js";
import { showNames } from "./names.js";
import { callName, factsText, plural, waitWords } from "./pet-core.js";
import { pictureOf } from "./picture.js";
import { readShared } from "./store.js";

let ranked = [];
let names = []; // of donors

const pageOf = ({ id }) => `feed.html#pet=${id}`;

function card({ page, risk, left, picture }) {
  const name = callName(page);
  const { so, next, chance } = waitWords(page, risk);
  const givers = make("p", { className: "givers" });
  showNames(givers, petLine(names, { id: page.id, left, pet: name }));
  return make("li", { id: `pet-${page.id}` },
    picture,
    make("div", { className: "about-animal" },
      make("h2", { textContent: name }),
      make("p", { className: "note", textContent: factsText(page) }),
      make("p", { className: "tale", textContent: page.story }),
      make("p", { className: "wait" }, make("strong", { textContent: so }), next && make("span", { textContent: `${next} (${chance})` })),
      make("div", { className: "food" },
        make("p", { className: left ? "fed" : "unfed", textContent: left ? `Has food until ${untilText(left)}` : "No food paid for yet" }), givers),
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
$("again").addEventListener("click", () => location.reload());

try {
  const [model, site, shared] = await Promise.all([...["model.json", "site-data.json"].map(load), readShared()]);
  $("offline").hidden = shared.online;
  names = withMine(shared.names, myNames());
  showNames($("givers"), weekLine(names));
  ranked = rankAnimals(shared.pets, model, site, shared.food)
    .map((entry, i) => ({ ...entry, picture: pictureOf(entry.page, callName(entry.page), i) }));
  const states = [...new Set(ranked.map(({ page }) => page.state))].sort();
  $("state").append(...states.map((name) => new Option(name, name)));
  listLinks($("mine"), myPets().map((pet) => link(pet.name || "a pet without a name", pageOf(pet))));
  render();
  const found = $(`pet-${new URLSearchParams(location.hash.slice(1)).get("pet")}`); // a donor comes to see their name
  found?.classList.add("found");
  found?.scrollIntoView({ block: "center" });
} catch (error) {
  console.error(error);
  $("count").textContent = "The pets couldn't load. Check your connection and reload the page.";
}
