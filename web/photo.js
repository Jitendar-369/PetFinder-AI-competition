// Turns a photo into the photo score, on this device. The model downloads only when it is first needed.

export const SIZE = 224;
export const DOWNLOAD_MB = 25; // photo-model.onnx and the files in vendor/, as GitHub Pages compresses them
const LONG_SIDE = 1024;

function shares(length) {
  return Array.from({ length: SIZE }, (_, i) => {
    const [from, to] = [(i * length) / SIZE, ((i + 1) * length) / SIZE];
    const list = [];
    for (let p = Math.floor(from); p < Math.min(Math.ceil(to), length); p++) {
      const overlap = Math.min(to, p + 1) - Math.max(from, p);
      if (overlap > 0) list.push([p, (overlap * SIZE) / length]);
    }
    return list;
  });
}

// Area average down to 224 x 224. Must match shrink in src/export_photo_model.py.
export function shrink(rgba, width, height) {
  const rows = new Float64Array(SIZE * width * 3);
  shares(height).forEach((list, y) => {
    for (const [from, share] of list) {
      for (let x = 0; x < width; x++) {
        for (let c = 0; c < 3; c++) rows[(y * width + x) * 3 + c] += share * rgba[(from * width + x) * 4 + c];
      }
    }
  });
  const out = new Float32Array(SIZE * SIZE * 3);
  shares(width).forEach((list, x) => {
    for (let y = 0; y < SIZE; y++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (const [from, share] of list) sum += share * rows[(y * width + from) * 3 + c];
        out[(y * SIZE + x) * 3 + c] = Math.min(255, Math.floor(sum + 0.5 + 1e-6));
      }
    }
  });
  return out;
}

export function scoreFrom(features, { base, weights }) {
  const score = weights.reduce((sum, w, i) => sum + w * features[i], base);
  return Math.round(Math.min(1, Math.max(0, score)) * 1000) / 1000;
}

let loading;
let ready = false;
export const modelReady = () => ready;

function loadModel() {
  loading ??= (async () => {
    const ort = await import("./vendor/ort.wasm.min.mjs");
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = new URL("./vendor/", import.meta.url).href;
    const session = await ort.InferenceSession.create(new URL("./photo-model.onnx", import.meta.url).href);
    ready = true;
    return { ort, session };
  })();
  loading.catch(() => { loading = null; }); // so a second try can work
  return loading;
}

async function readPixels(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return shrink(data, width, height);
}

export async function photoScore(file, head) {
  const pixels = await readPixels(file);
  const { ort, session } = await loadModel();
  const { features } = await session.run({ pixels: new ort.Tensor("float32", pixels, [1, SIZE, SIZE, 3]) });
  return scoreFrom(features.data, head);
}
