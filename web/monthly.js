// Monthly gifts. There are no accounts and nothing is paid, so this device remembers them. When a pet finds a home, its
// gift moves on to the next pet in line.
import { keepGifts, myGifts } from "./device.js";
import { $, link, make } from "./dom.js";
import { dateText, nextGift, today } from "./food-core.js";
import { callName, upperFirst } from "./pet-core.js";

export const ALL = "all"; // a gift for the whole shelter, instead of a pet's id

const without = (who) => myGifts().filter((gift) => gift.who !== who);
export const giftFor = (who) => myGifts().find((gift) => gift.who === who);
export const pageOf = ({ who }) => (who === ALL ? "feed.html" : `feed.html#pet=${who}`);

// feeds says whom it feeds, such as "Kopi" or "12 cats".
export const startGift = (who, feeds, rm, day = today()) => keepGifts([...without(who), { who, feeds, rm, start: day }]);
export const stopGift = (who) => keepGifts(without(who));

// everyone is the line of pets from rankAnimals. The gift goes to the first one that this donor doesn't feed monthly yet.
export function moveGift(who, everyone) {
  const [gift, others] = [giftFor(who), without(who)];
  const next = everyone.find(({ page }) => page.id !== who && !others.some((other) => other.who === page.id))?.page;
  const moved = { ...gift, who: next?.id ?? ALL, feeds: next ? callName(next) : "all of them", from: gift.feeds };
  keepGifts([...others, moved]);
  return moved;
}

// The box at the top of feed.html, for a donor who feeds this pet, or all of them, every month.
export function monthlyBox(who, everyone) {
  let gift = giftFor(who);
  const box = {
    demo: null, // one more button, if the page has one
    stopped() {}, // the page can replace this
    canStart: () => Boolean(who) && !giftFor(who),

    start(feeds, rm) {
      startGift(who, feeds, rm);
      box.show();
    },

    show() {
      gift = giftFor(who);
      if (!gift) return;
      const before = gift.from ? ` This gift fed ${gift.from} before.` : "";
      tell(`You feed ${gift.feeds} every month`,
        `RM${gift.rm} each time. The next payment is on ${dateText(nextGift(gift.start))} (pretend).${before}`, stopButton(), box.demo);
    },

    // The pet found a home, or it left the list.
    moveOn(foundHome) {
      if (!gift) return;
      const before = gift.feeds;
      gift = moveGift(who, everyone);
      const meet = link(gift.who === ALL ? "See them" : `Meet ${gift.feeds}`, pageOf(gift));
      meet.className = "main button";
      tell(foundHome ? `You kept ${before} fed until this day!` : `${upperFirst(before)} left the list`,
        `${foundHome ? "Thank you! " : ""}Your RM${gift.rm} a month now feeds ${gift.feeds}${gift.who === ALL ? "" : ", the next in line"}.`,
        meet, stopButton());
    },
  };

  function tell(title, text, ...buttons) {
    $("monthly-title").textContent = title;
    $("monthly-text").textContent = text;
    $("monthly-buttons").replaceChildren(...buttons.filter(Boolean));
    $("monthly").hidden = false;
  }

  function stopButton() {
    const button = make("button", { type: "button", className: "second", textContent: "Stop" });
    let sure = false;
    button.addEventListener("click", () => {
      if (!sure) {
        sure = true;
        button.textContent = "Yes, stop it";
        return;
      }
      stopGift(gift.who);
      tell("Your monthly gift has stopped", "Thank you for every bowl you filled!");
      box.stopped();
    });
    return button;
  }

  return box;
}
