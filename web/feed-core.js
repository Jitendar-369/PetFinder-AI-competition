// The shelter and the counting behind "Feed them all". No DOM here, so Node can test it.
import { rankAnimals } from "./browse-core.js";
import { afterFee } from "./sponsor-core.js";

const NAMES = `Apam Asam Bambu Bayam Belang Biji Bintang Boba Buih Bulan Bunga Caramel Cendol Chico Cili Coco Comel Cookie
  Daun Debu Dodol Donat Durian Embun Gebu Ginger Gula Halia Honey Hujan Jagung Jambu Jelly Jingga Kacang Kapas Karipap Kaya
  Keju Keladi Kelapa Kentang Kerepek Keria Ketupat Kicap Kiwi Kuih Kunyit Labu Laksa Lemang Limau Lobak Lucky Madu Mangga
  Manggis Manja Mochi Muffin Murukku Nangka Nila Oat Ombak Onde Pandan Papaya Peanut Pelangi Pisang Popia Pudding Pulut
  Pumpkin Ragi Rambutan Rojak Roti Sagu Salji Santan Sawi Senja Serai Sirap Soya Sunny Susu Tapioca Taufu Tebu Teh Timun
  Toffee Ubi Wafer Waffle Zaitun`.split(/\s+/);

// 50 dogs and 50 cats in line for food, all made up and the same on every visit.
// Dogs and cats take turns, and in each the longest expected wait comes first.
export function makeShelter(model, site) {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = (...list) => list[Math.floor(random() * list.length)];
  const animals = NAMES.map((name, i) => {
    const Type = 1 + (i % 2);
    const FurLength = pick(1, 1, 1, 2, 2, 3);
    const Age = pick(2, 3, 5, 8, 12, 18, 24, 36, 48, 60, 72, 96);
    return {
      name,
      story: `${name} is ${pick("calm", "playful", "shy at first", "friendly")} and ${pick("likes people", "sleeps a lot", "loves food")}.`,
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
      PhotoAmt: pick(1, 2, 3, 4, 5, 6),
      VideoAmt: 0,
    };
  });
  const ranked = rankAnimals(animals, model, site);
  const [dogs, cats] = [1, 2].map((type) => ranked.filter(({ page }) => page.animal.Type === type));
  return dogs.flatMap((dog, i) => (random() < 0.5 ? [dog, cats[i]] : [cats[i], dog]));
}

// How many pets a gift feeds for a day, after the payment fee. Amounts in RM.
export function fedBy(amount, prices, method = "fpx") {
  const food = prices.shelter_food;
  const { fee, net } = afterFee(amount, method, prices);
  return { fee, net, count: Math.floor((net * (food.dogs + food.cats)) / food.per_day) };
}

// days[i] is how many days of food pet i has. Each day of food goes to the pet that has the fewest,
// and among those to the first in line. Type 0 is both, 1 dogs, 2 cats.
export function feed(days, shelter, count, type = 0) {
  const next = [...days];
  const group = shelter.flatMap(({ page }, i) => (!type || page.animal.Type === type ? [i] : []));
  const meals = [];
  while (meals.length < count) {
    const i = group.reduce((best, j) => (next[j] < next[best] ? j : best));
    meals.push({ i, day: next[i] });
    next[i]++;
  }
  return { days: next, meals };
}

// The link holds two totals. Pets are always fed in the same order, so these bring back who has food.
export function encodeFed(days, shelter) {
  const total = (type) => days.reduce((sum, n, i) => sum + (shelter[i].page.animal.Type === type ? n : 0), 0);
  return `#dogs=${total(1)}&cats=${total(2)}`;
}

// Anyone can write a link, so it is checked. Returns null if anything is off.
export function decodeFed(hash, shelter) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const totals = ["dogs", "cats"].map((key) => params.get(key) ?? "");
  if (!totals.every((n) => /^\d{1,4}$/.test(n))) return null;
  return totals.reduce((days, n, i) => feed(days, shelter, Number(n), i + 1).days, shelter.map(() => 0));
}
