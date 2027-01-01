// What a rescuer sees on their own pet's page: where it stands, who fed it, and what they can change.
import { myPet, remember } from "./device.js";
import { $ } from "./dom.js";
import { MOST, SHARED } from "./food-core.js";
import { foodNews, newsOf } from "./mine-core.js";
import { plural } from "./pet-core.js";
import { foundHome, stillWaiting, takeOff } from "./rescue.js";
import { giveFood } from "./store.js";

const FAILED = "The list couldn't be reached. Try again in a moment.";
const say = (text) => { $("mine-status").textContent = text; };

// Opens the phone's own sharing menu, or copies the link on a computer.
async function share(title, url) {
  try {
    if (matchMedia("(pointer: coarse)").matches && navigator.share) {
      await navigator.share({ title, url });
      return "";
    }
    await navigator.clipboard.writeText(url);
    return "Link copied.";
  } catch (error) {
    return error.name === "AbortError" ? "" : "Couldn't share. Copy the address from your browser's address bar instead.";
  }
}

async function run(button, job) {
  button.disabled = true;
  say("");
  try {
    await job();
  } catch (error) {
    console.error(error);
    button.disabled = false;
    say(FAILED);
  }
}

// A step that is hard to undo needs a second click.
function askTwice(button, sureText, job) {
  let sure = false;
  button.addEventListener("click", () => {
    if (sure) return run(button, job);
    sure = true;
    button.textContent = sureText;
  });
}

// pet is its record on the list. place is where it stands in line, out of all pets there. left is its days of food.
export function showMine({ page, pet, who, place, of, food, left }) {
  const { id, animal } = page;
  const { gifts, key } = myPet(id);
  const address = `${location.origin}${location.pathname}#pet=${id}`;
  const { state, title, text, ask } = newsOf(pet);
  const [listed, over] = [["listed", "changed"].includes(state), state === "home"];
  $("mine").hidden = false;
  $("mine-title").textContent = title;
  $("mine-text").textContent = `${text}${listed && place ? ` Number ${place} of ${of} in line.` : ""}`;
  $("mine-food").textContent = foodNews(food, gifts);
  $("mine-food").hidden = !listed && state !== "old";
  if (listed) remember({ id, gifts: food?.gifts ?? 0 });

  $("mine-still").hidden = !ask;
  $("mine-still").addEventListener("click", () => run($("mine-still"), async () => {
    await stillWaiting(id);
    location.reload();
  }));
  $("mine-share").hidden = !listed;
  $("mine-share").addEventListener("click", async () => say(await share(`Feed ${who}`, address)));
  $("mine-edit").href = `check.html#pet=${id}`;
  $("mine-edit").textContent = over ? "It needs a home again" : "Correct the details";
  $("mine-key").addEventListener("click", async () => say(await share(`${who}: my private link`, `${address}&key=${key}`)));

  $("home").hidden = over;
  askTwice($("home"), `Yes, ${who} found a home`, async () => {
    await foundHome(id);
    const meals = Math.min(MOST, left * animal.Quantity);
    const passedOn = meals && await giveFood([{ who: SHARED[animal.Type], meals, madeUp: true }]).then(() => true, () => false);
    for (const part of ["home", "mine-still", "mine-share", "mine-food", "mine-off", "gift"]) $(part).hidden = true;
    $("title").textContent = `${who} found a home!`;
    $("mine-title").textContent = "Wonderful!";
    $("mine-text").textContent = passedOn ? `The food that was left now feeds ${plural(meals, "other pet")}.` : "Gifts now go to the pets that are still waiting.";
  });
  $("mine-off").hidden = over || state === "off";
  askTwice($("mine-off"), `Yes, take ${who} off the list`, async () => {
    await takeOff(id);
    location.reload();
  });
}
