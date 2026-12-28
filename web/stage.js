// The moving picture above the slider: pets that pop up and wag their tails, or one pet with a bowl for each day of food.
// It is one canvas, painted again for every frame while it is on screen. Lengths are in pet widths.
import { drawBowl, drawGarden, drawHeart, drawPet, FEET, WIDTH } from "./drawing.js";

const TALL = 1.72; // a pet, ears and all
const BOWL = 0.42; // how wide a bowl is
const EATING = [0.8, 2.6]; // seconds after paying
const CHEERING = 3; // seconds
const WORDS = { 1: ["Woof!", "Arf!"], 2: ["Meow!", "Purr…"] };

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// Places next to and behind each other. The middle of the front comes first, so a crowd grows evenly to all sides.
// shape is the picture's width divided by its height.
function crowdPlaces(count, shape) {
  const places = [];
  for (let row = 0, y = 0; row < 14; row++) {
    const size = 1 / (1 + row * 0.055);
    for (let i = -12; i <= 12; i++) {
      const x = (i + (row % 2) / 2) * 0.98 * size;
      places.push({ x, y, size, far: Math.hypot(x / (0.64 * shape), y + (row ? 0.55 : 0)) });
    }
    y += 0.5 * size;
  }
  return places.sort((a, b) => a.far - b.far).slice(0, count);
}

// Bowls stand in front of their pet, so they grow towards the viewer.
function bowlPlaces(count, shape) {
  const places = [];
  for (let row = 0; row < 14; row++) {
    const y = -0.14 - row * 0.2;
    for (let i = -14; i <= 14; i++) {
      const x = (i + (row % 2) / 2) * 0.46;
      places.push({ x, y, size: BOWL, far: Math.hypot(x / (1.05 * shape), y) });
    }
  }
  return places.sort((a, b) => a.far - b.far).slice(0, count);
}

// hosts are the pets that are always there. With hosts, show(n) puts out n bowls. Without, it brings up the first n
// pets of the line.
export function makeStage(canvas, { hosts = [], most = 100 } = {}) {
  const ctx = canvas.getContext("2d");
  const alone = hosts.length > 0;
  const actors = [];
  let bits = []; // hearts, words and falling food
  let line = [];
  let shown = 0;
  let order = [];
  let camera = null;
  let goal = { unit: 100, low: 0 };
  let width = 0;
  let height = 0;
  let sharp = 1; // canvas dots for one dot of the page
  let time = 0;
  let buzz = 0; // goes up while more food arrives, and makes every tail faster
  let eyes = null; // the point that all pets look at
  let party = null; // the time at which the gift was paid
  let onCheer = null;
  let request = 0;

  const actor = (kind, place, animal) => ({
    kind, place, animal, up: 0, speed: 0, goal: 0, wait: 0, air: 0, lift: 0, press: 0, turn: Math.random() * 6, look: [0, 0],
    mood: 0, blink: 1 + Math.random() * 5, tilt: 0, joy: 0, full: 1, bowl: 0, hop: Infinity, flip: Math.random() < 0.4,
  });

  const placesFor = (count, shape) => [
    ...(alone ? crowdPlaces(hosts.length, shape) : []), ...(alone ? bowlPlaces : crowdPlaces)(count, shape),
  ];

  // How far the camera steps back, so that everyone fits.
  function viewOf(list, w, h) {
    let [half, top, low] = [0.8, TALL, 0];
    for (const { place, kind } of list) {
      const pet = kind === "pet";
      half = Math.max(half, Math.abs(place.x) + place.size * (pet ? 0.72 : 0.6));
      top = Math.max(top, place.y + (pet ? TALL * place.size : 0));
      low = Math.min(low, place.y);
    }
    return { unit: Math.min((w * 0.97) / (2 * half), (h * 0.86) / (top - low), (h * 0.74) / TALL), low };
  }

  const present = () => actors.slice(0, hosts.length + shown);

  function arrange() {
    placesFor(most, width / height).forEach((place, i) => {
      const animal = i < hosts.length ? hosts[i] : line[i - hosts.length];
      actors[i] ??= actor(alone && i >= hosts.length ? "bowl" : "pet", place, animal);
      actors[i].place = place;
    });
    for (const each of actors.slice(0, hosts.length)) Object.assign(each, { goal: 1, flip: false });
    order = [...actors].sort((a, b) => b.place.y - a.place.y);
    show(shown, 0); // the picture may get its size only after the first call of show
  }

  function show(count, from = shown) {
    const more = count - from;
    const gap = Math.min(0.045, 0.55 / Math.abs(more || 1));
    actors.slice(hosts.length).forEach((each, i) => {
      const next = i < count && (alone || line[i]) ? 1 : 0;
      if (next !== each.goal) Object.assign(each, { goal: next, wait: gap * (more > 0 ? i - from : from - 1 - i), hop: Infinity });
    });
    if (more > 0) buzz = Math.min(1, buzz + 0.12 + more * 0.03);
    if (Math.floor(count / 10) > Math.floor(shown / 10)) wave();
    shown = count;
    if (!width) return;
    goal = viewOf(present(), width, height);
    if (!camera || calm.matches) camera = { ...goal };
    if (calm.matches) still();
  }

  // A small jump that starts in front and runs through everyone.
  function wave() {
    for (const each of actors) {
      if (each.kind === "pet" && each.goal && each.up > 0.5) each.hop = Math.hypot(each.place.x, each.place.y * 2) * 0.07;
    }
  }

  // A new line of pets, for example only cats. Everyone whose place changes pops up again.
  function setLine(animals) {
    line = animals;
    actors.slice(hosts.length).forEach((each, i) => {
      if (each.kind !== "pet" || each.animal === line[i]) return;
      each.animal = line[i];
      each.up = Math.min(each.up, 0.35);
    });
  }

  const where = ({ place, up, air, kind }, view = camera, [w, h] = [width, height]) => {
    const hidden = kind === "pet" ? (1 - up) * TALL * place.size : (up - 1) * 0.7;
    return [w / 2 + place.x * view.unit, h * 0.95 - (place.y - view.low - hidden + air) * view.unit];
  };

  function add(kind, x, y, more = {}) {
    if (!calm.matches) bits.push({ kind, x, y, age: 0, life: 1.3, drift: (Math.random() - 0.5) * 40, ...more });
  }

  function hearts(each, count = 1) {
    const [x, y] = where(each);
    const size = each.place.size * camera.unit;
    for (let i = 0; i < count; i++) {
      add("heart", x + (Math.random() - 0.5) * size * 0.6, y - size * 1.5, { size: clamp(size / 60, 0.5, 1.6), age: -i * 0.14 });
    }
  }

  function moveOne(each, dt) {
    each.wait -= dt;
    const target = each.wait > 0 ? 1 - each.goal : each.goal;
    const wasUp = each.up;
    each.speed += ((target - each.up) * 230 - each.speed * 15) * dt;
    each.up = Math.max(0, each.up + each.speed * dt);
    if (wasUp < 1 && each.up >= 1 && each.goal) each.mood = 1;
    each.hop -= dt;
    if (each.hop < 0) Object.assign(each, { hop: Infinity, lift: 2.1 });

    each.lift -= 11 * dt;
    each.air += each.lift * dt;
    if (each.air < 0) {
      if (each.lift < -1) each.press = 0.16;
      each.air = each.lift = 0;
    }
    each.press *= Math.exp(-dt * 9);
    each.joy = Math.max(0, each.joy - dt);
    each.mood = Math.max(0, each.mood - dt * 0.5);

    const wild = clamp(0.25 + each.mood * 0.5 + buzz * 0.6 + (shown / (most || 1)) * 0.25 + (each.joy ? 0.4 : 0), 0, 1);
    each.turn += dt * (each.animal?.Type === 2 ? 3 + wild * 7 : 5 + wild * 15);
    each.reach = 0.35 + wild * 0.65;
    each.blink -= dt;
    if (each.blink < 0) each.blink = 2 + Math.random() * 5;

    const [x, y] = where(each);
    const aimAt = each.nod ? [0, 1]
      : eyes ? [clamp((eyes[0] - x) / (width * 0.3), -1, 1), clamp((eyes[1] - y + camera.unit) / (height * 0.5), -1, 1)] : [0, 0];
    each.look = each.look.map((n, i) => n + (aimAt[i] - n) * Math.min(1, dt * 7));
    if (Math.random() < dt * 0.12) each.goalTilt = each.goalTilt ? 0 : (Math.random() - 0.5) * 0.5;
    each.tilt += ((each.goalTilt ?? 0) - each.tilt) * Math.min(1, dt * 6);
  }

  // After the payment: food falls into the bowls, everyone eats, and then they jump for joy.
  function moveParty(dt) {
    const since = time - party;
    const eaters = alone ? actors.slice(0, hosts.length) : actors.slice(0, shown);
    if (since < 0.9 && !calm.matches) {
      for (const each of alone ? [actors[hosts.length]] : eaters) {
        if (each.place.y > 0 || Math.random() > dt * 26) continue;
        const [x, y] = where(each);
        add("food", x + (Math.random() - 0.5) * camera.unit * 0.25, -10, { floor: y - camera.unit * 0.1, life: 2, drop: 300 + Math.random() * 200 });
      }
    }
    for (const each of eaters) {
      each.bowl = Math.min(1, each.bowl + dt * 3);
      const eats = since > EATING[0] && since < EATING[1];
      each.nod = eats ? 74 + 16 * Math.sin(time * 17 + each.place.x * 3) : 0;
      if (eats) each.press = 0.1;
      if (eats) (alone ? actors[hosts.length] : each).full = clamp(1 - (since - EATING[0]) / (EATING[1] - EATING[0]), 0, 1);
      const cheers = since > EATING[1] && since < EATING[1] + CHEERING;
      if (since > EATING[1]) each.joy = Math.max(each.joy, cheers ? 0.6 : 0);
      if (cheers && !each.air && Math.random() < dt * 2.6) {
        each.lift = 1.6 + Math.random() * 1.2;
        if (Math.random() < Math.min(1, 14 / eaters.length)) hearts(each);
      }
    }
    if (since > EATING[1] && onCheer) {
      onCheer();
      onCheer = null;
    }
  }

  function move(dt) {
    time += dt;
    buzz = Math.max(0, buzz - dt * 0.45);
    for (const key of ["unit", "low"]) camera[key] += (goal[key] - camera[key]) * (1 - Math.exp(-dt * 5.5));
    for (const each of actors) if (each.goal || each.up > 0.01) moveOne(each, dt);
    if (party !== null) moveParty(dt);
    for (const bit of bits) {
      bit.age += dt;
      if (bit.kind === "food" && bit.age > 0) {
        bit.drop += 900 * dt;
        bit.y += bit.drop * dt;
        if (bit.y > bit.floor) bit.age = bit.life;
      }
    }
    bits = bits.filter(({ age, life }) => age < life);
  }

  function paintActor(to, each, view, box, posed) {
    const { kind, place, animal, up, speed, press, turn, reach = 0.4 } = each;
    if (up < 0.02 || (kind === "pet" && !animal)) return;
    const [x, y] = where(each, view, box);
    const size = place.size * view.unit;
    const breath = posed ? 0 : Math.sin(time * 2.6 + turn * 0.1 + place.x) * 0.012;
    const tall = 1 + clamp(speed * 0.02, -0.28, 0.28) - press + breath;
    to.save();
    to.translate(x, y);
    if (kind === "bowl") {
      const scale = (size / 54) * clamp(up, 0, 1.3);
      to.scale(scale / tall, scale * tall);
      drawBowl(to, each.full);
      to.restore();
      return;
    }
    const small = !posed && size < 62;
    if (!small || place.y === 0) {
      to.fillStyle = "rgb(30 60 25 / 0.16)";
      to.beginPath();
      to.ellipse(0, (each.air - (1 - up) * TALL) * size, size * 0.52, size * 0.09, 0, 0, Math.PI * 2);
      to.fill();
    }
    to.scale(((each.flip ? -1 : 1) * size) / WIDTH / tall, (size / WIDTH) * tall);
    to.translate(0, -FEET);
    drawPet(to, animal, posed ? { wag: 0.6, lag: 0.4, joy: true, flop: 0.1 } : {
      wag: Math.sin(turn) * reach,
      lag: Math.sin(turn - 0.9) * reach,
      look: each.flip ? [-each.look[0], each.look[1]] : each.look,
      nod: each.nod ?? 0,
      tilt: each.tilt,
      flop: clamp(each.air * 1.6 + (up < 1 ? 0.15 : 0), 0, 0.7),
      blink: each.blink < 0.13,
      joy: each.joy > 0,
      small: small && (size * sharp > 64 ? 0.5 : 0.26),
    });
    to.restore();
    if (each.bowl && place.y === 0 && !alone) {
      to.save();
      to.translate(x, y + size * 0.1);
      to.scale((size * BOWL * each.bowl) / 54, (size * BOWL * each.bowl) / 54);
      drawBowl(to, posed ? 1 : each.full);
      to.restore();
    }
  }

  function paintBits() {
    for (const { kind, x, y, age, life, drift, size, text } of bits) {
      if (age < 0) continue;
      ctx.save();
      const gone = age / life;
      ctx.translate(x + drift * gone, kind === "food" ? y : y - 70 * gone);
      if (kind === "food") {
        ctx.fillStyle = "#7a4b25";
        ctx.beginPath();
        ctx.ellipse(0, 0, 4, 3, age * 9, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.globalAlpha = clamp(2.5 - 2.5 * gone, 0, 1);
        ctx.scale(Math.min(1, age * 7), Math.min(1, age * 7));
        if (kind === "heart") {
          ctx.scale(size, size);
          drawHeart(ctx);
        } else {
          ctx.font = '700 17px system-ui, "Segoe UI", sans-serif';
          ctx.textAlign = "center";
          const half = ctx.measureText(text).width / 2 + 10;
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.roundRect(-half, -21, half * 2, 30, 15);
          ctx.fill();
          ctx.fillStyle = "#14263a";
          ctx.fillText(text, 0, 0);
        }
      }
      ctx.restore();
    }
  }

  function paint() {
    ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    drawGarden(ctx, width, height, time);
    for (const each of order) paintActor(ctx, each, camera, [width, height]);
    paintBits();
  }

  // For people who asked their device for less motion: the same pictures, without anything in between.
  function still() {
    for (const each of actors) Object.assign(each, { up: each.goal, speed: 0, wait: 0, reach: 0.4, turn: 0.6 });
    if (width) paint();
  }

  let last = 0;
  function frame(now) {
    move(clamp((now - last) / 1000, 0.001, 0.034));
    last = now;
    paint();
    request = requestAnimationFrame(frame);
  }

  function run(visible) {
    cancelAnimationFrame(request);
    if (!visible || !width) return;
    if (calm.matches) return still();
    last = performance.now();
    request = requestAnimationFrame(frame);
  }

  let visible = false;
  new ResizeObserver(() => {
    const box = canvas.getBoundingClientRect();
    if (!box.width || (box.width === width && box.height === height)) return;
    [width, height] = [box.width, box.height];
    sharp = Math.min(2, devicePixelRatio);
    [canvas.width, canvas.height] = [Math.round(width * sharp), Math.round(height * sharp)];
    arrange();
    run(visible);
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run(visible);
  }).observe(canvas);

  return {
    show,
    setLine,

    // Everyone looks at this point of the window.
    look(x, y) {
      const box = canvas.getBoundingClientRect();
      eyes = x === undefined ? null : [x - box.left, y - box.top];
    },

    // Plays the meal, and is done when the pets start to cheer.
    feast() {
      party = time;
      if (!calm.matches && visible) return new Promise((resolve) => { onCheer = resolve; });
      for (const each of actors) if (each.goal) Object.assign(each, { bowl: 1, joy: 1e9 });
      still();
      return Promise.resolve();
    },

    // Back to choosing an amount.
    clear() {
      party = null;
      for (const each of actors) Object.assign(each, { bowl: 0, full: 1, nod: 0, joy: 0 });
      if (calm.matches) still();
    },

    // Pats the pet at this point of the window. Returns what it says, or null.
    pat(x, y) {
      const box = canvas.getBoundingClientRect();
      const each = [...order].reverse().find((one) => {
        if (one.kind !== "pet" || one.up < 0.9 || !one.animal) return false;
        const [middle, feet] = where(one);
        const size = one.place.size * camera.unit;
        return Math.abs(x - box.left - middle) < size * 0.5 && y - box.top < feet && y - box.top > feet - size * TALL;
      });
      if (!each) return null;
      const words = WORDS[each.animal.Type];
      const text = words[Math.floor(Math.random() * words.length)];
      Object.assign(each, { joy: 1.6, press: 0.3, lift: 1.1, mood: 1 });
      hearts(each, 3);
      add("word", clamp(where(each)[0], 40, width - 40), Math.max(34, where(each)[1] - each.place.size * camera.unit * 1.72), { text, drift: 0 });
      return text;
    },

    // The same pets in one still picture, for the family photo. They move closer together to fit its shape.
    picture(to, w, h) {
      const places = placesFor(shown, w / h);
      const posed = present().map((each, i) => ({
        ...each, place: places[i], up: 1, speed: 0, press: 0, air: 0, full: 1, bowl: alone ? 0 : 1,
      }));
      const view = viewOf(posed, w, h);
      to.save();
      to.beginPath();
      to.rect(0, 0, w, h);
      to.clip();
      drawGarden(to, w, h, 4);
      posed.sort((a, b) => b.place.y - a.place.y);
      for (const each of posed) paintActor(to, each, view, [w, h], true);
      to.restore();
    },
  };
}
