// Coat colours by the ids in site-data.json: black, brown, golden, yellow, cream, gray, white.
const COATS = { 1: "#33302f", 2: "#7a4b25", 3: "#c9822f", 4: "#d9b45a", 5: "#e3cfa8", 6: "#7d858c", 7: "#f7f5f0" };
const SCENES = [["#dfe9c8", "#8fae72"], ["#f3dcc0", "#c98f63"], ["#cfe0ee", "#6f94b5"], ["#eadff0", "#a58bb8"]];

// A drawing stands in for a photo, so no real animal appears in the demo. Returns a canvas.
// at is where a single animal sits and its size; light and flip change the finished picture.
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

  const oval = (x, y, rx, ry, color, turn = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
    ctx.fill();
  };
  const coat = COATS[animal.Color1];
  const patch = COATS[animal.Color2] ?? coat;
  const eyes = animal.Color1 === 1 ? "#e9c46a" : "#14181c";
  const one = (x, y, size) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    oval(0, 190, 125, 150, coat);
    oval(0, 205, 62, 105, patch);
    if (animal.Type === 1) {
      oval(-88, -8, 30, 68, patch, 0.25);
      oval(88, -8, 30, 68, patch, -0.25);
    } else {
      for (const side of [-1, 1]) {
        ctx.fillStyle = coat;
        ctx.beginPath();
        ctx.moveTo(side * 92, 0);
        ctx.lineTo(side * 82, -112);
        ctx.lineTo(side * 18, -66);
        ctx.fill();
      }
    }
    oval(0, 0, 97, 84, coat);
    if (patch !== coat) oval(38, -18, 34, 32, patch);
    if (animal.Type === 1) oval(0, 34, 44, 32, animal.Color1 === 7 ? "#e8e3d8" : "#f1e6d6");
    oval(-37, -14, 10, 12, eyes);
    oval(37, -14, 10, 12, animal.Color2 === 1 && animal.Color1 !== 1 ? "#e9c46a" : eyes);
    oval(0, 20, animal.Type === 1 ? 15 : 9, animal.Type === 1 ? 11 : 7, animal.Type === 1 ? "#14181c" : "#d98880");
    ctx.restore();
  };
  if (animal.Quantity > 1) {
    one(150, 250, 0.72);
    one(490, 250, 0.72);
    one(320, 290, 0.8);
  } else {
    one(...at);
  }
  return canvas;
}
