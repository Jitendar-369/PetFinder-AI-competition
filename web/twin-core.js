// Finds the example animals that look most like a photo. No DOM here, so Node can test it.
// numbers are the 384 that describe() in photo.js gives. src/make_twins.py fits everything they are compared with.

const sum = (numbers, weights, base = 0) => weights.reduce((total, w, i) => total + w * numbers[i], base);
const length = (numbers) => Math.sqrt(sum(numbers, numbers));
const cosine = (a, b) => sum(a, b) / (length(a) * length(b));
const unpack = (text) => Int8Array.from(atob(text), (letter) => letter.charCodeAt(0));

// Type is 1 for a dog and 2 for a cat, as in the listings.
export const guessType = (numbers, { base, weights }) => (sum(numbers, weights, base) > 0.5 ? 2 : 1);

// Animals of one species, most alike first. Likeness goes up to 1. The step turns a photo's numbers into ones that are
// close together for animals that look alike.
export function findTwins(numbers, animals, { bases, scales, step, points }) {
  const point = step.map((weights, i) => bases[i] + scales[i] * sum(numbers, unpack(weights)));
  return animals
    .filter(({ id }) => points[id])
    .map((animal) => ({ animal, likeness: cosine(point, unpack(points[animal.id])) }))
    .sort((a, b) => b.likeness - a.likeness);
}

// Compares a photo with the average of each common breed. A photo unlike all of them probably shows no cat or dog,
// and matching a person with an animal would be rude.
export const showsPet = (numbers, { kinds, lowest }) => kinds.some((kind) => cosine(numbers, kind) >= lowest);
