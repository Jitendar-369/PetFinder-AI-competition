// What a rescuer reads about their own pet. No DOM here, so Node can test it.
import { dateText, daysLeft, today, untilText } from "./food-core.js";
import { FRESH, isFresh, plural } from "./pet-core.js";

const ASK_AFTER = 30; // days, before the site asks whether a pet still waits for a home

// Why staff sent a pet back. They choose one, and the rescuer reads it.
export const REASONS = {
  photo: "The photo doesn't show the pet well enough.",
  used: "The photo is already used for another pet.",
  contact: "The story has a phone number, an account or a link. Donors pay only through this site.",
  odd: "Some details don't fit together, such as the age and the waiting date.",
};

export function stateOf(pet, day = today()) {
  if (pet.removed) return "removed";
  if (pet.home) return "home";
  if (!pet.shown) return pet.check ? "new" : pet.why ? "returned" : "off";
  if (!isFresh(pet, day)) return "old";
  return pet.check ? "changed" : "listed";
}

// Whether others may see a pet. Only staff can show one. They leave a print when they do, and a reason when they send a pet
// back. So if its rescuer says that it found a home, others can read that only if the last word of the staff was yes.
export const isOpen = (pet) => Boolean(pet.shown || (pet.home && pet.print !== undefined && !pet.why));

const WORDS = {
  new: ["Waiting for a check", "A person looks at every new pet before donors see it. Come back later to see how it went."],
  listed: ["On the list", "Donors can see this pet and pay for its food."],
  changed: ["On the list", "Donors still see the old details. A person looks at your correction first."],
  old: ["Still waiting for a home?", "Donors don't see this pet until you answer, because nobody has said so for a while."],
  returned: ["Please correct something", "Then a person looks at it again."],
  off: ["Not on the list", "You took it off. To bring it back, check the details and send them again."],
  home: ["Found a home!", "Wonderful! Gifts now go to the pets that are still waiting."],
  removed: ["Removed", "The staff took this pet off the list for good."],
};

// pet comes from readMine. ask is true when the rescuer should say whether the pet still waits.
export function newsOf(pet, day = today()) {
  const state = stateOf(pet, day);
  const [title, text] = WORDS[state];
  const reason = !pet.check && REASONS[pet.why];
  const ask = state === "old" || (["listed", "changed"].includes(state) && day - pet.seen >= ASK_AFTER);
  return {
    state,
    title,
    text: [
      state === "listed" && reason ? `Your last correction wasn't used. ${reason}` : state === "returned" && reason, text,
      ask && state !== "old" && `Is it still waiting for a home? Without an answer it leaves the list after ${dateText(pet.seen + FRESH)}.`,
    ].filter(Boolean).join(" "),
    ask,
  };
}

// heard is how many gifts the rescuer knows about already.
export function foodNews(food, heard = 0, day = today()) {
  const left = daysLeft(food, false, day);
  const gifts = food?.gifts ?? 0;
  const news = gifts > heard ? (heard ? `${plural(gifts - heard, "new gift")} since your last visit. ` : gifts > 1 ? `${gifts} gifts so far. ` : "The first gift is here! ") : "";
  return `${news}${left ? `Has food until ${untilText(left, day)}.` : "No food paid for yet."}`;
}
