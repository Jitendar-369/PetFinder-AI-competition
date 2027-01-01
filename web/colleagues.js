// The staff list at the bottom of review.html. Only the main sign-in sees it, and adds and removes people here.
import { $, make } from "./dom.js";
import { letters } from "./lock.js";
import { plural } from "./pet-core.js";
import { addStaff, readStaff, saveStaff } from "./staff.js";

// What Firebase says when it can't make an account.
const PROBLEMS = [
  [/^(EMAIL_EXISTS|INVALID_LOGIN|INVALID_PASSWORD)/, "This address already has an account with another password. Use another address, or delete that account in Firebase first."],
  [/^(INVALID|MISSING)_EMAIL/, "That isn't an e-mail address."],
  [/^(WEAK|MISSING)_PASSWORD/, "The password needs at least 6 characters."],
  [/^(ADMIN_ONLY|OPERATION_NOT)/, "Firebase doesn't let this page make accounts. Turn on sign-up there, under Authentication, Settings and User actions."],
  [/^TOO_MANY/, "Too many tries. Wait a few minutes, then try again."],
];

let token;
let signInAgain; // what review.js does when the sign-in has run out
let people = [];

function say(parts, isProblem = false) {
  $("staff-news").replaceChildren(...parts);
  $("staff-news").hidden = !parts.length;
  $("staff-news").classList.toggle("error", isProblem);
}

function explain(error) {
  console.error(error);
  const [, problem] = PROBLEMS.find(([reason]) => reason.test(error.reason)) ?? [];
  if (!problem && [401, 403].includes(error.status)) return signInAgain(error);
  say([problem ?? "The list couldn't be reached. Try again in a moment."], true);
}

// Three groups of four letters, so that they are easy to read out on the phone.
const suggest = () => { $("new-password").value = [4, 4, 4].map((count) => letters(count)).join("-"); };

function show() {
  const on = people.filter((person) => person.on).length;
  $("staff-count").textContent = on ? `you and ${plural(on, "colleague")}` : "only you";
  people.sort((a, b) => b.on - a.on || a.email.localeCompare(b.email));
  $("staff").replaceChildren(...people.map((person) => {
    const button = make("button", {
      type: "button", className: "second", textContent: person.on ? "Remove" : "Let back in",
      ariaLabel: person.on ? `Remove ${person.email}` : `Let ${person.email} back in`,
    });
    button.addEventListener("click", () => turn(person, button));
    return make("li", {}, make("span", {}, person.email, person.on ? "" : " (removed)"), button);
  }));
}

// Removes someone, or lets them back in.
async function turn(person, button) {
  button.disabled = true;
  say([]);
  try {
    await saveStaff(token, { ...person, on: !person.on });
    person.on = !person.on;
    say([person.on ? `${person.email} can sign in again, with the password they had.` : `${person.email} is locked out now.`]);
  } catch (error) {
    explain(error);
  }
  show();
  $("staff").children[people.indexOf(person)]?.querySelector("button").focus();
}

$("add").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = $("new-email").value.trim().toLowerCase();
  const password = $("new-password").value.trim();
  const known = people.find((person) => person.email === email);
  if (!/^\S+@\S+\.\S+$/.test(email)) return say(["That isn't an e-mail address."], true);
  if (known) return say([known.on ? `${email} is already on the list.` : `${email} was on the list before. Press “Let back in” next to that address.`], true);
  $("add-button").disabled = true;
  say([]);
  try {
    people.push(await addStaff(token, email, password));
    show();
    say([`${email} can sign in now. Give them the address of this page, their e-mail and this password: `,
      make("strong", { textContent: password }), ". It won't be shown again."]);
    $("new-email").value = "";
    suggest();
  } catch (error) {
    explain(error);
  }
  $("add-button").disabled = false;
});

$("to-staff").addEventListener("click", () => {
  $("staff-part").open = true;
  $("staff-part").scrollIntoView();
  $("new-email").focus({ preventScroll: true });
});

const setHidden = (hidden) => { $("staff-part").hidden = $("to-staff").hidden = hidden; };

export async function openStaff(pass, onRunOut) {
  [token, signInAgain] = [pass, onRunOut];
  suggest();
  say([]);
  show();
  setHidden(false);
  try {
    people = await readStaff(token);
    show();
  } catch (error) {
    console.error(error);
    say(["The staff list couldn't be loaded. Reload this page to try again."], true);
  }
}

export function closeStaff() {
  people = [];
  show();
  say([]);
  setHidden(true);
}
