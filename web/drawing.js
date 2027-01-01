// Draws made-up cats and dogs, their food and their garden, so no real animal appears in these pictures.

// Coat colours by the ids in site-data.json: black, brown, golden, yellow, cream, gray, white. The second of each is a
// little different, for the belly and paws of a pet with one colour.
const COATS = {
  1: ["#33302f", "#4b4643"], 2: ["#7a4b25", "#906039"], 3: ["#c9822f", "#dc9f55"], 4: ["#d9b45a", "#e8cb84"],
  5: ["#e3cfa8", "#f0e2c6"], 6: ["#7d858c", "#969ea5"], 7: ["#f7f5f0", "#e2ded3"],
};
const SCENES = [["#dfe9c8", "#8fae72"], ["#f3dcc0", "#c98f63"], ["#cfe0ee", "#6f94b5"], ["#eadff0", "#a58bb8"]];
const [DARK, AMBER, PINK] = ["#14181c", "#e9c46a", "#e77c8e"];

export const FEET = 340; // how far below the middle of its head a drawn pet sits
export const WIDTH = 270; // of a drawn pet, without its tail

function oval(ctx, x, y, rx, ry, color, turn = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  ctx.fill();
}

// A tail is a row of short pieces: [length, turn from the piece before, how much a wag bends it].
const TAILS = {
  1: { from: [84, 258], width: 34, pieces: [[78, -0.3, 0.22], [64, -0.5, 0.4], [50, -0.25, 0.4]] },
  2: { from: [84, 280], width: 25, pieces: [[78, -0.1, 0.1], [70, -0.9, 0.2], [62, -0.55, 0.3], [44, 0.95, 0.4]] },
};

function drawTail(ctx, type, color, wag, lag) {
  const { from, width, pieces } = TAILS[type];
  let [x, y] = from;
  let turn = 0;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, y);
  pieces.forEach(([length, bend, swing], i) => {
    turn += bend + swing * (i ? lag : wag); // the tip follows a moment after the root
    const [nextX, nextY] = [x + Math.cos(turn) * length, y + Math.sin(turn) * length];
    if (i) ctx.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
    [x, y] = [nextX, nextY];
  });
  ctx.lineTo(x, y);
  ctx.stroke();
}

function drawEye(ctx, x, y, amber, shut) {
  if (shut) { // a happy, closed eye
    ctx.strokeStyle = amber ? AMBER : DARK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(x, y + 6, 12, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    return;
  }
  oval(ctx, x, y, 11, 13, amber ? AMBER : DARK);
  if (amber) oval(ctx, x, y, 5, 9, DARK);
  oval(ctx, x - 3, y - 5, 3.5, 3.5, "#ffffff");
}

// The second colour, or a lighter shade of the first.
const patchOf = ({ Color1, Color2 }) => (Color2 && Color2 !== Color1 ? COATS[Color2][0] : COATS[Color1][1]);

function drawBody(ctx, pet) {
  const patch = patchOf(pet);
  oval(ctx, 0, 190, 125, 150, COATS[pet.Color1][0]);
  oval(ctx, 0, 205, 62, 105, patch);
  for (const side of [-1, 1]) oval(ctx, side * 46, 322, 38, 20, patch);
}

function drawHead(ctx, pet, { look: [lookX, lookY] = [0, 0], flop = 0, blink = false, joy = false }) {
  const { Color1, Color2 } = pet;
  const dog = pet.Type === 1;
  const coat = COATS[Color1][0];
  const patch = patchOf(pet);
  const two = patch !== COATS[Color1][1];
  ctx.save();
  for (const side of [-1, 1]) {
    if (dog) {
      oval(ctx, side * 88, -8 - flop * 20, 30, 68, patch, side * -(0.25 + flop));
      continue;
    }
    for (const [size, color] of [[1, coat], [0.55, "#e0a79f"]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(side * (64 + 28 * size), -58 + 58 * size);
      ctx.lineTo(side * (66 + 16 * size), -58 - 54 * size);
      ctx.lineTo(side * (64 - 46 * size), -58 - 8 * size);
      ctx.fill();
    }
  }
  oval(ctx, 0, 0, 97, 84, coat);
  if (two) oval(ctx, 38, -18, 34, 32, patch);

  ctx.translate(lookX * 8, lookY * 6); // the face turns a little more than the head
  if (dog) {
    if (joy) oval(ctx, 0, 58, 13, 17, PINK);
    oval(ctx, 0, 34, 44, 32, Color1 === 7 ? "#e8e3d8" : "#f1e6d6");
  }
  drawEye(ctx, -37, -14, Color1 === 1, blink || joy);
  drawEye(ctx, 37, -14, two ? Color2 === 1 : Color1 === 1, blink || joy);
  oval(ctx, 0, 20, dog ? 15 : 9, dog ? 11 : 7, dog ? DARK : "#d98880");

  const pale = !dog && [1, 2, 6].includes(Color1);
  ctx.strokeStyle = pale ? "rgb(255 255 255 / 0.65)" : "rgb(60 40 30 / 0.65)";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-19, 38);
  ctx.quadraticCurveTo(-9, 52, 0, 38);
  ctx.quadraticCurveTo(9, 52, 19, 38);
  if (!dog) {
    for (const side of [-1, 1]) {
      for (const y of [22, 36]) {
        ctx.moveTo(side * 50, y);
        ctx.lineTo(side * 100, y * 1.7 - 24);
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

// In a crowd, small pets are put together from ready pictures. That is much faster than drawing every shape again.
const ready = new Map();
const PARTS = { body: [[-130, 35, 260, 312], drawBody], head: [[-125, -120, 250, 215], drawHead] };

function stamp(ctx, part, pet, pose, scale) {
  const [[x, y, width, height], draw] = PARTS[part];
  const face = part === "head" ? (pose.joy ? "joy" : pose.blink ? "blink" : "") : "";
  const key = [part, pet.Type, pet.Color1, pet.Color2, face, scale].join();
  if (!ready.has(key)) {
    const canvas = Object.assign(document.createElement("canvas"), { width: width * scale, height: height * scale });
    const to = canvas.getContext("2d");
    to.scale(scale, scale);
    to.translate(-x, -y);
    draw(to, pet, { joy: pose.joy, blink: pose.blink });
    ready.set(key, canvas);
  }
  ctx.drawImage(ready.get(key), x, y, width, height);
}

// Paints one sitting pet, with the middle of its head at (0, 0). Everything in the pose is optional: wag and lag bend
// the tail, look is where it looks (each from -1 to 1), nod lowers the head, tilt turns it, flop lifts the ears.
// small is for pets in a crowd: the size of the ready pictures to use.
export function drawPet(ctx, pet, pose = {}) {
  const { wag = 0.3, lag = wag, look: [lookX, lookY] = [0, 0], nod = 0, tilt = 0, small = 0 } = pose;
  const child = pet.Age < 6 ? 0.84 : 1; // puppies and kittens have a small body
  ctx.save();
  ctx.translate(0, FEET);
  ctx.scale(child, child);
  ctx.translate(0, -FEET);
  drawTail(ctx, pet.Type, COATS[pet.Color1][0], wag, lag);
  if (small) stamp(ctx, "body", pet, pose, small);
  else drawBody(ctx, pet);
  ctx.restore();

  ctx.save();
  ctx.translate(lookX * (small ? 12 : 5), 70 + (1 - child) * 150 + nod + lookY * 4);
  ctx.rotate(tilt);
  ctx.translate(0, -70);
  if (small) stamp(ctx, "head", pet, pose, small);
  else drawHead(ctx, pet, pose);
  ctx.restore();
}

// A bowl of food, 60 wide, standing on (0, 0). full goes from 0 to 1.
export function drawBowl(ctx, full = 1) {
  oval(ctx, 0, -20, 27, 7, "#c4870c");
  if (full > 0) {
    oval(ctx, 0, -19 - full * 4, 23 * full ** 0.3, 4 + full * 6, "#7a4b25");
    for (const [x, y] of [[-11, -23], [2, -27], [12, -22]]) oval(ctx, x * full, y * full + (full - 1) * 18, 4, 3, "#a26a3b");
  }
  ctx.fillStyle = "#e9a213";
  ctx.beginPath();
  ctx.moveTo(-27, -20);
  ctx.quadraticCurveTo(0, -6, 27, -20);
  ctx.lineTo(20, -2);
  ctx.quadraticCurveTo(0, 4, -20, -2);
  ctx.fill();
}

// A heart, 24 wide, with its point at (0, 0).
export function drawHeart(ctx, color = "#d4537e") {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-18, -12, -10, -23, 0, -16);
  ctx.bezierCurveTo(10, -23, 18, -12, 0, 0);
  ctx.fill();
}

// Where the pets sit. time moves the clouds.
export function drawGarden(ctx, width, height, time = 0) {
  const ground = height * 0.6;
  const sky = ctx.createLinearGradient(0, 0, 0, ground);
  sky.addColorStop(0, "#bfe0f2");
  sky.addColorStop(1, "#eef7f6");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  for (const [place, top, size, speed] of [[0.12, 0.17, 1, 5], [0.55, 0.1, 0.75, 3.5], [0.86, 0.26, 0.9, 4.2]]) {
    const r = height * 0.055 * size;
    const lane = width + r * 8;
    const x = ((place * lane + time * speed) % lane) - r * 4;
    for (const [dx, dy, s] of [[-1.7, 0.25, 0.75], [0, 0, 1.15], [1.7, 0.25, 0.8]]) {
      oval(ctx, x + dx * r, height * top + dy * r, r * s * 1.35, r * s, "rgb(255 255 255 / 0.85)");
    }
  }
  oval(ctx, width * 0.2, ground + height * 0.12, width * 0.45, height * 0.26, "#c3deac");
  oval(ctx, width * 0.82, ground + height * 0.14, width * 0.5, height * 0.3, "#b2d59b");
  ctx.fillStyle = "#fbfaf5";
  const post = Math.max(9, height * 0.034);
  for (const rail of [0.052, 0.112]) ctx.fillRect(0, ground - height * rail, width, post * 0.42);
  for (let x = post; x < width; x += post * 3) {
    ctx.beginPath();
    ctx.moveTo(x, ground + 4);
    ctx.lineTo(x, ground - height * 0.13);
    ctx.lineTo(x + post / 2, ground - height * 0.155);
    ctx.lineTo(x + post, ground - height * 0.13);
    ctx.lineTo(x + post, ground + 4);
    ctx.fill();
  }
  const grass = ctx.createLinearGradient(0, ground, 0, height);
  grass.addColorStop(0, "#a4cd8a");
  grass.addColorStop(1, "#82b26b");
  ctx.fillStyle = grass;
  ctx.fillRect(0, ground, width, height - ground);
}

// A drawing that stands in for a photo. Returns a canvas.
// at is where a single pet sits and its size; light and flip change the finished picture.
export function drawing(animal, scene, { light = 1, flip = false, at = [320, 215, 1] } = {}) {
  const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 480 });
  const ctx = canvas.getContext("2d");
  ctx.filter = `brightness(${light})`;
  if (flip) ctx.setTransform(-1, 0, 0, 1, 640, 0);
  const [from, to] = SCENES[scene % SCENES.length];
  const back = ctx.createLinearGradient(0, 0, 640, 480);
  back.addColorStop(0, from);
  back.addColorStop(1, to);
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, 640, 480);
  const group = [[150, 250, 0.72], [490, 250, 0.72], [320, 290, 0.8]];
  for (const [x, y, size] of animal.Quantity > 1 ? group.slice(-Math.min(3, animal.Quantity)) : [at]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    drawPet(ctx, animal);
    ctx.restore();
  }
  return canvas;
}
