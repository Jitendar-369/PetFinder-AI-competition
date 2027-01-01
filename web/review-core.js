// What staff need to know about a pet on review.html. No DOM here, so Node can test it.
import { hasContact } from "./abuse.js";
import { dateText, today } from "./food-core.js";
import { REASONS, stateOf } from "./mine-core.js";
import { isFresh, plural } from "./pet-core.js";

const LONG = 90; // days. A pet that has waited this long goes to the front of the line
const LABELS = {
  Type: "species", Breed1: "breed", Breed2: "second breed", Gender: "sex", Color1: "main colour", Color2: "second colour",
  Color3: "third colour", MaturitySize: "adult size", FurLength: "fur length", Vaccinated: "vaccination", Dewormed: "deworming",
  Sterilized: "sterilisation", Health: "condition", Quantity: "number of animals", Fee: "fee", State: "state",
  VideoAmt: "number of videos", PhotoAmt: "number of photos", Age: "age",
};

// A photo's 256 bits as 64 letters and digits, which the list keeps to compare later photos with.
export const toPrint = (bits) => (bits ? bits.join("").replace(/[01]{4}/g, (four) => parseInt(four, 2).toString(16)) : "");
export const fromPrint = (print) =>
  (print ? Array.from(print, (letter) => parseInt(letter, 16).toString(2).padStart(4, "0")).join("").split("").map(Number) : null);

// Pets that donors haven't seen yet.
export const isNew = ({ shown, home, check = !home }) => check && !shown;

export function groupOf(pet, day = today()) {
  if (isNew(pet) || (pet.shown && (pet.check || pet.reported))) return "check";
  return pet.shown && isFresh(pet, day) ? "listed" : "rest";
}

// The details that staff look at: the new ones, if the rescuer sent a correction.
export const detailsOf = (pet) => (pet.check && pet.fix ? { ...pet, ...pet.fix } : pet);

export function statusOf(pet, day = today()) {
  return {
    new: "New", changed: "A correction. Donors still see the old details", listed: "Donors see it",
    returned: "Sent back to the rescuer", off: "The rescuer took it off the list", home: "Found a home",
    old: `Off the list, because nobody has said since ${dateText(pet.seen)} that it still waits`,
  }[stateOf(pet, day)];
}

// What a correction changes, in words.
export function changesOf(pet, features) {
  if (!pet.check || !pet.fix) return "";
  const { fix } = pet;
  const [old, now] = [pet, fix].map(({ listing }) => String(listing).split("_"));
  const parts = [
    fix.name !== pet.name && "name", fix.story !== pet.story && "story",
    fix.since !== pet.since && `waiting since ${dateText(fix.since)} instead of ${dateText(pet.since)}`,
    ...features.map((feature, i) => old[i] !== now[i] && LABELS[feature]),
  ].filter(Boolean);
  return parts.length ? `Changed: ${parts.join(", ")}.` : "The details are the same. Look at the photo.";
}

// What looks odd without comparing the pet to others. page comes from readPet, or is null if the details can't be read.
export function alarmsOf(pet, page, seesPet = true, day = today()) {
  const { name = "", story = "", sent } = detailsOf(pet);
  const before = (page?.waited ?? 0) - (day - sent);
  return [
    pet.check && REASONS[pet.why] && `It was sent back before. ${REASONS[pet.why]}`,
    pet.reported && `Visitors reported it ${pet.reported === 1 ? "once" : plural(pet.reported, "time")}.`,
    [name, story].some(hasContact) && "The text has a long number, a mail address or a link. Donors should pay only through the site.",
    !seesPet && "The AI sees no cat or dog in the photo.",
    before >= LONG && `It says it had already waited ${plural(before, "day")} when it was sent. That puts it at the front of the line.`,
  ].filter(Boolean);
}
