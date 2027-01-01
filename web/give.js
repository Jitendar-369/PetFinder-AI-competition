// The gift box on feed.html: drag to choose, pay, and then the thank-you. It doesn't know whom a gift feeds. feed.js says so.
import { $, make } from "./dom.js";
import { amountFor, dateText, fedBy, MIN_GIFT, nextGift, today } from "./food-core.js";
import { drawKeepsake, giveAway, SAVE_WORDS } from "./keepsake.js";
import { makeStage } from "./stage.js";

const CURVE = 1.7; // gives small gifts more room on the slider
const START = 20; // RM
const QUICK = [10, 20, 50]; // RM
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const sen = (n) => `RM${n.toFixed(2)}`;

// The garden with the pets in it. They follow the pointer with their eyes, and can be patted.
export function openStage(hosts) {
  const canvas = $("stage");
  const stage = makeStage(canvas, { hosts });
  canvas.addEventListener("pointermove", ({ clientX, clientY }) => stage.look(clientX, clientY));
  canvas.addEventListener("pointerleave", () => stage.look());
  canvas.addEventListener("click", ({ clientX, clientY }) => stage.pat(clientX, clientY));
  return stage;
}

// hosts are the pets that are always in the picture, for a page about one pet.
// least() and most(often) say how many meals a gift may pay for. often is true for a monthly gift.
// plan(meals, often) says what those meals do: { show, line, sentence, detail, whom, title, text, medal, photo }.
// words(meals) is short text for a button, such as "13 days". biggest(often) is the last button: { meals, text }.
// save(plan) keeps the gift, and resolves to false if it couldn't be kept for everyone.
// monthly comes from web/monthly.js. It says whether a monthly gift can start here, and remembers it.
export function startGiving({ prices, hosts, least, most, plan, words, biggest, save, monthly }) {
  const [give, payment, thanks] = ["give", "payment", "thanks"].map($);
  const drag = $("drag");
  const stage = openStage(hosts);
  let [low, high] = [MIN_GIFT, MIN_GIFT];
  let amount = START;
  let now; // what the chosen amount does
  let gliding = 0;
  let looking = 0;

  const toAmount = (place) => Math.round(low + (high - low) * (place / 100) ** CURVE);
  const toPlace = (rm) => 100 * ((rm - low) / (high - low || 1)) ** (1 / CURVE);
  const isMonthly = () => monthly.canStart() && give.elements.often.value === "monthly";
  const methods = () => (isMonthly() ? ["monthly"] : ["fpx", "card"]);

  // Moves the paw, the bubble above it and the filled part of the track.
  function setPaw(place) {
    drag.value = place;
    $("drag-row").style.setProperty("--at", place / 100);
  }

  function glide(to) {
    cancelAnimationFrame(gliding);
    const [from, start] = [Number(drag.value), performance.now()];
    if (calm.matches) return setPaw(to);
    const step = (time) => {
      const t = clamp((time - start) / 550, 0, 1);
      setPaw(from + (to - from) * (1 - (1 - t) ** 3));
      if (t < 1) gliding = requestAnimationFrame(step);
    };
    gliding = requestAnimationFrame(step);
  }

  // The pets follow the paw with their eyes, for a moment longer than it moves.
  function lookAtPaw() {
    const box = drag.getBoundingClientRect();
    stage.look(box.left + 24 + ((box.width - 48) * drag.value) / 100, box.top);
    clearTimeout(looking);
    looking = setTimeout(() => stage.look(), 1200);
  }

  function refresh() {
    const often = isMonthly();
    const { fee, net, meals } = fedBy(amount, prices, often ? "monthly" : payment.elements.method.value);
    now = { ...plan(Math.min(meals, most(often)), often), often, fee, net };
    if (now.line) stage.setLine(now.line);
    stage.show(now.show);
    $("stage").setAttribute("aria-label", now.picture);
    const whole = `${often ? "Every month, " : ""}RM${amount} ${now.sentence}`;
    $("feeds").textContent = whole;
    const dollars = Math.round((amount / prices.usd.myr_per_usd) * 10) / 10;
    $("detail").textContent = `${now.detail ? `${now.detail}, ` : ""}about US$${dollars.toFixed(2)}${often ? " a month" : ""}`;
    $("bubble").textContent = `RM${amount}`;
    drag.setAttribute("aria-valuetext", whole);
    for (const button of $("quick").children) button.setAttribute("aria-pressed", Number(button.value) === amount);
    $("go").textContent = `Feed ${now.whom}${often ? " every month" : ""}`;
    $("payment-title").textContent = whole;
    $("method").hidden = often;
    $("approve").hidden = !often;
    $("approve").textContent = `Your card pays RM${amount} today, and again each month. The next time is ${dateText(nextGift(today()))}. You can stop whenever you like.`;
    $("bill-gift").textContent = sen(amount);
    $("bill-fee").textContent = sen(fee);
    $("bill-net").textContent = sen(net);
    $("pay").textContent = `Pay RM${amount}${often ? " a month" : ""} (pretend)`;
  }

  function choose(rm, { from } = {}) {
    amount = clamp(rm, low, high);
    if (from !== "typed") $("typed").value = amount;
    if (from !== "paw") glide(toPlace(amount));
    $("give-error").hidden = true;
    $("typed").removeAttribute("aria-invalid");
    refresh();
  }

  // Sets everything up for whom the gift feeds now. Call it again when that changes.
  function restart() {
    $("often").hidden = !monthly.canStart();
    const often = isMonthly();
    high = amountFor(most(often), prices, methods());
    low = Math.min(high, amountFor(least(), prices, methods()));
    $("typed").max = high;
    $("drag-row").hidden = high === low;
    const last = biggest(often);
    const lastAmount = amountFor(last.meals, prices, methods());
    const quick = [
      ...QUICK.filter((rm) => rm < lastAmount).map((rm) => [rm, words(fedBy(rm, prices, methods()[0]).meals)]),
      [lastAmount, last.text],
    ];
    $("quick").replaceChildren(...quick.map(([rm, text]) =>
      make("button", { type: "button", value: rm }, `RM${rm} `, make("small", { textContent: text }))));
    choose(amount);
  }

  const showStep = (step) => [give, payment, thanks].forEach((each) => { each.hidden = each !== step; });

  drag.addEventListener("input", () => {
    cancelAnimationFrame(gliding);
    setPaw(Number(drag.value));
    const next = toAmount(Number(drag.value));
    if (next !== amount) choose(next, { from: "paw" });
    lookAtPaw();
  });
  drag.addEventListener("keydown", (event) => {
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[event.key];
    if (!step) return;
    event.preventDefault();
    choose(amount + step);
    lookAtPaw();
  });
  $("often").addEventListener("change", restart);
  monthly.stopped = () => { if (!give.hidden) restart(); };
  $("quick").addEventListener("click", ({ target }) => {
    const button = target.closest("button");
    if (button) choose(Number(button.value));
  });
  const typedOk = () => {
    const rm = $("typed").valueAsNumber;
    return Number.isInteger(rm) && rm >= low && rm <= high;
  };
  $("typed").addEventListener("input", () => {
    if (typedOk()) choose($("typed").valueAsNumber, { from: "typed" });
  });

  give.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!typedOk()) {
      $("give-error").textContent = `Type a whole amount from RM${low} to RM${high}.`;
      $("give-error").hidden = false;
      $("typed").setAttribute("aria-invalid", "true");
      $("typed").focus();
      return;
    }
    showStep(payment);
    payment.focus({ preventScroll: true });
    payment.scrollIntoView({ block: "nearest" });
  });
  payment.addEventListener("input", refresh);
  $("back").addEventListener("click", () => {
    showStep(give);
    drag.focus();
  });

  // Pets get food only after the payment. It is pretend, so it always goes through.
  payment.addEventListener("submit", async (event) => {
    event.preventDefault();
    const { title, text, medal, net, fee, often } = now;
    const money = `No money moved. In a live version, ${sen(net)} of your RM${amount} would buy food, and ${sen(fee)} would pay the payment fee.`;
    $("thanks-title").textContent = title;
    $("thanks-text").textContent = often ? `${text} Your next RM${amount} comes on ${dateText(nextGift(today()))}.` : text;
    $("medal-text").textContent = medal;
    $("money").textContent = money;
    $("status").textContent = "";
    if (often) {
      monthly.start(now.whom, amount);
      give.elements.often.value = "once";
    }
    showStep(thanks);
    paintKeepsake();
    thanks.focus({ preventScroll: true });
    $("gift").scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" });
    save(now).then((kept) => {
      if (!kept) $("money").textContent = `${money} The shared count couldn't be reached, so only you see this gift.`;
    });
    await stage.feast();
    $("medal").hidden = false;
  });

  const paintKeepsake = () => drawKeepsake($("keepsake"), stage, now.photo, $("donor").value.trim());
  $("donor").addEventListener("input", paintKeepsake);
  $("save").textContent = SAVE_WORDS;
  $("save").addEventListener("click", async () => {
    $("status").textContent = await giveAway($("keepsake"));
  });
  $("copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      $("status").textContent = "Link copied.";
    } catch {
      $("status").textContent = "Couldn't copy. Copy the address from your browser's address bar instead.";
    }
  });

  $("more").addEventListener("click", () => {
    $("medal").hidden = true;
    stage.clear();
    stage.show(0);
    restart();
    showStep(give);
    drag.focus({ preventScroll: true });
  });

  restart();
  return { restart };
}
