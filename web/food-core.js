// What a gift feeds, and until when. No DOM here, so Node can test it.

export const MIN_GIFT = 5; // in RM
export const MOST = 100; // a gift feeds up to 100 pets for a day, or one pet for up to 100 days
export const MONTH = 31; // days that a monthly gift feeds one pet at most, so that no day is missing in a long month

// The made-up pets that only fill the shelter share two counts of meals, one for the dogs and one for the cats.
export const SHARED = { 1: "dogs", 2: "cats" };

const DAY = 86400000;
const MALAYSIA = 8 * 3600000; // its clock is 8 hours ahead

// Days are whole numbers since 1970, on Malaysia's calendar.
export const today = (now = Date.now()) => Math.floor((now + MALAYSIA) / DAY);

export const dateText = (day) =>
  new Date(day * DAY).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

// The last day with food, for a pet that has this many days of it. Today is the first.
export const untilText = (days, day = today()) => dateText(day + days - 1);

// Amounts in RM. Works in sen to avoid floating point drift.
export function afterFee(amount, method, prices) {
  const rate = prices.payment[method];
  const giftSen = Math.round(amount * 100);
  const feeSen = Math.round(rate.fixed * 100 + (giftSen * rate.percent) / 100);
  return { fee: feeSen / 100, net: (giftSen - feeSen) / 100 };
}

// How many pets a gift feeds for a day. That is also how many days it feeds one pet.
export function fedBy(amount, prices, method = "fpx") {
  const food = prices.shelter_food;
  const { fee, net } = afterFee(amount, method, prices);
  return { fee, net, meals: Math.min(MOST, Math.floor((net * (food.dogs + food.cats)) / food.per_day)) };
}

// The smallest whole amount that pays for this many meals, with any of these payment methods. No gift pays for more than
// MOST.
export function amountFor(meals, prices, methods = ["fpx", "card"]) {
  const wanted = Math.min(MOST, meals);
  let amount = MIN_GIFT;
  while (methods.some((method) => fedBy(amount, prices, method).meals < wanted)) amount++;
  return amount;
}

// The day of the next payment after this day. A monthly gift is paid on the day of the month when it started, or on the
// last day of a shorter month.
export function nextGift(start, day = today()) {
  const first = new Date(start * DAY);
  for (let months = 1; ; months++) {
    const [year, month] = [first.getUTCFullYear(), first.getUTCMonth() + months];
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const next = Date.UTC(year, month, Math.min(first.getUTCDate(), last)) / DAY;
    if (next > day) return next;
  }
}

// Food is kept as { day, meals }: how many days of it a pet had on that day.
// Made-up pets start hungry every day, so everyone can try the demo.
export function daysLeft(food, madeUp, day = today()) {
  if (!food || (madeUp && food.day !== day)) return 0;
  return Math.max(0, food.meals - (day - food.day));
}
