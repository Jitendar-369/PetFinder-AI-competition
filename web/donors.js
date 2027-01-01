// The names of donors on review.html. Others can read a name only after staff have shown it. Visitors can try that with
// made-up names.
import { $, load, make } from "./dom.js";
import { sentence, sortNames } from "./names-core.js";
import { plural } from "./pet-core.js";
import { changeNames, readNames } from "./staff.js";

const NONE = { waiting: [], shown: [] };

let page = {}; // from openNames
let examples = {}; // what the made-up pets are called, by id
let lists = NONE;
let sure = false; // whether the next click deletes every name that waits

export const waitingNames = () => lists.waiting.length;

function say(problem) {
  $("names-problem").textContent = problem;
  $("names-problem").hidden = !problem;
}

// One name, with buttons that each do a step. steps is [[text of the button, changes for sortNames]].
function row(entry, steps) {
  const text = sentence(entry, examples[entry.who] ?? page.petName(entry.who) ?? "a pet that has left");
  return make("li", {}, make("span", { textContent: text }), make("div", { className: "buttons" }, ...steps.map(([label, changes]) => {
    const button = make("button", { type: "button", className: "second", textContent: label, ariaLabel: `${label}: ${text}` });
    button.addEventListener("click", () => step(changes));
    return button;
  })));
}

function show() {
  const { waiting, shown } = lists;
  const count = waiting.length;
  sure = false;
  $("to-names").hidden = !count;
  $("names-count").textContent = `${count || "none"} to check`;
  $("names").replaceChildren(...waiting.map((entry) => row(entry, [["Show it", { show: [entry] }], ["Delete", { remove: [entry] }]])));
  $("names-all").hidden = count < 2;
  $("names-show").textContent = `Show all ${count}`;
  $("names-delete").textContent = `Delete all ${count}`;
  $("named-part").hidden = !shown.length;
  $("named").replaceChildren(...shown.map((entry) => row(entry, [["Take down", { remove: [entry] }]])));
  page.changed?.();
}

async function step(changes) {
  for (const button of $("names-part").querySelectorAll("button")) button.disabled = true;
  try {
    lists = page.token ? await changeNames(page.token, changes) : sortNames(lists, changes);
    say("");
  } catch (error) {
    console.error(error);
    if ([401, 403].includes(error.status)) return page.signInAgain(error);
    say("The list couldn't be reached. Try again in a moment.");
  }
  $("names-show").disabled = $("names-delete").disabled = false;
  show();
  ($("names").querySelector("button") ?? $("names-part").querySelector("summary")).focus();
}

$("names-show").addEventListener("click", () => step({ show: lists.waiting }));
$("names-delete").addEventListener("click", () => {
  if (sure) return step({ remove: lists.waiting });
  sure = true;
  $("names-delete").textContent = `Yes, delete ${plural(lists.waiting.length, "name")}`;
});

$("to-names").addEventListener("click", () => {
  $("names-part").open = true;
  $("names-part").scrollIntoView();
  $("names").querySelector("button").focus({ preventScroll: true });
});

// options is { token, petName, signInAgain, changed }. petName(id) is what a rescuer's pet is called, and changed() runs
// after every step. Without a token, this shows the made-up names and keeps nothing.
export async function openNames(options, madeUp = NONE) {
  page = options;
  lists = NONE;
  say("");
  try {
    examples = Object.fromEntries((await load("animals.json")).animals.map(({ id, name }) => [id, name]));
    lists = page.token ? sortNames(await readNames(page.token), {}) : madeUp; // without the ones that are over
  } catch (error) {
    console.error(error);
    say("The names of donors couldn't be loaded. Load the list again.");
  }
  show();
  $("names-part").hidden = !lists.waiting.length && !lists.shown.length && $("names-problem").hidden;
}

export function closeNames() {
  page = {};
  lists = NONE;
  say("");
  show();
  $("names-part").hidden = true;
}
