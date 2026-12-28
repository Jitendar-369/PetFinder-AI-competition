// What a rescuer sees on their own pet's page, on the device that sent it: where it stands, sharing, and "found a home".
import { $ } from "./dom.js";
import { MOST, SHARED } from "./food-core.js";
import { plural } from "./pet-core.js";
import { foundHome, giveFood } from "./store.js";

async function share(who) {
  try {
    if (matchMedia("(pointer: coarse)").matches && navigator.share) {
      await navigator.share({ title: `Feed ${who}`, url: location.href });
      return "";
    }
    await navigator.clipboard.writeText(location.href);
    return "Link copied. Paste it into a chat or a post.";
  } catch (error) {
    return error.name === "AbortError" ? "" : "Couldn't share. Copy the address from your browser's address bar instead.";
  }
}

// left() says how many days of food the pet has. place is where it stands in line, out of all pets on the list.
export function showMine({ page, who, shown, place, of, left, home }) {
  const { id, animal } = page;
  const button = $("home");
  $("mine").hidden = false;
  $("mine-title").textContent = home ? `${who} found a home!` : shown ? `${who} is on the list` : `${who}'s page is ready`;
  $("mine-text").textContent = home ? "Donors no longer see this page in the list."
    : shown ? `Donors can see and feed ${who} now. ${who} is number ${place} of ${of} in line.`
      : "A person looks at every new pet before donors see it. Until then this page opens only on this device, so keep its address.";
  $("mine-share").hidden = !shown || Boolean(home);
  $("mine-share").addEventListener("click", async () => { $("mine-status").textContent = await share(who); });

  button.hidden = Boolean(home);
  button.textContent = `${who} found a home`;
  let sure = false;
  button.addEventListener("click", async () => {
    if (!sure) {
      sure = true;
      button.textContent = `Yes, take ${who} off the list`;
      return;
    }
    button.disabled = true;
    try {
      await foundHome(id);
    } catch (error) {
      console.error(error);
      button.disabled = false;
      $("mine-status").textContent = "The list couldn't be reached. Try again in a moment.";
      return;
    }
    button.hidden = true;
    const meals = Math.min(MOST, left() * animal.Quantity);
    const passedOn = meals && await giveFood([{ who: SHARED[animal.Type], meals, madeUp: true }]).then(() => true, () => false);
    $("mine-status").textContent = `Wonderful! ${passedOn ? `The food that was left now feeds ${plural(meals, "other pet")}.` : ""}`;
  });
}
