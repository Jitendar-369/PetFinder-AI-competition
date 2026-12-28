// Run: node --test tests/twin.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import { MODEL_BYTES } from "../web/photo.js";
import { findTwins, findWaiting, guessType, lookShowsPet, packLook, showsPet } from "../web/twin-core.js";

const at = (name) => new URL(`../web/${name}`, import.meta.url);
const read = (name) => JSON.parse(readFileSync(at(name)));

const pack = (...numbers) => btoa(String.fromCharCode(...Uint8Array.from(numbers)));

test("the most alike animal of the same species comes first", () => {
  const animals = ["far", "dog", "same", "between"].map((id) => ({ id }));
  // This step takes 1 from the first number, and doubles and flips the second.
  const cats = {
    bases: [-1, 0], scales: [0.01, 0.02], step: [pack(100, 0), pack(0, -100)],
    points: { far: pack(-30, 40), same: pack(60, -80), between: pack(100, 0) },
  };
  for (const numbers of [[4, 2], Float32Array.of(4, 2)]) { // the step makes this 3, -4
    const found = findTwins(numbers, animals, cats);
    assert.deepEqual(found.map(({ animal }) => animal.id), ["same", "between", "far"]);
    for (const [i, likeness] of [1, 0.6, -1].entries()) assert.ok(Math.abs(found[i].likeness - likeness) < 1e-6);
  }
});

test("the pet to feed looks most like the photo, or else has the twin's colours", () => {
  const match = { bases: [0, 0], scales: [0.01, 0.01], step: [pack(100, 0), pack(0, 100)] };
  const pet = (name, Color1, look) => ({ page: { name, look, animal: { Color1, Color2: 0 } } });
  const drawn = [pet("black", 1), pet("white", 7), pet("white too", 7)];
  const find = (pets, coat = [7, 0]) => {
    const { pet: { page }, by } = findWaiting([3, 4], pets, match, 0.3, coat);
    return [page.name, by];
  };
  assert.deepEqual(find([...drawn, pet("far", 7, packLook([-3, 4])), pet("near", 1, packLook([4, 5]))]), ["near", "photo"]);
  assert.deepEqual(find([...drawn, pet("other", 1, packLook([4, -4]))]), ["white", "colour"]); // the first of the two whites
  assert.deepEqual(find(drawn, [3, 0]), ["black", ""]); // nothing fits, so the first in line
  assert.equal(findWaiting([3, 4], [], match, 0.3, [7, 0]), null);
});

test("cat or dog", () => {
  const type = { base: 0.5, weights: [1, -1] };
  assert.equal(guessType([2, 1], type), 2);
  assert.equal(guessType([1, 2], type), 1);
});

test("a photo unlike every breed shows no pet", () => {
  const check = { kinds: [[1, 0, 0], [0, 10, 0]], lowest: 0.2 };
  for (const pet of [[5, 0, 0], [0, 0.1, 0.1], [1, 1, 3]]) assert.ok(showsPet(pet, check), pet.join());
  assert.ok(lookShowsPet(packLook([5, 0, 0]), check) && !lookShowsPet(packLook([0, 0, 3]), check));
  for (const other of [[0, 0, 3], [-1, -1, 0], [0.1, 0.1, 1]]) assert.ok(!showsPet(other, check), other.join());
});

test("the progress bar knows how big the model is", () => {
  assert.equal(statSync(at("photo-model.onnx")).size, MODEL_BYTES);
});

// The photos aren't in the repository, so these run only after src/make_twins.py.
const skip = !existsSync(at("twins/animals.json")) && "web/twins isn't here";
const { animals } = skip ? {} : read("twins/animals.json");
const matching = skip ? null : read("twins/matching.json");

test("the example animals hold only what the page shows", { skip }, () => {
  const site = read("site-data.json");
  for (const type of [1, 2]) {
    const ids = animals.filter(({ Type }) => Type === type).map(({ id }) => id);
    assert.equal(ids.length, 50); // as twin.html says
    assert.deepEqual(Object.keys(matching.match[type].points), ids);
  }
  for (const key of ["id", "name"]) assert.equal(new Set(animals.map((a) => a[key].toLowerCase())).size, 100, key);
  for (const animal of animals) {
    assert.deepEqual(Object.keys(animal), ["id", "name", "Type", "Age", "coat", "breed", "state"]);
    assert.ok(animal.coat.length === 2 && animal.coat[0] >= 1 && animal.coat.every((c) => c >= 0 && c <= 7), animal.id);
    assert.ok(site.breeds.some(({ name, type }) => name === animal.breed && type === animal.Type), animal.breed);
    assert.ok(site.states.some(({ name }) => name === animal.state), animal.state);
  }
});

test("the example photos are small and carry no hidden data", { skip }, () => {
  for (const id of ["all", ...[...animals, ...matching.samples].map((animal) => animal.id)]) {
    const photo = readFileSync(at(`twins/${id}.jpg`));
    assert.ok(photo.length < (id === "all" ? 300000 : 60000), id);
    let position = 2;
    for (let marker; (marker = photo[position + 1]) !== 0xda; position += 2 + photo.readUInt16BE(position + 2)) {
      assert.equal(photo[position], 0xff, id);
      const hidden = marker === 0xfe || (marker > 0xe0 && marker <= 0xef); // comments, location, camera, thumbnails
      assert.ok(!hidden, `${id} has part ${marker.toString(16)}`);
    }
  }
});

test("each sample photo finds the close twin that src/make_twins.py found", { skip }, () => {
  for (const { Type, numbers, twin, likeness } of matching.samples) {
    assert.equal(numbers.length, 384);
    assert.ok(showsPet(numbers, matching));
    assert.equal(guessType(numbers, matching.type), Type);
    const [first] = findTwins(numbers, animals, matching.match[Type]);
    assert.equal(first.animal.id, twin);
    assert.ok(Math.abs(first.likeness - likeness) < 0.01 && likeness >= matching.close, `${twin} ${first.likeness}`);
  }
});
