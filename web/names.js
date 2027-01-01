// Donors' names on their pages. After a gift, a donor may show theirs to others. Nothing is sent before they press the
// button for it.
import { keepNames, myNames } from "./device.js";
import { $, link, make } from "./dom.js";
import { letters } from "./lock.js";
import { isName, isOver, offerText, tidyName, toEntry } from "./names-core.js";
import { sendName } from "./store.js";

// Writes a line from petLine or weekLine, or hides it if there is nobody to name.
export function showNames(node, { text, waits }) {
  node.replaceChildren(text, waits ? make("small", { textContent: "So far, only you see your name here." }) : "");
  node.hidden = !text;
}

// The question in the thank-you box of feed.html. sent() runs after a name has gone to the list.
export function makeOffer(sent = () => {}) {
  let gift = null; // { id, who, fed, until, pet }. pet is what the pet is called, if the gift fed only one
  const typed = () => tidyName($("donor").value);

  function say(problem) {
    $("offer-problem").textContent = problem;
    $("offer-problem").hidden = !problem;
  }

  function refresh() {
    say("");
    if (gift) $("offer-text").textContent = offerText({ ...gift, name: typed() || "(your name)" }, gift.pet);
  }

  function setOpen(open) {
    $("offer").hidden = !open;
    $("donor-hint").textContent = open
      ? "For this photo. It isn't sent anywhere unless you press “Show my name”." : "Only for this photo. It isn't sent anywhere.";
  }

  $("donor").addEventListener("input", refresh);
  $("offer-yes").addEventListener("click", async () => {
    const asked = gift;
    const entry = toEntry(asked, typed());
    if (!isName(entry.name)) {
      say(entry.name ? "Please use only letters, without numbers or signs." : "Type your name first.");
      $("donor").focus();
      return;
    }
    $("offer-yes").disabled = true;
    say("");
    const problem = await sendName(entry).then(() => "", (error) => {
      console.error(error);
      return error.status === 403 ? "Your name can't be added right now. Maybe too many names are waiting for a check. Try again later."
        : "The list couldn't be reached. Try again in a moment.";
    });
    if (!problem) {
      keepNames([entry, ...myNames().filter((each) => !isOver(each))]);
      sent();
    }
    if (gift !== asked) return; // the donor has paid for another gift meanwhile
    $("offer-yes").disabled = false;
    if (problem) return say(problem);
    $("offer-ask").hidden = true;
    const there = asked.pet ? link("in the list of pets", `browse.html#pet=${asked.who}`) : link("above the list of pets", "browse.html");
    $("offer-news").replaceChildren(`Thank you, ${entry.name}! You can see your name `, there, " now. A person checks it before others do.");
    there.focus({ preventScroll: true });
  });

  return {
    // { who, fed, until } is what the gift did, as in names-core.js.
    open({ who, fed, until }, pet) {
      gift = { id: letters(8), who, fed, until, pet };
      $("offer-news").textContent = "";
      $("offer-ask").hidden = false;
      $("offer-yes").disabled = false;
      setOpen(true);
      refresh();
    },
    close() {
      gift = null;
      setOpen(false);
    },
  };
}
