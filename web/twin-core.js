// Finds the example animals that look most like a photo. No DOM here, so Node can test it.
// numbers are the 384 that describe() in photo.js gives. src/make_twins.py fits everything they are compared with.

const sum = (numbers, weights, base = 0) => weights.reduce((total, w, i) => total + w * numbers[i], base);
const length = (numbers) => Math.sqrt(sum(numbers, numbers));
const cosine = (a, b) => sum(a, b) / (length(a) * length(b));
const unpack = (text) => Int8Array.from(atob(text), (letter) => letter.charCodeAt(0));

// Type is 1 for a dog and 2 for a cat, as in the listings.
export const guessType = (numbers, { base, weights }) => (sum(numbers, weights, base) > 0.5 ? 2 : 1);

// Turns a photo's numbers into ones that are close together for animals that look alike.
const toPoint = (numbers, { bases, scales, step }) =>
  step.map((weights, i) => bases[i] + scales[i] * sum(numbers, unpack(weights)));

// Animals of one species, most alike first. Likeness goes up to 1.
export function findTwins(numbers, animals, match) {
  const { points } = match;
  const point = toPoint(numbers, match);
  return animals
    .filter(({ id }) => points[id])
    .map((animal) => ({ animal, likeness: cosine(point, unpack(points[animal.id])) }))
    .sort((a, b) => b.likeness - a.likeness);
}

// A pet on the shared list keeps the numbers of its photo as 384 small whole numbers, ten times as big.
export const packLook = (numbers) =>
  btoa(String.fromCharCode(...Uint8Array.from(numbers, (n) => Math.max(-127, Math.min(127, Math.round(n * 10))))));
export const unpackLook = (look) => Array.from(unpack(look), (n) => n / 10);

// The pet waiting for a home now that looks most like the photo. Pets with a photo are compared by it. If none is close,
// it goes by coat colours. coat has those of the closest past listing. pets come from rankAnimals, so ties go to the one
// that needs food most.
export function findWaiting(numbers, pets, match, close, coat) {
  const point = toPoint(numbers, match);
  const likeness = ({ page: { look } }) => (look ? cosine(point, toPoint(unpackLook(look), match)) : -1);
  const colours = ({ page: { animal: { Color1, Color2 } } }) =>
    (Color1 === coat[0] ? 2 : 0) + (coat.includes(Color1) || coat.includes(Color2) ? 1 : 0);
  const best = (score) => pets.reduce((top, pet) => (top && score(top) >= score(pet) ? top : pet), null);
  const alike = best(likeness);
  if (alike && likeness(alike) >= close) return { pet: alike, by: "photo" };
  const coloured = best(colours);
  return coloured && { pet: coloured, by: colours(coloured) >= 2 ? "colour" : "" };
}

// Compares a photo with the average of each common breed. A photo unlike all of them probably shows no cat or dog,
// and matching a person with an animal would be rude.
export const showsPet = (numbers, { kinds, lowest }) => kinds.some((kind) => cosine(numbers, kind) >= lowest);
export const lookShowsPet = (look, matching) => showsPet(unpackLook(look), matching);
