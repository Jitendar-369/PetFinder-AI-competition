// The pictures on the home page. They are drawings, so no real animal appears.
import { drawing } from "./drawing.js";

const $ = (id) => document.getElementById(id);

// Kopi, as on browse.html
const kopi = { Type: 1, Color1: 2, Color2: 7, Quantity: 1 };
$("one").getContext("2d").drawImage(drawing(kopi, 2, { at: [320, 200, 0.9] }), 0, -20);

// A shelter, where as many pets light up as the text says
const many = $("many").getContext("2d");
const fed = Number($("fed").textContent);
for (let i = 0; i < 32; i++) {
  const [column, row] = [i % 8, Math.floor(i / 8)];
  const pet = { Type: 1 + ((i + row) % 2), Color1: 1 + ((i * 3) % 7), Color2: 1 + ((i * 5) % 7), Quantity: 1 };
  const tile = [column * 80 + 3, row * 80 + 3, 74, 74];
  many.drawImage(drawing(pet, i + row, { at: [320, 215, 1.2] }), 80, 0, 480, 480, ...tile);
  if (i < fed) continue;
  many.globalCompositeOperation = "saturation"; // grey, and then pale
  many.fillStyle = "#888888";
  many.fillRect(...tile);
  many.globalCompositeOperation = "source-over";
  many.fillStyle = "rgb(255 255 255 / 0.6)";
  many.fillRect(...tile);
}

// Two cats that look alike, close together because phones show only the middle
const cat = { Type: 2, Color1: 4, Color2: 7, Quantity: 1 };
const twins = $("twins").getContext("2d");
for (const flip of [false, true]) {
  const picture = drawing(cat, flip ? 2 : 3, { flip, at: [452, 225, 0.86] });
  twins.drawImage(picture, 82, 0, 476, 480, flip ? 323 : 0, 0, 317, 320);
}
