// Runs the photo model exactly as the browser does, one photo at a time, over outputs/photos.bin.
// Usage: node src/score_photos.mjs [workers] [set]. Training on these keeps the site and the study the same.
// Other sets, such as twin_photo, use the same file names with "photo" replaced.
import { closeSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import * as ort from "../web/vendor/ort.wasm.min.mjs";

const set = workerData?.set ?? process.argv[3] ?? "photo";
const at = (path) => new URL(path, import.meta.url);
const LENGTH = 224 * 224 * 3;
const WIDTH = 384;

if (isMainThread) {
  const ids = JSON.parse(readFileSync(at(`../outputs/${set}_ids.json`)));
  const workers = Number(process.argv[2] ?? 8);
  const out = new Float32Array(new SharedArrayBuffer(ids.length * WIDTH * 4));
  const start = Date.now();
  let done = 0;
  await Promise.all(Array.from({ length: workers }, (_, part) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { part, workers, count: ids.length, out, set } });
    worker.on("message", (n) => {
      done += n;
      if (done % 2000 < n) console.log(done, `${Math.round((Date.now() - start) / 1000)} s`);
    });
    worker.on("error", reject);
    worker.on("exit", (code) => (code ? reject(new Error(`worker ${part} stopped`)) : resolve()));
  })));
  writeFileSync(at(`../outputs/${set}_features.f32`), Buffer.from(out.buffer));
  console.log(`${ids.length} photos in ${Math.round((Date.now() - start) / 1000)} s`);
} else {
  const { part, workers, count, out } = workerData;
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(readFileSync(at("../web/photo-model.onnx")));
  const file = openSync(at(`../outputs/${set}s.bin`));
  const bytes = Buffer.alloc(LENGTH);
  for (let i = part, n = 1; i < count; i += workers, n++) {
    if (readSync(file, bytes, 0, LENGTH, i * LENGTH) !== LENGTH) throw new Error(`photo ${i} is cut short`);
    const run = await session.run({ pixels: new ort.Tensor("float32", Float32Array.from(bytes), [1, 224, 224, 3]) });
    out.set(run.features.data, i * WIDTH);
    if (n % 25 === 0) parentPort.postMessage(25);
  }
  closeSync(file);
}
