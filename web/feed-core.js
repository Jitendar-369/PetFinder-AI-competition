// The shelter behind "Feed them all": who is in line for food, and who gets a gift. No DOM here, so Node can test it.
import { rankAnimals } from "./browse-core.js";
import { daysLeft, SHARED } from "./food-core.js";

const EACH = 50; // dogs, and as many cats
const NAMES = `Apam Asam Bambu Bayam Belang Biji Bintang Boba Buih Bulan Bunga Caramel Cendol Chico Cili Coco Comel Cookie
  Daun Debu Dodol Donat Durian Embun Gebu Ginger Gula Halia Honey Hujan Jagung Jambu Jelly Jingga Kacang Kapas Karipap Kaya
  Keju Keladi Kelapa Kentang Kerepek Keria Ketupat Kicap Kiwi Kuih Kunyit Labu Laksa Lemang Limau Lobak Lucky Madu Mangga
  Manggis Manja Mochi Muffin Murukku Nangka Nila Oat Ombak Onde Pandan Papaya Peanut Pelangi Pisang Popia Pudding Pulut
  Pumpkin Ragi Rambutan Rojak Roti Sagu Salji Santan Sawi Senja Serai Sirap Soya Sunny Susu Tapioca Taufu Tebu Teh Timun
  Toffee Ubi Wafer Waffle Zaitun`.split(/\s+/);

const kindOf = ({ page }) => page.animal.Type;
const sizeOf = ({ page }) => page.animal.Quantity;
const petsIn = (list) => list.reduce((sum, entry) => sum + sizeOf(entry), 0);

// How many pets of a type there are, 0 for both. With days, only the ones that have food on that day, where 0 is today.
export const countPets = (shelter, { type = 0, days, ahead = 0 } = {}) =>
  petsIn(shelter.filter((entry, i) => (!type || kindOf(entry) === type) && (!days || days[i] > ahead)));

// 50 dogs and 50 cats, all made up and the same on every visit.
function madeUpPets() {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = (...list) => list[Math.floor(random() * list.length)];
  return NAMES.map((name, i) => {
    const Type = 1 + (i % 2);
    const FurLength = pick(1, 1, 1, 2, 2, 3);
    const Age = pick(2, 3, 5, 8, 12, 18, 24, 36, 48, 60, 72, 96);
    return {
      name,
      madeUp: true,
      waited: pick(1, 4, 9, 16, 25, 36, 49, 64),
      Type,
      Age,
      Breed1: Type === 1 ? 307 : [266, 265, 264][FurLength - 1], // mixed breed, or domestic short, medium or long hair
      Breed2: 0,
      Gender: pick(1, 2),
      Color1: pick(1, 2, 3, 4, 5, 6, 7),
      Color2: pick(0, 1, 2, 3, 4, 5, 6, 7),
      Color3: 0,
      MaturitySize: pick(1, 2, 2, 3),
      FurLength,
      Vaccinated: pick(1, 1, 2),
      Dewormed: 1,
      Sterilized: Age < 6 ? 2 : pick(1, 1, 2),
      Health: 1,
      State: 41326,
      Quantity: 1,
      Fee: 0,
      PhotoAmt: 3,
      VideoAmt: 0,
      story: "",
    };
  });
}

// The pets donors can browse, and made-up ones that fill the shelter up to 50 dogs and 50 cats. listed comes from
// rankAnimals. The longest expected wait comes first, with dogs and cats taking turns.
export function makeShelter(model, site, listed = []) {
  const extra = rankAnimals(madeUpPets(), model, site);
  const [dogs, cats] = [1, 2].map((type) => {
    const mine = listed.filter((entry) => kindOf(entry) === type);
    const room = Math.max(0, EACH - petsIn(mine));
    const fill = extra.filter((entry) => kindOf(entry) === type).slice(0, room).map((entry) => ({ ...entry, extra: true }));
    return [...mine, ...fill].sort((a, b) => b.risk - a.risk);
  });
  const line = [];
  while (dogs.length || cats.length) line.push(...dogs.splice(0, 1), ...cats.splice(0, 1));
  return line;
}

// Each day of food goes to the pet that has the fewest, and among those to the first in line. Animals listed as a group
// eat together, or not at all. days[i] is how many days of food place i in the line has. Type 0 is both, 1 dogs, 2 cats.
export function feed(days, shelter, count, type = 0) {
  const next = [...days];
  const meals = [];
  const group = shelter.flatMap((entry, i) => (!type || kindOf(entry) === type ? [i] : []));
  for (let left = count; left > 0;) {
    const fits = group.filter((i) => sizeOf(shelter[i]) <= left);
    if (!fits.length) break;
    const i = fits.reduce((best, j) => (next[j] < next[best] ? j : best));
    meals.push({ i, day: next[i], pets: sizeOf(shelter[i]) });
    next[i]++;
    left -= sizeOf(shelter[i]);
  }
  return { days: next, meals };
}

// Who has food now. food holds what people paid for, by id. The extras share theirs from the front of the line.
export function startDays(shelter, food, day) {
  const days = shelter.map(({ extra, page }) => (extra ? 0 : daysLeft(food[page.id], page.madeUp, day)));
  for (const type of [1, 2]) {
    const extras = shelter.flatMap((entry, i) => (entry.extra && kindOf(entry) === type ? [i] : []));
    const meals = daysLeft(food[SHARED[type]], true, day);
    extras.forEach((i, place) => { days[i] = Math.ceil((meals - place) / extras.length); });
  }
  return days.map((n) => Math.max(0, n));
}

// What to save for a gift: how many more days of food each pet gets, or how many meals the extras share.
export function giftParts(meals, shelter) {
  const parts = new Map();
  for (const { i } of meals) {
    const { extra, page } = shelter[i];
    const who = extra ? SHARED[page.animal.Type] : page.id;
    const part = parts.get(who) ?? { who, meals: 0, madeUp: Boolean(page.madeUp) };
    part.meals++;
    parts.set(who, part);
  }
  return [...parts.values()];
}
