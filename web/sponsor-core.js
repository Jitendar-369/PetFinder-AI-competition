// Donation maths and the self-contained sponsor link. No DOM here, so Node can test it.

export const MIN_GIFT = 10;
export const MAX_GIFT = 1000;
export const STORY_LIMIT = 400;

const DAYS_PER_MONTH = 30;

// Amounts in RM. Works in sen to avoid floating point drift.
export function afterFee(amount, method, prices) {
  const rate = prices.payment[method];
  const giftSen = Math.round(amount * 100);
  const feeSen = Math.round(rate.fixed * 100 + (giftSen * rate.percent) / 100);
  return { fee: feeSen / 100, net: (giftSen - feeSen) / 100 };
}

export function breakdown(amount, method, animal, prices) {
  const { fee, net } = afterFee(amount, method, prices);
  const daily = prices.monthly_care[animal.Type === 1 ? "dog" : "cat"] / DAYS_PER_MONTH;
  return { fee, net, days: net / (daily * animal.Quantity) };
}

export function daysText(days) {
  if (days < 1) return "less than a day";
  const whole = Math.round(days);
  return `about ${whole} ${whole === 1 ? "day" : "days"}`;
}

export function shorten(text, limit = STORY_LIMIT) {
  const characters = [...text.trim()];
  if (characters.length <= limit) return characters.join("");
  const cut = characters.slice(0, limit - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > limit / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// The whole page lives in the part of the link after "#", which browsers don't send to the server.
// photoScore is the number from photo.js, or null when no photo was read.
export function encodeLink(features, animal, name, story, photoScore = null) {
  const params = new URLSearchParams({ a: features.map((f) => animal[f]).join("_"), s: shorten(story) });
  if (animal.HasName) params.set("n", name.trim());
  if (photoScore !== null) params.set("p", Math.round(photoScore * 1000));
  return `#${params}`;
}

// Anyone can write a link, so every value is checked. Returns null if anything is off.
export function decodeLink(hash, features, site) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const values = (params.get("a") ?? "").split("_");
  if (values.length !== features.length || !values.every((v) => /^\d{1,5}$/.test(v))) return null;

  const animal = Object.fromEntries(features.map((f, i) => [f, Number(values[i])]));
  const breed = site.breeds.find((b) => b.id === animal.Breed1);
  const state = site.states.find((s) => s.id === animal.State);
  const inRange =
    [1, 2].includes(animal.Type) && animal.Age <= 255 && animal.Quantity >= 1 && animal.Quantity <= 20;
  if (!inRange || !breed || breed.type !== animal.Type || !state) return null;

  const photo = params.get("p");
  if (photo !== null && !(/^\d{1,4}$/.test(photo) && Number(photo) <= 1000)) return null;

  return {
    animal,
    photoScore: photo === null ? null : Number(photo) / 1000,
    breed: breed.name,
    state: state.name,
    name: shorten(params.get("n") ?? "", 80),
    story: shorten(params.get("s") ?? ""),
  };
}

export function ageText(months) {
  if (months === 0) return "under a month old";
  const [n, unit] = months < 24 ? [months, "month"] : [Math.floor(months / 12), "year"];
  return `${n} ${unit}${n === 1 ? "" : "s"} old`;
}

export function callName({ name, animal }) {
  const species = animal.Type === 1 ? "dog" : "cat";
  return name || (animal.Quantity > 1 ? `these ${animal.Quantity} ${species}s` : `this ${species}`);
}

export const upperFirst = (text) => text[0].toUpperCase() + text.slice(1);

// The model's chance of a wait over 100 days, in plain words for donors. In the training data an animal was either
// adopted within 90 days or still waiting after 100, so "3 months" is right both ways.
export function waitWords({ name, animal }, risk) {
  const group = animal.Quantity > 1;
  const who = upperFirst(callName({ name: group ? "" : name, animal }));
  const percent = Math.round(risk * 100);
  const soon = percent <= 40;
  const future = soon
    ? "will probably find a home within 3 months"
    : `${percent >= 60 ? "will probably" : "could"} wait over 3 months for a home`;
  const care = `${group ? "need" : "needs"} food and care every day until then.`;
  return {
    title: upperFirst(future),
    detail: `${who} ${soon ? "still " : ""}${care}`,
    sentence: `${who} ${future} (${soon ? 100 - percent : percent}% chance)${soon ? ", but still" : " and"} ${care}`,
  };
}
