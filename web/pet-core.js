// A pet's details, its link, and the words donors read. No DOM here, so Node can test it.
import { today } from "./food-core.js";

export const STORY_LIMIT = 400;
const NAME_LIMIT = 80;
const LONG_WAIT = 90; // days
export const FRESH = 60; // days that a pet stays on the list after its rescuer last said that it still waits

export function shorten(text, limit = STORY_LIMIT) {
  const characters = [...text.trim()];
  if (characters.length <= limit) return characters.join("");
  const cut = characters.slice(0, limit - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > limit / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export const isFresh = ({ seen }, day = today()) => seen === undefined || day - seen <= FRESH;

// No animal has waited longer than it has lived. Its age is in whole months, so this allows for one more.
export const longestWait = (months) => (months + 1) * 31;

// The numbers the model reads, in its order, as one short text.
export const packListing = (features, animal) => features.map((f) => animal[f]).join("_");

// Anyone can write a link or send a pet, so every value is checked. Returns null if anything is off. sent is the day a pet
// came to the list, when it was as old as it says.
export function readPet({ listing, name = "", story = "", since = today(), sent = today(), ...rest }, features, site) {
  const values = String(listing).split("_");
  if (values.length !== features.length || !values.every((v) => /^\d{1,5}$/.test(v))) return null;

  const animal = Object.fromEntries(features.map((f, i) => [f, Number(values[i])]));
  const breed = site.breeds.find((b) => b.id === animal.Breed1);
  const state = site.states.find((s) => s.id === animal.State);
  const inRange =
    [1, 2].includes(animal.Type) && animal.Age <= 255 && animal.Quantity >= 1 && animal.Quantity <= 20;
  if (!inRange || !breed || breed.type !== animal.Type || !state || !Number.isInteger(since)) return null;

  const start = Math.max(since, sent - longestWait(animal.Age));
  const waited = Math.max(0, today() - start); // a clock that is a little off must not hide a pet
  return {
    ...rest, animal, waited, breed: breed.name, state: state.name, name: shorten(name, NAME_LIMIT), story: shorten(story),
  };
}

// Without the shared list, the whole page lives in the part of the link after "#", which browsers don't send anywhere.
export function encodeLink(features, animal, name, story, since) {
  const params = new URLSearchParams({ a: packListing(features, animal), s: shorten(story) });
  if (animal.HasName) params.set("n", name.trim());
  if (since !== undefined) params.set("w", since);
  return `#${params}`;
}

export function decodeLink(hash, features, site) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const since = params.get("w");
  if (since !== null && !/^\d{1,5}$/.test(since)) return null;
  return readPet({
    listing: params.get("a") ?? "", name: params.get("n") ?? "", story: params.get("s") ?? "",
    ...(since !== null && { since: Number(since) }),
  }, features, site);
}

export const upperFirst = (text) => text[0].toUpperCase() + text.slice(1);
export const speciesOf = ({ Type }) => (Type === 1 ? "dog" : "cat");
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function ageText(months) {
  if (months === 0) return "under a month old";
  return months < 24 ? `${plural(months, "month")} old` : `${plural(Math.floor(months / 12), "year")} old`;
}

export function callName({ name, animal }) {
  if (name) return name;
  return animal.Quantity > 1 ? `these ${animal.Quantity} ${speciesOf(animal)}s` : `this ${speciesOf(animal)}`;
}

// For example "Mixed Breed, 2 years old, Selangor".
export function factsText({ animal, breed, state }) {
  const group = animal.Quantity > 1 ? `${animal.Quantity} ${speciesOf(animal)}s, ` : "";
  return `${group}${breed}, ${ageText(animal.Age)}, ${state}`;
}

// How long the pet has waited, and the model's guess for the rest, in plain words. In the training data an animal was
// either adopted within 90 days or still waiting after 100, so "3 months" is right both ways.
export function waitWords({ waited }, risk) {
  const so = waited ? `Has waited ${plural(waited, "day")} for a home` : "Just started waiting for a home";
  const percent = Math.round(risk * 100);
  if (waited >= LONG_WAIT) return { so, next: "", chance: "" };
  if (percent <= 40) return { so, next: "Will probably find one within 3 months", chance: `${100 - percent}% chance` };
  return { so, next: `${percent >= 60 ? "Will probably" : "Could"} wait over 3 months in all`, chance: `${percent}% chance` };
}
