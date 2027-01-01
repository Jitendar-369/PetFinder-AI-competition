// The page of one pet on feed.html.
import { longWait, rankAnimals } from "./browse-core.js";
import { myNames, myPet } from "./device.js";
import { $, link, make } from "./dom.js";
import { photoUrl } from "./firebase.js";
import { daysLeft, MONTH, MOST, today, untilText } from "./food-core.js";
import { openStage, startGiving } from "./give.js";
import { isOpen, stateOf } from "./mine-core.js";
import { showMine } from "./mine.js";
import { petLine, withMine } from "./names-core.js";
import { makeOffer, showNames } from "./names.js";
import { callName, decodeLink, factsText, plural, speciesOf, upperFirst, waitWords } from "./pet-core.js";
import { takeKey } from "./rescue.js";
import { readOne, reportPet } from "./store.js";

const FED = ["listed", "changed"]; // donors can feed a pet only while it is on the list

// Finds the pet in the page's address: a made-up one, one from the list, or an older link that holds the pet itself.
// Returns null if this visitor can't see such a pet.
export async function findPet(params, { model, site, shared, everyone }) {
  const id = params.get("pet");
  if (!id) {
    const page = decodeLink(location.hash, model.features, site);
    return page && { page, risk: longWait(model, site.order, page.animal, page.waited), left: 0, state: "listed" };
  }
  const place = everyone.findIndex(({ page }) => page.id === id);
  if (everyone[place]?.page.madeUp) return { ...everyone[place], state: "listed" };
  if (!/^[a-z2-7]{20}$/.test(id)) return null;

  const { pet, food } = await readOne(id);
  if (!pet) return null;
  if (params.has("key")) { // the rescuer's private link. The key must not stay in the address, which people share.
    await takeKey(id, params.get("key"));
    history.replaceState(null, "", `#pet=${id}`);
  }
  const state = stateOf(pet);
  const open = isOpen(pet);
  if (!myPet(id) && !open) return null;
  Object.assign(shared.food, food);
  // As long as nobody else can see the pet, its rescuer reads the details as they last sent them.
  const latest = open || !pet.fix ? pet : { ...pet, ...pet.fix, photo: photoUrl(pet.fix.photo) };
  const [found] = rankAnimals([latest], model, site, shared.food);
  return found && { ...found, state, open, pet, place: place + 1 };
}

const sourceText = ({ page: { animal, id, madeUp }, open }, who) => {
  if (madeUp) {
    const other = animal.Quantity > 1 ? `other ${speciesOf(animal)}s` : `another ${speciesOf(animal)}`;
    return `${who} is a made-up example, and the photo shows ${other}. So that everyone can try this, the demo empties its bowl again every night.`;
  }
  if (!id) return "These details come from the link you opened. Nobody has checked them, and a gift here isn't counted.";
  return open
    ? "A rescuer sent in these details, and a person looked at them first. In a live version, the rescuer would be checked too before any money is paid out."
    : "You sent in these details. A person looks at them before donors do.";
};

function closedText(state, who) {
  if (state === "old") return `Nobody has said for a while that ${who} is still waiting for a home, so gifts have to wait too. `;
  return `Donors can feed ${who} here once a person has checked it. `;
}

export function feedPet(found, { prices, shared, everyone, keep, monthly }) {
  const { page, risk, state, pet, place } = found;
  let { left } = found;
  const { animal, id, madeUp, photo, story } = page;
  const { Quantity } = animal;
  const who = callName(page);
  const Who = upperFirst(who);
  const hosts = Array(Math.min(6, Quantity)).fill(animal);

  function setTitle(text) {
    $("title").textContent = text;
    document.title = `${text.replace("!", "")}: Tails Win`;
  }

  function showHome() {
    setTitle(`${Who} found a home!`);
    $("wait").replaceChildren("Gifts now go to the pets that are still waiting. ", link("Choose another pet", "browse.html"));
    $("gift").hidden = true;
    monthly.moveOn(true);
  }

  setTitle(`Feed ${who}`);
  $("lead").textContent = Quantity > 1 ? factsText(page) : `${upperFirst(speciesOf(animal))}, ${factsText(page)}`;
  $("lead").hidden = false;
  $("other").textContent = "Feed another pet";
  $("about").hidden = false;
  $("page").classList.add("one");
  $("page").classList.toggle("pictured", Boolean(photo));
  if (photo) Object.assign($("photo"), { src: photo, alt: `Photo of ${who}` });
  $("picture").hidden = !photo;
  $("example").hidden = !madeUp;
  $("story").textContent = story;
  $("story").hidden = !story;
  $("source").textContent = sourceText(found, Who);

  const mine = id && myPet(id);
  if (mine) showMine({ page, pet, who: Who, place, of: everyone.length, food: shared.food[id], left });
  $("report").hidden = !pet || Boolean(mine);
  $("report").addEventListener("click", async () => {
    $("report").disabled = true;
    const sent = await reportPet(id).then(() => true, () => false);
    $("report").textContent = sent ? "Reported. The staff will look at this page." : "Couldn't send the report. Reload the page and try again.";
  });

  if (state === "home") {
    showHome();
    return;
  }
  const { so, next, chance } = waitWords(page, risk);
  $("wait").textContent = `${so}.${next ? ` ${next} (${chance}).` : ""}`;

  if (!FED.includes(state)) {
    monthly.moveOn(false);
    openStage(hosts).show(0);
    $("stage").setAttribute("aria-label", `${Who} in a garden`);
    $("give").hidden = true;
    $("full").replaceChildren(closedText(state, who), link("Feed the others", "feed.html"));
    $("full").hidden = false;
    return;
  }

  function showFood() {
    const gifts = shared.food[id]?.gifts;
    $("food-now").textContent = left
      ? `Has food until ${untilText(left)}${gifts ? `, from ${plural(gifts, "gift")}` : ""}.`
      : "No food paid for yet. Yours could be the first.";
    showNames($("food-names"), petLine(withMine(shared.names, myNames()), { id, left, pet: who }));
  }
  showFood();

  // Made-up pets never find a home, so a donor can only see that moment by asking for it.
  if (madeUp) {
    monthly.demo = make("button", { type: "button", className: "second", textContent: `Demo: ${who} finds a home` });
    monthly.demo.addEventListener("click", () => {
      showHome();
      $("food-now").textContent = `That was a demo. ${Who} is made up, and still on the list.`;
    });
  }
  monthly.show();

  const inDays = (meals) => Math.floor(meals / Quantity);
  const room = (often) => Math.min(MOST, (MOST - left) * Quantity, often ? MONTH * Quantity : Infinity); // meals
  const full = () => {
    if (room() > 0) return false;
    $("full").replaceChildren(`${Who} has food until ${untilText(left)}. That is as far ahead as a gift can go. `,
      link("Feed the others", "feed.html"));
    $("full").hidden = false;
    $("give").hidden = true;
    return true;
  };

  const offer = makeOffer(showFood);
  startGiving({
    prices,
    hosts,
    monthly,
    least: () => Quantity,
    most: (often) => Math.max(Quantity, room(often)),
    plan(meals, often) {
      const more = Math.max(1, inDays(meals));
      const until = untilText(left + more);
      return {
        show: more * Quantity,
        picture: `${Who} in a garden with ${plural(more * Quantity, "bowl")} of food`,
        sentence: `feeds ${who} for ${often && more === MONTH ? "the whole month" : plural(more, "day")}`,
        detail: often ? "" : `until ${until}`,
        whom: who,
        title: Quantity > 1 ? `You keep ${Quantity} tails wagging!` : `You keep ${who}'s tail wagging!`,
        text: `Thank you so much! ${Who} ${page.name || Quantity === 1 ? "has" : "have"} food until ${until} because of you.`,
        medal: `And you win too: you are ${who}'s best human! Tap ${Quantity > 1 ? "a pet to pat it" : `${who} for a pat`}.`,
        photo: {
          title: (name) => (often ? `${name || "I"} ${name ? "feeds" : "feed"} ${who} every month!` : `${name || "I"} fed ${who}!`),
          text: `${Who} ${page.name || Quantity === 1 ? "has" : "have"} food until ${until}.`,
        },
        parts: [{ who: id, meals: more, madeUp: Boolean(madeUp) }],
        more,
      };
    },
    async save({ more, parts }) {
      offer.close();
      left = Math.min(MOST, left + more);
      const kept = !id || await keep(parts);
      if (id && kept) {
        left = daysLeft(shared.food[id], madeUp);
        offer.open({ who: id, fed: more, until: today() + left - 1 }, who);
      }
      showFood();
      return kept;
    },
    words: (meals) => plural(inDays(meals), "day"),
    biggest(often) {
      const days = inDays(room(often));
      return { meals: days * Quantity, text: often && days === MONTH ? "all month" : plural(days, "day") };
    },
  });
  if (!full()) $("more").addEventListener("click", full);
}
