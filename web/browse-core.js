// Who comes first: pets without food, and then the ones that will probably wait longest for a home.
// No DOM here, so Node can test it.
import { daysLeft } from "./food-core.js";
import { predictRisk, textFeatures, toValues } from "./model.js";
import { packListing, readPet } from "./pet-core.js";

// The chance that a pet waits over 100 days in all. A better listing must not cost a pet its place, so the parts a
// rescuer can improve are held at typical values. The quick adoptions are over after a while, so a pet that is still
// waiting is likelier to wait long. Tested in src/validate_order.py.
export const longWait = (model, { typical, left }, animal, waited) =>
  afterWaiting(predictRisk(model, toValues(model, { ...animal, ...typical })), waited, left);

// risk is the chance on the first day. left says how many of the quick adoptions are still to come after some days.
export function afterWaiting(risk, waited, left) {
  const [last] = left.at(-1);
  if (waited >= last) return 1;
  const after = left.findIndex(([days]) => days > waited);
  const [[from, high], [to, low]] = [left[after - 1], left[after]];
  const share = high + ((low - high) * (waited - from)) / (to - from);
  return risk / (risk + (1 - risk) * share);
}

// Takes the made-up pets of animals.json, and the pets that rescuers sent in. Pets with missing or invalid details are
// left out. food holds what people paid for, by the pet's id.
export function rankAnimals(list, model, site, food = {}) {
  const ranked = [];
  for (const entry of list) {
    try {
      const listing = entry.listing ??
        packListing(model.features, { ...entry, ...textFeatures(entry.name, entry.story) });
      const { id, name, story, since, sent, photo, look, madeUp } = entry;
      const page = readPet({ listing, id, name, story, since, sent, photo, look, madeUp }, model.features, site);
      if (!page) throw new Error("invalid details");
      if (entry.waited !== undefined) page.waited = entry.waited; // made-up pets have always waited this long
      ranked.push({ page, risk: longWait(model, site.order, page.animal, page.waited), left: daysLeft(food[id], madeUp) });
    } catch (error) {
      console.warn("Left out one pet.", error.message);
    }
  }
  return ranked.sort((a, b) => (a.left > 0) - (b.left > 0) || b.risk - a.risk || b.page.waited - a.page.waited);
}

export function filterAnimals(ranked, { type = 0, state = "" } = {}) {
  return ranked.filter(({ page }) => (!type || page.animal.Type === type) && (!state || page.state === state));
}

// If every donor took the top of the list, one pet would get everything. This picks at random among the pets without
// food, and a pet with twice the risk is picked twice as often.
export function pickOne(ranked, random = Math.random) {
  const hungry = ranked.filter(({ left }) => !left);
  const list = hungry.length ? hungry : ranked;
  let point = random() * list.reduce((sum, { risk }) => sum + risk, 0);
  return list.find(({ risk }) => (point -= risk) < 0) ?? list.at(-1) ?? null;
}
