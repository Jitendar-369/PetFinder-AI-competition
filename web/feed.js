// feed.html feeds the whole shelter. With #pet=<id> it is the page of one pet.
import { rankAnimals } from "./browse-core.js";
import { myPet } from "./device.js";
import { $, link, load } from "./dom.js";
import { feedAll } from "./feed-all.js";
import { feedPet, findPet } from "./feed-one.js";
import { ALL, monthlyBox } from "./monthly.js";
import { giveFood, readShared } from "./store.js";

const params = new URLSearchParams(location.hash.slice(1));
const onePet = params.has("pet") || params.has("a");

function showNotes({ shelter_food: food, payment: fees }) {
  const month = new Date(food.published).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  $("food-note").append(
    `Food costs about RM${(food.per_day / (food.dogs + food.cats)).toFixed(2)} a day for each animal here. That is the average at the `,
    link("Seberang Perai SPCA in Penang", food.url),
    `, which spends about RM${food.per_day.toLocaleString("en")} a day to feed ${food.dogs.toLocaleString("en")} dogs and ${food.cats} cats (${month}). A dog probably costs a little more than that, and a cat a little less. The `,
    link("payment fee", fees.url),
    ` is taken off first: RM${fees.fpx.fixed.toFixed(2)} for online banking, ${fees.card.percent}% on Malaysian cards, and ${fees.monthly.percent}% plus RM${fees.monthly.fixed.toFixed(2)} for a monthly gift. Dollars use the rate of 16 December 2026.`,
  );
  $("notes").hidden = false;
}

function showMissing(title, text) {
  $("title").textContent = title;
  $("missing-text").textContent = text;
  $("missing").hidden = false;
}

addEventListener("hashchange", () => location.reload());
for (const button of document.querySelectorAll(".again")) button.addEventListener("click", () => location.reload());
if (onePet) $("title").textContent = "Loading…";

try {
  const [model, site, prices, shared] = await Promise.all([
    ...["model.json", "site-data.json", "prices.json"].map(load), readShared(),
  ]);
  const everyone = rankAnimals(shared.pets, model, site, shared.food); // longest expected wait first
  const monthly = monthlyBox(onePet ? params.get("pet") : ALL, everyone);
  const page = {
    model, site, prices, shared, everyone, monthly,
    // Keeps a gift for everyone. Resolves to false if the shared list can't be reached.
    async keep(parts) {
      try {
        Object.assign(shared.food, await giveFood(parts));
        return true;
      } catch (error) {
        console.warn("Couldn't save the gift.", error);
        return false;
      }
    },
  };
  const pet = onePet ? await findPet(params, page) : null;
  if (onePet && !pet) {
    showMissing("This pet isn't on the list", myPet(params.get("pet"))
      ? "The staff took it off for good."
      : "A person may still have to check it, its rescuer may have taken it off, or the link is damaged.");
    monthly.moveOn(false);
  } else {
    $("page").hidden = false;
    if (pet) feedPet(pet, page);
    else feedAll(page);
    showNotes(prices);
  }
} catch (error) {
  console.error(error);
  $("page").hidden = true;
  $("missing-again").hidden = false;
  showMissing("This page couldn't load", "Check your connection and try again.");
}
