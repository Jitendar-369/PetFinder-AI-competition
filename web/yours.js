// "Your pets" on check.html: how the pets that this device sent are doing.
import { forget, myPets } from "./device.js";
import { $, link, make } from "./dom.js";
import { foodNews, newsOf } from "./mine-core.js";
import { readMine, stillWaiting } from "./rescue.js";

const TO_DO = ["returned", "old"]; // the rescuer has something to do here
const OVER = ["home", "off", "removed"];

function toRow(pet) {
  const { state, title, text, ask } = newsOf(pet);
  const name = pet.name || "No name yet";
  const words = [
    state === "listed" && !ask && !pet.why ? "" : text,
    ["listed", "changed", "old"].includes(state) && foodNews(pet.food, pet.gifts),
  ];
  const act = (label, job) => {
    const button = make("button", { type: "button", className: "second", textContent: label });
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await job();
        await showYours();
      } catch (error) {
        console.error(error);
        button.disabled = false;
        $("yours-note").textContent = "The list couldn't be reached. Try again in a moment.";
      }
    });
    return button;
  };
  return {
    state,
    ask,
    row: make("li", {},
      make("h3", {}, state === "removed" ? name : link(name, `feed.html#pet=${pet.id}`)),
      make("p", {}, make("strong", { textContent: /[?!]$/.test(title) ? title : `${title}.` }), ` ${words.filter(Boolean).join(" ")}`),
      ...(ask ? [act("Yes, still waiting", () => stillWaiting(pet.id))] : []),
      ...(state === "removed" ? [act("OK", async () => forget(pet.id))] : [])),
  };
}

export async function showYours() {
  const mine = myPets();
  $("yours").hidden = !mine.length;
  if (!mine.length) return;
  $("yours-note").textContent = "";
  try {
    const rows = (await readMine()).map(toRow);
    const place = ({ state, ask }) => (TO_DO.includes(state) ? 0 : ask ? 1 : 2);
    const over = rows.filter(({ state }) => OVER.includes(state));
    const now = rows.filter((row) => !over.includes(row)).sort((a, b) => place(a) - place(b));
    $("yours-now").replaceChildren(...now.map(({ row }) => row));
    $("yours-over").replaceChildren(...over.map(({ row }) => row));
    $("yours-rest").hidden = !over.length;
    $("yours-rest").open = !now.length;
    $("yours-count").textContent = over.length;
  } catch (error) {
    console.warn("Couldn't read the rescuer's pets.", error);
    $("yours-now").replaceChildren(...mine.map(({ id, name }) => make("li", {}, make("h3", {}, link(name || "No name yet", `feed.html#pet=${id}`)))));
    $("yours-note").textContent = "The list couldn't be reached, so the news is missing here. Reload the page to try again.";
  }
}
