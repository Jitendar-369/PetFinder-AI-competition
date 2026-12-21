// Ranks the animals donors can browse. No DOM here, so Node can test it.
import { predictRisk, textFeatures, toValues } from "./model.js";
import { decodeLink, encodeLink } from "./sponsor-core.js";

// Longest expected wait first. Animals with missing or invalid details are left out.
export function rankAnimals(list, model, site) {
  const ranked = [];
  for (const entry of list) {
    try {
      const animal = { ...entry, ...textFeatures(entry.name, entry.story) };
      const risk = predictRisk(model, toValues(model, animal));
      const hash = encodeLink(model.features, animal, entry.name, entry.story);
      const page = decodeLink(hash, model.features, site);
      if (page) ranked.push({ page, hash, risk });
    } catch (error) {
      console.warn("Left out one animal.", error.message);
    }
  }
  return ranked.sort((a, b) => b.risk - a.risk);
}

export function filterAnimals(ranked, { type = 0, state = "" } = {}) {
  return ranked.filter(({ page }) => (!type || page.animal.Type === type) && (!state || page.state === state));
}

// If every donor took the top of the list, one animal would get everything.
// This picks at random, and an animal with twice the risk is picked twice as often.
export function pickOne(ranked, random = Math.random) {
  let left = random() * ranked.reduce((sum, { risk }) => sum + risk, 0);
  return ranked.find(({ risk }) => (left -= risk) < 0) ?? ranked.at(-1) ?? null;
}
