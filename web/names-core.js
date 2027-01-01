// Donors can leave a first name after a gift. This says which names a page shows, and in what words. No DOM here, so Node
// can test it.
//
// A name is kept as { id, name, who, fed, day, until }. who is the pet, and fed is for how many days. For a gift to many
// pets, who is one of the words below, and fed is how many pets. until is the last day on which others see it.
import { today } from "./food-core.js";
import { plural } from "./pet-core.js";

const MANY = ["everyone", "pets", "dogs", "cats"];
const WEEK = 7; // days that a gift to many pets is named, because its food is used up after one
const NAMED = 3; // in one line. The others are only counted
const MOST_SHOWN = 300; // names that pages have to load

const list = new Intl.ListFormat("en-GB");
const isMany = ({ who }) => MANY.includes(who);
const isMadeUp = (entry) => !isMany(entry) && entry.who.length < 20; // a pet from a rescuer has an id of 20 letters

export const weekFrom = (day = today()) => day + WEEK - 1;

// The list takes only letters, spaces, hyphens and the plain apostrophe. So nobody can leave a phone number or a link.
export const tidyName = (text) => text.normalize("NFC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
export const isName = (name) => /^\p{L}[\p{L}\p{M} '-]{0,29}$/u.test(name); // the same as in firestore.rules

// The food is used up, or the week is over. Made-up pets start without food again every day.
export const isOver = (entry, day = today()) => entry.until < day || (isMadeUp(entry) && entry.day !== day);

// "Liya fed Biskut for 9 days", or "John fed 13 pets". pet is what the pet is called.
export function sentence(entry, pet) {
  const { name, who, fed } = entry;
  if (!isMany(entry)) return `${name} fed ${pet} for ${plural(fed, "day")}`;
  return `${name} fed ${who === "everyone" ? who : plural(fed, who.slice(0, -1))}`;
}

// What a donor reads before they decide.
export function offerText(entry, pet) {
  const [place, until] = isMany(entry) ? ["above the list of pets", "for a week"] : ["in the list of pets", "until that food is used up"];
  return `Would you like your name ${place}? It would say “${sentence(entry, pet)}” ${until}. A person checks each name first.`;
}

// The record for the list. If midnight has passed since the gift, the pet has eaten a part of it already.
export const toEntry = ({ id, who, fed, until }, name, day = today()) =>
  ({ id, name, who, fed: MANY.includes(who) ? fed : Math.min(fed, until - day + 1), day, until });

// Donors see their own names right away, marked with waits, and those of others once a person has checked them.
export const withMine = (shown, mine) =>
  [...mine.filter(({ id }) => !shown.some((entry) => entry.id === id)).map((entry) => ({ ...entry, waits: true })), ...shown];

const lineOf = (text, entries) => ({ text, waits: entries.some(({ waits }) => waits) });

// The line on a pet's card, such as "Liya and Tom fed Biskut for 22 days". left is how many days of food the pet has. A
// name that promises more than that is left out.
export function petLine(entries, { id, left, pet }, day = today()) {
  const these = entries.filter((entry) => entry.who === id && !isOver(entry, day) && entry.until < day + left);
  if (!these.length) return lineOf("", []);
  const names = [...new Set(these.map(({ name }) => name))];
  const shown = names.length > NAMED ? [...names.slice(0, NAMED), plural(names.length - NAMED, "other")] : names;
  const fed = these.reduce((sum, entry) => sum + entry.fed, 0);
  return lineOf(sentence({ name: list.format(shown), who: id, fed }, pet), these);
}

// The line above the list, such as "This week, John fed everyone and Mei fed 13 pets."
export function weekLine(entries, day = today()) {
  const these = entries.filter((entry) => isMany(entry) && !isOver(entry, day));
  const people = these.filter(({ name }, i) => these.findIndex((other) => other.name === name) === i); // the newest gift of each
  const parts = people.slice(0, NAMED).map((entry) => sentence(entry));
  if (people.length > NAMED) parts.push(`${plural(people.length - NAMED, "other")} gave too`);
  return lineOf(parts.length ? `This week, ${list.format(parts)}.` : "", people.slice(0, NAMED));
}

const same = (one, other) => ["id", "name", "who", "fed", "day", "until"].every((part) => one[part] === other[part]);

// What staff do with the two lists: show some of the waiting names, and remove others. Names that are over go too. New
// names wait at the end of their list, and the newest shown one is the first. This compares whole names and not only ids,
// so that nobody can put another name in the place of one that staff looked at.
export function sortNames({ waiting, shown }, { show = [], remove = [] }, day = today()) {
  const isIn = (names, entry) => names.some((other) => same(entry, other));
  const stays = (entry) => !isOver(entry, day) && !isIn(remove, entry);
  return {
    waiting: waiting.filter((entry) => stays(entry) && !isIn(show, entry)),
    shown: [...waiting.filter((entry) => isIn(show, entry)).reverse(), ...shown.filter((entry) => !isIn(show, entry))]
      .filter(stays).slice(0, MOST_SHOWN),
  };
}
