// The moving pictures on the home page. They are drawings, so no real animal appears.
import { $, load } from "./dom.js";
import { makeStage } from "./stage.js";

const { animals } = await load("animals.json");
const pet = (name) => animals.find(({ id }) => id === name);
const twin = { Type: 2, Age: 24, Color1: 4, Color2: 7 };

const one = makeStage($("one"), { hosts: [pet("kopi")], most: 5 });
one.show(3);
const many = makeStage($("many"), { most: 13 });
many.setLine([...animals, ...animals].slice(0, 13)); // as many as the text says
many.show(Number($("fed").textContent));
const twins = makeStage($("twins"), { hosts: [twin, twin], most: 0 });
twins.show(0);

for (const [id, stage] of Object.entries({ one, many, twins })) {
  const card = $(id).closest("a");
  card.addEventListener("pointermove", ({ clientX, clientY }) => stage.look(clientX, clientY));
  card.addEventListener("pointerleave", () => stage.look());
}
