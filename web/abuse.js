// Finds photos and stories that were used before. No DOM here, so Node can test it.
// Limits come from src/validate_abuse.py.

export const PHOTO_LIMIT = 40; // of 256 bits
export const TEXT_LIMIT = 0.3;

const GRID_W = 17;
const GRID_H = 16;
const GRAM = 5;
const MIN_TEXT = 60;
const STORY_LIMIT = 400;
const PLAIN_BITS = 10;

// rgba: pixel bytes, as in ImageData.data. Must match fingerprint in src/validate_abuse.py.
// Returns 256 bits, or null if the picture is too plain to compare.
export function photoBits(rgba, width, height) {
  if (width < GRID_W || height < GRID_H) return null;
  const blocks = new Float64Array(GRID_W * GRID_H);
  for (let by = 0; by < GRID_H; by++) {
    const top = Math.floor((by * height) / GRID_H);
    const bottom = Math.floor(((by + 1) * height) / GRID_H);
    for (let bx = 0; bx < GRID_W; bx++) {
      const left = Math.floor((bx * width) / GRID_W);
      const right = Math.floor(((bx + 1) * width) / GRID_W);
      let sum = 0;
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = (y * width + x) * 4;
          sum += 299 * rgba[i] + 587 * rgba[i + 1] + 114 * rgba[i + 2];
        }
      }
      blocks[by * GRID_W + bx] = sum / ((bottom - top) * (right - left));
    }
  }
  const bits = [];
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W - 1; x++) bits.push(blocks[y * GRID_W + x] > blocks[y * GRID_W + x + 1] ? 1 : 0);
  }
  const on = bits.reduce((a, b) => a + b, 0);
  return on < PLAIN_BITS || on > bits.length - PLAIN_BITS ? null : bits;
}

export const photoDistance = (a, b) => a.reduce((n, bit, i) => n + (bit !== b[i] ? 1 : 0), 0);

// Must match grams in src/validate_abuse.py.
export function textGrams(text) {
  const start = [...text].slice(0, STORY_LIMIT).join("");
  const clean = [...start.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")];
  const grams = new Set();
  if (clean.length < MIN_TEXT) return grams;
  for (let i = 0; i + GRAM <= clean.length; i++) grams.add(clean.slice(i, i + GRAM).join(""));
  return grams;
}

export function textOverlap(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared += 1;
  return shared / (a.size + b.size - shared);
}

// Phone numbers, bank accounts, mail addresses and links. A story doesn't need them, and a cheat would use them to get
// money outside the site.
export const hasContact = (text) => /(?:[0-9][\s.()-]{0,2}){9}|@|https?:|www\.|\bwa\.me/i.test(text.normalize("NFKC"));

// entries: [{ bits, grams, hasPhoto }]. Returns one list of findings per entry.
export function findReuse(entries) {
  return entries.map((entry, i) => {
    const findings = [];
    entries.forEach((other, j) => {
      if (i === j) return;
      if (entry.bits && other.bits && photoDistance(entry.bits, other.bits) <= PHOTO_LIMIT) {
        findings.push({ kind: "photo", other: j });
      }
      const overlap = textOverlap(entry.grams, other.grams);
      if (overlap >= TEXT_LIMIT) findings.push({ kind: "text", other: j, overlap });
    });
    if (!entry.hasPhoto) findings.push({ kind: "no-photo" });
    else if (!entry.bits) findings.push({ kind: "plain-photo" });
    return findings;
  });
}
