// feed.html feeds the whole shelter. With #pet=<id> it is the page of one pet.
import { longWait, rankAnimals } from "./browse-core.js";
import { $, link, load } from "./dom.js";
import { countPets, feed, giftParts, makeShelter, startDays } from "./feed-core.js";
import { amountFor, daysLeft, fedBy, MOST, today, untilText } from "./food-core.js";
import { startGiving } from "./give.js";
import { showMine } from "./mine.js";
import { callName, decodeLink, factsText, plural, speciesOf, upperFirst, waitWords } from "./pet-core.js";
import { giveFood, myPet, readOne, readShared } from "./store.js";

const list = new Intl.ListFormat("en-GB");
const params = new URLSearchParams(location.hash.slice(1));
const onePet = params.has("pet") || params.has("a");
const QUICK = [10, 20, 50]; // RM

let model;
let site;
let prices;
let shared; // { pets, food, online }, what everyone sees
let everyone; // the pets of the list, longest expected wait first

// Keeps a gift for everyone. Resolves to false if the shared list can't be reached.
async function keep(parts) {
  try {
    Object.assign(shared.food, await giveFood(parts));
    return true;
  } catch (error) {
    console.warn("Couldn't save the gift.", error);
    return false;
  }
}

// The buttons above the typed amount. The last one is the biggest gift that makes sense.
const quickAmounts = (last, lastWords, words) => [
  ...QUICK.filter((rm) => rm < last).map((rm) => [rm, words(fedBy(rm, prices).meals)]), [last, lastWords],
];

function feedAll() {
  const shelter = makeShelter(model, site, everyone);
  let days = startDays(shelter, shared.food, today());
  const type = () => Number($("give").elements.type.value);
  const total = () => countPets(shelter, { type: type() });
  const needFood = () => total() - countPets(shelter, { type: type(), days });
  const counted = (n) => `${n} ${["pet", "dog", "cat"][type()]}${n === 1 ? "" : "s"}`;

  function showToday() {
    const all = countPets(shelter);
    const fed = countPets(shelter, { days });
    $("fed-today").textContent = `${fed} of ${all} pets have food today.`;
    $("still").textContent = fed < all ? `${all - fed} to go.` : "New gifts now pay for tomorrow.";
    Object.assign($("bar"), { max: all, value: fed });
    $("next").textContent = `Next in line: ${list.format(feed(days, shelter, 4).meals.map(({ i }) => shelter[i].page.name))}.`;
  }

  function plan(meals) {
    const given = feed(days, shelter, meals, type());
    const pets = given.meals.reduce((sum, meal) => sum + meal.pets, 0);
    const perDay = [...new Set(given.meals.map((meal) => meal.day))].map((ahead) => [
      given.meals.filter((meal) => meal.day === ahead).reduce((sum, meal) => sum + meal.pets, 0),
      ["today", "tomorrow"][ahead] ?? `on ${untilText(ahead + 1)}`,
    ]);
    const names = given.meals.map(({ i }) => shelter[i].page.name);
    const shown = names.length > 4 ? [...names.slice(0, 3), `${pets - 3} others`] : names;
    const tails = plural(pets, "tail");
    return {
      show: pets,
      line: given.meals.flatMap((meal) => Array(meal.pets).fill(shelter[meal.i].page.animal)),
      picture: `${counted(pets)} in a garden, wagging their tails`,
      sentence: `feeds ${counted(pets)} for a day`,
      detail: perDay.length > 1 || perDay[0]?.[1] !== "today" ? list.format(perDay.map(([n, when]) => `${n} ${when}`)) : "",
      button: `Feed ${counted(pets)}`,
      title: `You keep ${tails} wagging!`,
      text: `Thank you so much! ${list.format(shown)} ${pets === 1 ? "has" : "have"} food because of you.`,
      medal: "And you win too: you are their best human! Tap a pet to pat it.",
      photo: { title: (name) => `${name || "I"} ${name ? "keeps" : "keep"} ${tails} wagging!`, text: `${counted(pets)} got a day of food.` },
      after: given.days,
      parts: giftParts(given.meals, shelter),
    };
  }

  async function save({ after, parts }) {
    days = after;
    showToday();
    const kept = await keep(parts);
    if (kept) days = startDays(shelter, shared.food, today()); // others may have given meanwhile
    showToday();
    return kept;
  }

  const giving = startGiving({
    prices,
    hosts: [],
    least: () => 1,
    most: () => Math.min(MOST, total()),
    plan,
    save,
    quick: () => {
      const hungry = needFood() || total();
      const last = Math.min(MOST, hungry);
      const words = last < hungry ? counted(last) : last < total() ? `last ${last}` : `all ${last}`;
      return quickAmounts(amountFor(last, prices), words, counted);
    },
  });
  document.title = "Feed them all: Tails Win";
  $("type").addEventListener("change", giving.restart);
  for (const id of ["type", "today", "line"]) $(id).hidden = false;
  showToday();
}

// Finds the pet of this page: from the list, from this device if nobody has checked it yet, or from an older link.
async function findPet() {
  const id = params.get("pet");
  if (!id) {
    const page = decodeLink(location.hash, model.features, site);
    return page && { page, risk: longWait(model, site.order, page.animal, page.waited), left: 0 };
  }
  const place = everyone.findIndex(({ page }) => page.id === id) + 1;
  const listed = everyone[place - 1];
  if (listed?.page.madeUp) return listed;
  const { pet, food } = shared.online && /^[a-z2-7]{20}$/.test(id) ? await readOne(id) : {};
  Object.assign(shared.food, food);
  const best = pet ?? myPet(id);
  const [found] = best ? rankAnimals([best], model, site, shared.food) : [];
  return found && { ...found, place, home: best.home, shown: best.shown };
}

function feedPet({ page, risk, left, home, shown, place }) {
  const { animal, id, madeUp, photo, story } = page;
  const { Quantity } = animal;
  const who = callName(page);
  const Who = upperFirst(who);

  $("title").textContent = home ? `${Who} found a home!` : `Feed ${who}`;
  document.title = `${$("title").textContent.replace("!", "")}: Tails Win`;
  $("lead").textContent = Quantity > 1 ? factsText(page) : `${upperFirst(speciesOf(animal))}, ${factsText(page)}`;
  $("lead").hidden = false;
  $("other").textContent = "Feed another pet";
  $("about").hidden = false;
  $("page").classList.add("one");
  $("page").classList.toggle("pictured", Boolean(photo));
  if (photo) Object.assign($("photo"), { src: photo, alt: `Photo of ${who}`, hidden: false });
  $("story").textContent = story;
  $("story").hidden = !story;
  $("source").textContent = madeUp
    ? `${Who} is made up, so that everyone can try this. The food starts again at zero every day.`
    : !id ? "These details come from the link you opened. Nobody has checked them, and a gift here isn't counted."
      : shown ? "A rescuer sent in these details, and a person looked at them first. In a live version, the rescuer would be checked too before any money is paid out."
        : "You sent in these details. A person looks at them before donors do.";

  function showFood() {
    const gifts = shared.food[id]?.gifts;
    $("food-now").textContent = left
      ? `Has food until ${untilText(left)}${gifts ? `, from ${plural(gifts, "gift")}` : ""}.`
      : "No food paid for yet. Yours could be the first.";
  }
  if (id && myPet(id)) showMine({ page, who: Who, shown, place, of: everyone.length, left: () => left, home });

  if (home) {
    $("wait").textContent = "Gifts now go to the pets that are still waiting.";
    $("gift").hidden = true;
    return;
  }
  const { so, next, chance } = waitWords(page, risk);
  $("wait").textContent = `${so}.${next ? ` ${next} (${chance}).` : ""}`;
  showFood();

  const room = () => Math.min(MOST, (MOST - left) * Quantity); // meals
  const full = () => {
    if (room() > 0) return false;
    $("full").replaceChildren(`${Who} has food until ${untilText(left)}. That is as far ahead as a gift can go. `,
      link("Feed the others", "feed.html"));
    $("full").hidden = false;
    $("give").hidden = true;
    return true;
  };

  startGiving({
    prices,
    hosts: Array(Math.min(6, Quantity)).fill(animal),
    least: () => Quantity,
    most: () => Math.max(Quantity, room()),
    plan(meals) {
      const more = Math.max(1, Math.floor(meals / Quantity));
      const until = untilText(left + more);
      return {
        show: more * Quantity,
        picture: `${Who} in a garden with ${plural(more * Quantity, "bowl")} of food`,
        sentence: `feeds ${who} for ${plural(more, "day")}`,
        detail: `until ${until}`,
        button: `Feed ${who}`,
        title: Quantity > 1 ? `You keep ${Quantity} tails wagging!` : `You keep ${who}'s tail wagging!`,
        text: `Thank you so much! ${Who} ${page.name || Quantity === 1 ? "has" : "have"} food until ${until} because of you.`,
        medal: `And you win too: you are ${who}'s best human! Tap ${Quantity > 1 ? "a pet to pat it" : `${who} for a pat`}.`,
        photo: { title: (name) => `${name || "I"} fed ${who}!`, text: `${Who} ${page.name || Quantity === 1 ? "has" : "have"} food until ${until}.` },
        parts: [{ who: id, meals: more, madeUp: Boolean(madeUp) }],
        more,
      };
    },
    async save({ more, parts }) {
      left = Math.min(MOST, left + more);
      const kept = !id || await keep(parts);
      if (id && kept) left = daysLeft(shared.food[id], madeUp);
      showFood();
      return kept;
    },
    quick: () => {
      const days = Math.floor(room() / Quantity);
      const feeds = (meals) => plural(Math.floor(meals / Quantity), "day");
      return quickAmounts(amountFor(days * Quantity, prices), plural(days, "day"), feeds);
    },
  });
  if (!full()) $("more").addEventListener("click", full);
}

function showNotes() {
  const { shelter_food: food, payment: fees } = prices;
  const month = new Date(food.published).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  $("food-note").append(
    `Food costs about RM${(food.per_day / (food.dogs + food.cats)).toFixed(2)} a day for each animal here. That is the average at the `,
    link("Seberang Perai SPCA in Penang", food.url),
    `, which spends about RM${food.per_day.toLocaleString("en")} a day to feed ${food.dogs.toLocaleString("en")} dogs and ${food.cats} cats (${month}). A dog probably costs a little more than that, and a cat a little less. The `,
    link("payment fee", fees.url),
    ` is taken off first: RM${fees.fpx.fixed.toFixed(2)} for online banking, or ${fees.card.percent}% on Malaysian cards. Tails Win takes nothing. Dollars use the rate of 16 December 2026.`,
  );
  $("notes").hidden = false;
}

function showMissing(title, text) {
  $("title").textContent = title;
  $("missing-text").textContent = text;
  $("missing").hidden = false;
}

addEventListener("hashchange", () => location.reload());
if (onePet) $("title").textContent = "Loading…";

try {
  [model, site, prices, shared] = await Promise.all([
    ...["model.json", "site-data.json", "prices.json"].map(load), readShared({ photos: false }),
  ]);
  everyone = rankAnimals(shared.pets, model, site, shared.food);
  const pet = onePet ? await findPet() : null;
  if (onePet && !pet) {
    showMissing("This pet isn't here", "It may still be waiting for a check, or the link is damaged.");
  } else {
    $("page").hidden = false;
    if (pet) feedPet(pet);
    else feedAll();
    showNotes();
  }
} catch (error) {
  console.error(error);
  $("page").hidden = true;
  showMissing("This page couldn't load", "Check your connection and reload the page.");
}
