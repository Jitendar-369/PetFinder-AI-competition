// Run: node --test tests/twin.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import { MODEL_BYTES } from "../web/photo.js";
import { findTwins, guessType, showsPet } from "../web/twin-core.js";

const at = (name) => new URL(`../web/${name}`, import.meta.url);
const read = (name) => JSON.parse(readFileSync(at(name)));

test("the most alike animal of the same species comes first", () => {
  const animals = [
    { id: "cat far", Type: 2, base: 0, weights: [0, 1] },
    { id: "dog", Type: 1, base: 50, weights: [9, 9] },
    { id: "cat near", Type: 2, base: 0, weights: [3, 0] },
    { id: "cat between", Type: 2, base: 2, weights: [0, 0] },
  ];
  assert.deepEqual(findTwins([1, 1], animals, 2).map(({ id }) => id), ["cat near", "cat between", "cat far"]);
  assert.deepEqual(findTwins(Float32Array.of(1, 1), animals, 1).map(({ id }) => id), ["dog"]);
});

test("cat or dog", () => {
  const type = { base: 0.5, weights: [1, -1] };
  assert.equal(guessType([2, 1], type), 2);
  assert.equal(guessType([1, 2], type), 1);
});

test("a photo unlike every breed shows no pet", () => {
  const check = { kinds: [[1, 0, 0], [0, 10, 0]], lowest: 0.2 };
  for (const pet of [[5, 0, 0], [0, 0.1, 0.1], [1, 1, 3]]) assert.ok(showsPet(pet, check), pet.join());
  for (const other of [[0, 0, 3], [-1, -1, 0], [0.1, 0.1, 1]]) assert.ok(!showsPet(other, check), other.join());
});

test("the progress bar knows how big the model is", () => {
  assert.equal(statSync(at("photo-model.onnx")).size, MODEL_BYTES);
});

// The photos aren't in the repository, so these run only after src/make_twins.py.
const skip = !existsSync(at("twins/animals.json")) && "web/twins isn't here";
const data = skip ? null : read("twins/animals.json");

test("the example animals hold only what the page shows", { skip }, () => {
  const site = read("site-data.json");
  for (const type of [1, 2]) assert.equal(data.animals.filter(({ Type }) => Type === type).length, 14); // as twin.html says
  for (const key of ["id", "name"]) assert.equal(new Set(data.animals.map((a) => a[key])).size, 28, key);
  for (const animal of data.animals) {
    assert.deepEqual(Object.keys(animal), ["id", "name", "Type", "Age", "coat", "breed", "state", "base", "weights"]);
    assert.ok(animal.coat.length === 2 && animal.coat[0] >= 1 && animal.coat.every((c) => c >= 0 && c <= 7), animal.id);
    assert.equal(animal.weights.length, 384);
    assert.ok(site.breeds.some(({ name, type }) => name === animal.breed && type === animal.Type), animal.breed);
    assert.ok(site.states.some(({ name }) => name === animal.state), animal.state);
  }
});

test("the example photos are small and carry no hidden data", { skip }, () => {
  for (const { id } of [...data.animals, ...data.samples]) {
    const photo = readFileSync(at(`twins/${id}.jpg`));
    assert.ok(photo.length < 60000, id);
    let position = 2;
    for (let marker; (marker = photo[position + 1]) !== 0xda; position += 2 + photo.readUInt16BE(position + 2)) {
      assert.equal(photo[position], 0xff, id);
      const hidden = marker === 0xfe || (marker > 0xe0 && marker <= 0xef); // comments, location, camera, thumbnails
      assert.ok(!hidden, `${id} has part ${marker.toString(16)}`);
    }
  }
});

test("each sample photo finds animals of its own species", { skip }, () => {
  for (const { Type, numbers } of data.samples) {
    assert.equal(numbers.length, 384);
    assert.ok(showsPet(numbers, data));
    assert.equal(guessType(numbers, data.type), Type);
  }
});
