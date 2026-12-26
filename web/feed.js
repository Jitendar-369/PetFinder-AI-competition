import { drawing } from "./drawing.js";
import { decodeFed, encodeFed, feed, fedBy, makeShelter } from "./feed-core.js";
import { ageText } from "./sponsor-core.js";

const $ = (id) => document.getElementById(id);
const give = $("give");
const PETS = ["cats and dogs", "dogs", "cats"]; // by type, 0 for both
const list = new Intl.ListFormat("en-GB");
const rm = (n) => `RM${n.toFixed(2)}`;

let prices;
let shelter;
let tiles;
let start; // how many days of food each pet had when the page opened
let days; // and how many it has now
let day; // the day shown on the wall, 0 is today
let timer;

const load = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
};

const link = (text, href) => Object.assign(document.createElement("a"), { textContent: text, href });
const when = (n = day) => ["today", "for tomorrow"][n] ?? `for day ${n + 1}`;
const haveFood = () => days.filter((n) => n > day).length;

// For example "13 cats and dogs", or "1 cat". Takes places in line.
function counted(places) {
  const types = new Set(places.map((i) => shelter[i].page.animal.Type));
  const name = PETS[types.size === 1 ? [...types][0] : 0];
  return `${places.length} ${places.length === 1 ? name.slice(0, -1) : name}`;
}

function tile({ page: { animal, name } }, i) {
  const small = document.createElement("canvas");
  Object.assign(small, { width: 128, height: 112, title: `${name}, ${ageText(animal.Age)}` });
  const picture = drawing(animal, i + animal.PhotoAmt, { at: [320, 215, 1.2] });
  small.getContext("2d").drawImage(picture, 46, 0, 548, 480, 0, 0, 128, 112);
  return small;
}

function refresh() {
  const { type, amount } = give.elements;
  const { count } = fedBy(Number(amount.value), prices);
  $("feeds").textContent = `RM${amount.value} feeds ${count} ${PETS[type.value]} for a day`;
  $("go").textContent = `Feed ${count}`;
}

function wallNote() {
  const left = days.length - haveFood();
  const ahead = days.filter((n) => n > day + 1).length;
  const extra = ahead ? ` ${ahead} also ${ahead === 1 ? "has" : "have"} food ${when(day + 1)}.` : "";
  if (!left) return `Every pet has food ${when()}.${extra}`;
  const gifts = Math.ceil(left / fedBy(20, prices).count);
  const more = left < days.length ? " more" : "";
  return `Pets light up when their food is paid for. ${gifts}${more} ${gifts === 1 ? "gift of RM20 feeds" : "gifts of RM20 feed"} all ${days.length} for a day.${extra}`;
}

function paint() {
  clearInterval(timer);
  const text = `${haveFood()} of ${days.length} fed ${when()}`;
  tiles.forEach((canvas, i) => canvas.classList.toggle("fed", days[i] > day));
  $("count").textContent = text;
  $("wall").setAttribute("aria-label", text);
  $("left").textContent = wallNote();
}

// The newly fed pets light up one after another.
function lightUp(places) {
  if (!places.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return paint();
  let shown = haveFood() - places.length;
  const queue = [...places];
  timer = setInterval(() => {
    if (!queue.length) return paint();
    tiles[queue.shift()].classList.add("fed", "pop");
    $("count").textContent = `${++shown} of ${days.length} fed ${when()}`;
  }, Math.min(110, 2200 / places.length));
}

// Counts what this visitor gave since the page opened, for the day on the wall.
function cardText() {
  const mine = days.flatMap((n, i) => (start[i] <= day && n > day ? [i] : []));
  const left = days.length - haveFood();
  return left
    ? [`I fed ${counted(mine)} ${when()}.`, `${left} to go. Who's next?`]
    : [`All ${days.length} pets are fed ${when()}.`, `I fed ${mine.length} of them. Who feeds them ${day ? "next" : "tomorrow"}?`];
}

function showThanks(meals, amount, net) {
  const places = [...new Set(meals.map(({ i }) => i))];
  const perDay = [...new Set(meals.map((meal) => meal.day))]
    .map((n) => `${meals.filter((meal) => meal.day === n).length} ${when(n)}`);
  const names = [...places.slice(0, 3).map((i) => shelter[i].page.name), `${places.length - 3} others`];
  $("fed").textContent = `You fed ${counted(meals.map(({ i }) => i))}`;
  $("who").textContent = `${perDay.length > 1 ? `That is ${list.format(perDay)}. ` : ""}${list.format(names)} were next in line. The AI puts pets that are likely to wait longest for a home first.`;
  $("money").textContent =
    `No money moved. In a live version, ${rm(net)} of your RM${amount} would go to the shelter, and ${rm(amount - net)} to the payment fee.`;
  [$("card-title").textContent, $("card-text").textContent] = cardText();
  $("next").textContent = haveFood() < days.length
    ? `Send the link to a friend. They start at ${haveFood()}, not at 0.`
    : `Send the link to a friend. They carry on with the food ${when(day + 1)}.`;
  $("status").textContent = "";
}

function drawCard() {
  const [size, margin, gap, height] = [1080, 60, 8, 64];
  const across = size - margin * 2;
  const width = (across - gap * 9) / 10;
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#e9f0f5";
  ctx.fillRect(0, 0, size, size);
  tiles.forEach((picture, i) => {
    const [x, y] = [margin + (i % 10) * (width + gap), margin + Math.floor(i / 10) * (height + gap)];
    ctx.drawImage(picture, 0, 6, 128, (128 * height) / width, x, y, width, height);
    if (days[i] > day) return;
    ctx.globalCompositeOperation = "saturation"; // grey, and then pale
    ctx.fillStyle = "#888888";
    ctx.fillRect(x, y, width, height);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "rgb(233 240 245 / 0.7)";
    ctx.fillRect(x, y, width, height);
  });
  const write = (text, y, fontSize, weight, color) => {
    ctx.fillStyle = color;
    do ctx.font = `${weight} ${fontSize}px system-ui, "Segoe UI", sans-serif`;
    while (ctx.measureText(text).width > across && --fontSize > 20);
    ctx.fillText(text, margin, y);
  };
  const [title, text] = cardText();
  write(title, 858, 76, 700, "#14263a");
  write(text, 928, 50, 600, "#0b6262");
  write("Paw Forward hackathon demo with a made-up shelter. No real payments.", 1032, 30, 400, "#4b5d70");
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png"));
}

give.addEventListener("input", refresh);
give.addEventListener("submit", (event) => {
  event.preventDefault();
  const amount = Number(give.elements.amount.value);
  const { net, count } = fedBy(amount, prices);
  const given = feed(days, shelter, count, Number(give.elements.type.value));
  days = given.days;
  history.replaceState(null, "", encodeFed(days, shelter)); // so a reload, or the copied link, keeps the count
  showThanks(given.meals, amount, net);
  give.hidden = true;
  $("thanks").hidden = false;
  $("thanks").focus({ preventScroll: true });
  $("shelter").scrollIntoView({ block: "nearest" });
  lightUp(given.meals.filter((meal) => meal.day === day).map(({ i }) => i));
});

$("more").addEventListener("click", () => {
  day = Math.min(...days);
  $("thanks").hidden = true;
  $("sent").hidden = true;
  give.hidden = false;
  paint();
  give.querySelector("[name=amount]:checked").focus();
});

$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $("status").textContent = "Link copied.";
  } catch {
    $("status").textContent = "Couldn't copy. Copy the address from your browser's address bar instead.";
  }
});

$("save").addEventListener("click", async () => {
  try {
    const url = URL.createObjectURL(await drawCard());
    Object.assign(document.createElement("a"), { href: url, download: "feed-them-all.png" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    $("status").textContent = "Card downloaded.";
  } catch (error) {
    console.error(error);
    $("status").textContent = "Couldn't make the card. Reload the page and try again.";
  }
});

addEventListener("hashchange", () => location.reload());

try {
  const [model, site, priceData] = await Promise.all(["model.json", "site-data.json", "prices.json"].map(load));
  prices = priceData;
  shelter = makeShelter(model, site);
  const sent = decodeFed(location.hash, shelter);
  start = sent ?? shelter.map(() => 0);
  days = start;
  day = Math.min(...days);
  tiles = shelter.map(tile);
  $("wall").replaceChildren(...tiles);
  for (const { value, labels } of give.elements.amount) {
    labels[0].querySelector("small").textContent = `feeds ${fedBy(Number(value), prices).count}`;
  }
  const { shelter_food: food, payment } = prices;
  const month = new Date(food.published).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  $("food-note").append(
    `Food costs about ${rm(food.per_day / (food.dogs + food.cats))} a day for each animal here. That is the average at the `,
    link("Seberang Perai SPCA in Penang", food.url),
    `, which spends about RM${food.per_day.toLocaleString("en")} a day to feed ${food.dogs.toLocaleString("en")} dogs and ${food.cats} cats (${month}). A dog probably costs a little more than that, and a cat a little less. The ${rm(payment.fpx.fixed)} `,
    link("online banking fee", payment.url), " is taken off first. Paw Forward takes nothing.",
  );
  if (location.hash.length > 1) {
    $("sent").textContent = !sent ? "This link is damaged, so the count starts at 0."
      : day ? "In the link you opened, every pet already has food today. Carry on from there!"
        : `The link you opened starts with ${haveFood()} pets already fed. Carry on from there!`;
    $("sent").hidden = false;
  }
  paint();
  refresh();
  $("go").disabled = false;
} catch (error) {
  console.error(error);
  $("feeds").textContent = "The shelter couldn't load. Check your connection and reload the page.";
  $("shelter").hidden = true;
}
