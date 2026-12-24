// Finds the example animals that look most like a photo. No DOM here, so Node can test it.
// numbers are the 384 that describe() in photo.js gives. src/make_twins.py fits everything they are compared with.

const sum = (numbers, weights, base = 0) => weights.reduce((total, w, i) => total + w * numbers[i], base);

// Type is 1 for a dog and 2 for a cat, as in the listings.
export const guessType = (numbers, { base, weights }) => (sum(numbers, weights, base) > 0.5 ? 2 : 1);

// Animals of one species, most alike first.
export const findTwins = (numbers, animals, type) =>
  animals
    .filter((animal) => animal.Type === type)
    .map((animal) => ({ animal, score: sum(numbers, animal.weights, animal.base) }))
    .sort((a, b) => b.score - a.score)
    .map(({ animal }) => animal);

// Compares a photo with the average of each common breed. A photo unlike all of them probably shows no cat or dog,
// and matching a person with an animal would be rude.
export function showsPet(numbers, { kinds, lowest }) {
  const length = Math.sqrt(sum(numbers, numbers));
  return kinds.some((kind) => sum(numbers, kind) / (length * Math.sqrt(sum(kind, kind))) >= lowest);
}
