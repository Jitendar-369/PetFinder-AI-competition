// Ids and locks for the pets that rescuers send. No DOM here, so Node can test it.
// SHA-256 is written out, because the browser's own version is too slow for so many tries.

const primes = [];
for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
const fraction = (x) => ((x % 1) * 2 ** 32) | 0;
const START = Int32Array.from(primes.slice(0, 8), (p) => fraction(Math.sqrt(p)));
const STEPS = Int32Array.from(primes, (p) => fraction(Math.cbrt(p)));

const w = new Int32Array(64);
const turn = (x, by) => (x >>> by) | (x << (32 - by));

// Mixes one block of 16 numbers into the state, as the standard says (FIPS 180-4).
function mix(state, block) {
  for (let i = 0; i < 16; i++) w[i] = block[i];
  for (let i = 16; i < 64; i++) {
    const x = w[i - 15];
    const y = w[i - 2];
    w[i] = w[i - 16] + (turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)) + w[i - 7] + (turn(y, 17) ^ turn(y, 19) ^ (y >>> 10));
  }
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i++) {
    const one = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + STEPS[i] + w[i]) | 0;
    const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + one) | 0;
    d = c;
    c = b;
    b = a;
    a = (one + two) | 0;
  }
  state[0] += a;
  state[1] += b;
  state[2] += c;
  state[3] += d;
  state[4] += e;
  state[5] += f;
  state[6] += g;
  state[7] += h;
}

function toBlocks(text) {
  const bytes = new TextEncoder().encode(text);
  const view = new DataView(new ArrayBuffer(Math.ceil((bytes.length + 9) / 64) * 64));
  bytes.forEach((byte, i) => view.setUint8(i, byte));
  view.setUint8(bytes.length, 0x80);
  view.setUint32(view.byteLength - 4, bytes.length * 8);
  return Int32Array.from({ length: view.byteLength / 4 }, (_, i) => view.getInt32(i * 4));
}

export function sha256(text) {
  const state = START.slice();
  const blocks = toBlocks(text);
  for (let at = 0; at < blocks.length; at += 16) mix(state, blocks.subarray(at, at + 16));
  return Array.from(state, (n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz234567";
export const letters = (count) =>
  Array.from(crypto.getRandomValues(new Uint8Array(count)), (n) => LETTERS[n & 31]).join("");

const AT_ONCE = 4000; // tries before the page gets a moment for other things

// setTimeout would wait a little longer each time, and up to a second in a tab that isn't in front.
const pause = () => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    resolve();
  };
  port2.postMessage(null);
});

// The list takes only an id whose hash starts with some zeros. With four, a device has to try about 65,000, which takes a
// second or two on a slow phone. A bot has to do the same work for every pet it sends. The first 14 letters are random,
// and the last 6 count up.
export async function newId(zeros) {
  const start = letters(14);
  const block = toBlocks(start.padEnd(20, "a"));
  const state = new Int32Array(8);
  const letter = (n, place) => LETTERS.charCodeAt((n >>> (place * 5)) & 31);
  for (let n = 0; ; n++) {
    if (n % AT_ONCE === 0) await pause();
    block[3] = (block[3] & 0xffff0000) | (letter(n, 5) << 8) | letter(n, 4);
    block[4] = (letter(n, 3) << 24) | (letter(n, 2) << 16) | (letter(n, 1) << 8) | letter(n, 0);
    state.set(START);
    mix(state, block);
    if (state[0] >>> (32 - zeros * 4)) continue;
    return start + [5, 4, 3, 2, 1, 0].map((place) => String.fromCharCode(letter(n, place))).join("");
  }
}

const LINKS = 1000; // how often a pet can be changed

// A chain of texts, in which each one is the hash of the one before. It starts with the secret of the rescuer's device,
// and its end is the pet's lock on the list.
function chain(key) {
  const links = [key];
  while (links.length <= LINKS) links.push(sha256(links.at(-1)));
  return links;
}

export const firstLock = (key) => chain(key).at(-1);

// The text that opens a lock is the one before it in the chain. It then becomes the pet's new lock. So it works only
// once, and whoever sees it can't work out the next one.
export function openerOf(lock, key) {
  const links = chain(key);
  const at = links.indexOf(lock);
  if (at < 2) throw new Error("This device can't change this pet");
  return links[at - 1];
}
