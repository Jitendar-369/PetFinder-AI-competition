import { drawing } from "./drawing.js";
import { predictRisk, toValues } from "./model.js";
import { ageText, breakdown, callName, daysText, decodeLink, MAX_GIFT, MIN_GIFT } from "./sponsor-core.js";

const $ = (id) => document.getElementById(id);
const give = $("give");
const rm = (n) => `RM${n.toFixed(2)}`;
const upperFirst = (text) => text[0].toUpperCase() + text.slice(1);

let page;
let prices;

const load = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
};

const link = (text, href) => Object.assign(document.createElement("a"), { textContent: text, href });

// The photo is handed over by index.html or twin.html in this tab only.
function savedPhoto() {
  try {
    const saved = JSON.parse(sessionStorage.getItem("sponsor-photo"));
    return saved?.hash === location.hash && /^(data:image\/jpeg;base64,|twins\/)/.test(saved.photo) ? saved.photo : null;
  } catch {
    return null;
  }
}

// The past listings on twin.html have their own file, so their links hold only an id.
// PetFinder.my's photos can be shown on this site but not shared, so the card and a shared link get a drawing.
async function loadExample(id) {
  const { animals } = await load("twins/animals.json");
  const found = animals.find((animal) => animal.id === id);
  if (!found) return null;
  const { name, breed, state, Type, Age, coat: [Color1, Color2] } = found;
  const animal = { Type, Age, Color1, Color2, Quantity: 1 };
  const picture = drawing(animal, animals.indexOf(found)).toDataURL("image/jpeg", 0.85);
  return { example: true, drawing: picture, animal, name, breed, state, story: "", photoScore: null };
}

function currentGift() {
  const choice = give.elements.amount.value;
  const amount = choice === "other" ? $("other").valueAsNumber : Number(choice);
  const valid = Number.isInteger(amount) && amount >= MIN_GIFT && amount <= MAX_GIFT;
  return valid ? { amount, ...breakdown(amount, give.elements.method.value, page.animal, prices) } : null;
}

const careText = (gift) => {
  const { Type, Quantity } = page.animal;
  const species = Type === 1 ? "dog" : "cat";
  return `${daysText(gift.days)} of care for ${Quantity > 1 ? `${Quantity} ${species}s` : `one ${species}`}`;
};

function refresh() {
  $("other-row").hidden = give.elements.amount.value !== "other";
  $("give-error").hidden = true;
  $("other").removeAttribute("aria-invalid");
  const gift = currentGift();
  $("covers").textContent = gift
    ? `RM${gift.amount} covers ${careText(gift)}, at a shelter's sponsorship rate.`
    : "Enter an amount to see what it covers.";
  $("bill-gift").textContent = gift ? rm(gift.amount) : "–";
  $("bill-fee").textContent = gift ? rm(gift.fee) : "–";
  $("bill-net").textContent = gift ? rm(gift.net) : "–";
  $("pay").textContent = gift ? `Simulate RM${gift.amount} payment` : "Simulate payment";
}

function fitText(ctx, text, width, size, weight) {
  do {
    ctx.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;
    size -= 4;
  } while (ctx.measureText(text).width > width && size > 28);
}

async function drawCard() {
  const size = 1080;
  const margin = 72;
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
  const ctx = canvas.getContext("2d");
  const photo = page.drawing ?? savedPhoto();
  ctx.fillStyle = "#e9f0f5";
  ctx.fillRect(0, 0, size, size);

  let y = 330;
  if (photo) {
    const image = new Image();
    image.src = photo;
    await image.decode();
    const height = 600;
    const scale = Math.max(size / image.width, height / image.height);
    const [w, h] = [size / scale, height / scale];
    ctx.drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, 0, 0, size, height);
    y = 720;
  }

  const width = size - margin * 2;
  const line = (text, gap, fontSize, weight, color) => {
    ctx.fillStyle = color;
    fitText(ctx, text, width, fontSize, weight);
    ctx.fillText(text, margin, y, width);
    y += gap;
  };
  const gift = { amount: 20, ...breakdown(20, "fpx", page.animal, prices) };
  line(`Sponsor ${callName(page)}`, 74, 92, 700, "#14263a");
  line($("facts").textContent, 92, 40, 400, "#4b5d70");
  line(`RM20 covers ${careText(gift)}`, 60, 48, 600, "#0b6262");
  line("At a shelter's sponsorship rate, after payment fees", 0, 32, 400, "#4b5d70");
  y = size - 48;
  const label = page.example ? "Paw Forward demo with a past PetFinder.my listing." : "Paw Forward hackathon demo.";
  line(`${label} No real payments.`, 0, 30, 400, "#4b5d70");
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png"));
}

function showPage(model, site) {
  const { animal, breed, state, story } = page;
  const who = callName(page);
  const photo = savedPhoto();
  const species = animal.Type === 1 ? "dog" : "cat";
  document.title = `Sponsor ${who}: Paw Forward`;
  $("title").textContent = `Sponsor ${who}`;
  const kind = animal.Quantity > 1 ? `Group of ${animal.Quantity} ${species}s` : upperFirst(species);
  $("facts").textContent = `${kind}, ${breed}, ${ageText(animal.Age)}, ${state}`;

  $("story").textContent = story;
  $("story").hidden = !story;
  if (page.example) {
    $("demo").textContent = `${who} is a past listing, not up for adoption now. Payments are simulated.`;
    $("wait").textContent = `After 100 days online, ${who} hadn't been adopted.`;
    $("estimate-note").hidden = true;
    $("source-note").textContent =
      `The ${photo ? "photo and " : ""}details come from a past PetFinder.my listing, shared for a Kaggle competition. A gift here wouldn't reach ${who}.`;
    $("share-note").textContent = "The link and the card show a drawing, because PetFinder.my's photos can't be shared.";
  } else {
    const risk = predictRisk(model, toValues(model, { ...animal, PhotoScore: page.photoScore }));
    $("wait").hidden = risk < site.bands[0];
    $("wait").textContent =
      `Of 100 similar past listings, about ${Math.round(risk * 100)} waited more than 100 days for a home. Sponsorship helps pay for care during the wait.`;
  }

  if (photo || page.drawing) {
    $("photo").src = photo ?? page.drawing;
    $("photo").alt = `${photo ? "Photo" : "Drawing"} of ${who}`;
    $("photo").className = photo && page.example ? "face" : "";
    $("photo").hidden = false;
  }

  const care = prices.monthly_care;
  const running = care.shelter_running_cost;
  $("rate-note").append(
    `Care days use SPCA Kota Kinabalu's sponsorship rates: RM${care.dog} a month for a dog and RM${care.cat} for a cat (`,
    link("December 2025 report", care.url),
    `). That isn't the full cost. The same shelter spends about RM${Math.round(running.per_month / running.animals / 10) * 10} a month for each animal.`,
  );
  $("fee-note").append(
    "Fees follow ", link("Billplz's free plan", prices.payment.url),
    `: RM${prices.payment.fpx.fixed.toFixed(2)} for each FPX payment, or ${prices.payment.card.percent}% on Malaysian cards. Paw Forward takes nothing.`,
  );

  $("page").hidden = false;
  refresh();
}

give.addEventListener("input", refresh);
give.addEventListener("submit", (event) => {
  event.preventDefault();
  const gift = currentGift();
  if (!gift) {
    $("give-error").textContent = `Enter a whole amount from RM${MIN_GIFT} to RM${MAX_GIFT.toLocaleString("en")}.`;
    $("give-error").hidden = false;
    $("other").setAttribute("aria-invalid", "true");
    $("other").focus();
    return;
  }
  const who = page.example ? "the animal" : callName(page);
  $("thanks-text").textContent =
    `No money moved. In a live version, ${rm(gift.net)} of your RM${gift.amount} would go to ${who}'s care: ${careText(gift)}.`;
  give.hidden = true;
  $("thanks").hidden = false;
  $("thanks").focus();
});

$("again").addEventListener("click", () => {
  $("thanks").hidden = true;
  give.hidden = false;
  give.elements.amount[0].focus();
});

$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $("share-status").textContent = "Link copied.";
  } catch {
    $("share-status").textContent = "Couldn't copy. Copy the address from your browser's address bar instead.";
  }
});

$("card").addEventListener("click", async () => {
  try {
    const url = URL.createObjectURL(await drawCard());
    Object.assign(document.createElement("a"), { href: url, download: "sponsor-card.png" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    $("share-status").textContent = "Card downloaded.";
  } catch (error) {
    console.error(error);
    $("share-status").textContent = "Couldn't make the card. Reload the page and try again.";
  }
});

addEventListener("hashchange", () => location.reload());

try {
  const [model, site, priceData] = await Promise.all(["model.json", "site-data.json", "prices.json"].map(load));
  prices = priceData;
  const example = new URLSearchParams(location.hash.slice(1)).get("x");
  page = example ? await loadExample(example) : decodeLink(location.hash, model.features, site);
  if (page) {
    showPage(page.photoScore === null ? model : await load("photo-trees.json"), site);
  } else {
    $("title").textContent = "No animal to show";
    $("missing").hidden = false;
    document.querySelector("footer").hidden = true;
  }
} catch (error) {
  console.error(error);
  $("title").textContent = "This page couldn't load";
  $("missing-text").textContent = "Check your connection and reload the page.";
  $("missing").hidden = false;
  document.querySelector("footer").hidden = true;
}
