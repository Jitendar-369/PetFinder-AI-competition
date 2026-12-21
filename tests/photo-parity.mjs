// Checks photo scoring in JavaScript against Python, on decoded photos in outputs/ (not in Git).
import { readFileSync } from "node:fs";
import { predictRisk } from "../web/model.js";
import { scoreFrom, shrink, SIZE } from "../web/photo.js";
import * as ort from "../web/vendor/ort.wasm.min.mjs";

const at = (path) => new URL(path, import.meta.url);
const json = (path) => JSON.parse(readFileSync(at(path)));
const model = json("../web/photo-trees.json");
const { rows, expected, photo_features: known, photo_scores: scores } = json("../outputs/photo_parity.json");

const trees = Math.max(...rows.map((row, i) => Math.abs(predictRisk(model, row) - expected[i])));
const heads = Math.max(...known.map((f, i) => Math.abs(scoreFrom(f, model.photo) - scores[i])));

ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(readFileSync(at("../web/photo-model.onnx")));
let pixelGap = 0;
const gaps = [];
const start = Date.now();
const photos = json("../outputs/photo_pixels/meta.json");
const all = new Float32Array(readFileSync(at("../outputs/photo_features.f32")).buffer);
for (const { k, width, height } of photos) {
  const features = all.subarray(k * 384, (k + 1) * 384);
  const small = shrink(readFileSync(at(`../outputs/photo_pixels/${k}.rgba`)), width, height);
  readFileSync(at(`../outputs/photo_pixels/${k}.small`)).forEach((v, i) => { pixelGap = Math.max(pixelGap, Math.abs(v - small[i])); });
  const run = await session.run({ pixels: new ort.Tensor("float32", small, [1, SIZE, SIZE, 3]) });
  gaps.push(Math.abs(scoreFrom(run.features.data, model.photo) - scoreFrom(features, model.photo)));
}
gaps.sort((a, b) => a - b);
const [middle, worst] = [gaps[gaps.length >> 1], gaps.at(-1)];
console.log(`trees=${trees.toExponential(1)} head=${heads} pixels=${pixelGap} photo_score: median=${middle} worst=${worst} ms_per_photo=${Math.round((Date.now() - start) / photos.length)}`);
if (!(trees < 1e-9 && heads <= 0.001 && pixelGap === 0 && worst <= 0.001)) process.exit(1);
