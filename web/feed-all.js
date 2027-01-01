// "Feed them all" on feed.html: one gift for many pets.
import { $ } from "./dom.js";
import { countPets, feed, giftParts, makeShelter, startDays } from "./feed-core.js";
import { MOST, today, untilText } from "./food-core.js";
import { startGiving } from "./give.js";
import { weekFrom } from "./names-core.js";
import { makeOffer } from "./names.js";
import { plural } from "./pet-core.js";

const list = new Intl.ListFormat("en-GB");

// shared is what everyone sees, and keep(parts) saves a gift there.
export function feedAll({ model, site, prices, shared, everyone, keep, monthly }) {
  const shelter = makeShelter(model, site, everyone);
  let days = startDays(shelter, shared.food, today());
  const type = () => Number($("give").elements.type.value);
  const total = () => countPets(shelter, { type: type() });
  const needFood = () => total() - countPets(shelter, { type: type(), days });
  const counted = (n) => `${n} ${["pet", "dog", "cat"][type()]}${n === 1 ? "" : "s"}`;
  const offer = makeOffer();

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
      whom: counted(pets),
      title: `You keep ${tails} wagging!`,
      text: `Thank you so much! ${list.format(shown)} ${pets === 1 ? "has" : "have"} food because of you.`,
      medal: "And you win too: you are their best human! Tap a pet to pat it.",
      photo: { title: (name) => `${name || "I"} ${name ? "keeps" : "keep"} ${tails} wagging!`, text: `${counted(pets)} got a day of food.` },
      after: given.days,
      parts: giftParts(given.meals, shelter),
      named: { who: pets === countPets(shelter) ? "everyone" : ["pets", "dogs", "cats"][type()], fed: pets },
    };
  }

  async function save({ after, parts, named }) {
    offer.close();
    days = after;
    showToday();
    const kept = await keep(parts);
    if (kept) {
      days = startDays(shelter, shared.food, today()); // others may have given meanwhile
      offer.open({ ...named, until: weekFrom() });
    }
    showToday();
    return kept;
  }

  monthly.show();
  const giving = startGiving({
    prices,
    hosts: [],
    monthly,
    least: () => 1,
    most: () => Math.min(MOST, total()),
    plan,
    save,
    words: counted,
    biggest() {
      const hungry = needFood() || total();
      const last = Math.min(MOST, hungry);
      return { meals: last, text: last < hungry ? counted(last) : last < total() ? `last ${last}` : `all ${last}` };
    },
  });
  document.title = "Feed them all: Tails Win";
  $("type").addEventListener("change", giving.restart);
  $("offline").hidden = shared.online;
  for (const id of ["type", "today", "line"]) $(id).hidden = false;
  showToday();
}
