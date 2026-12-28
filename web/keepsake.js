// The family photo that a donor can keep: the pets, the medal, and the donor's name.
import { make } from "./dom.js";

const [SIZE, EDGE, PICTURE] = [1080, 40, 740];
const NAME = "tails-win.png";

const medal = make("img", { src: "medal.svg" });
const medalReady = new Promise((resolve) => { medal.onload = medal.onerror = resolve; });

// On a phone the photo can go straight into a chat. A computer saves it as a file.
const phone = matchMedia("(pointer: coarse)").matches
  && navigator.canShare?.({ files: [new File([], NAME, { type: "image/png" })] });
export const SAVE_WORDS = phone ? "Share the photo" : "Save the photo";

function write(ctx, text, y, size, weight, color) {
  ctx.fillStyle = color;
  do ctx.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;
  while (ctx.measureText(text).width > SIZE - EDGE * 2 && --size > 20);
  ctx.fillText(text, EDGE, y);
}

// photo is { title, text }, where title turns the donor's name into a line, also without a name.
export async function drawKeepsake(canvas, stage, { title, text }, name) {
  await medalReady;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.save();
  ctx.translate(EDGE, EDGE);
  stage.picture(ctx, SIZE - EDGE * 2, PICTURE);
  ctx.restore();
  ctx.drawImage(medal, SIZE - EDGE - 230, EDGE, 200, 280);
  write(ctx, title(name), 880, 76, 700, "#14263a");
  write(ctx, text, 944, 46, 600, "#0b6262");
  const address = `${location.host}${location.pathname}`.replace(/\/[^/]*$/, "");
  write(ctx, `${address}  (demo, no real payment)`, 1030, 30, 400, "#4b5d70");
  canvas.setAttribute("aria-label", `Family photo: ${title(name)} ${text}`);
}

// Returns what to tell the donor.
export async function giveAway(canvas) {
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (phone) {
      await navigator.share({ files: [new File([blob], NAME, { type: "image/png" })], title: "Tails Win", text: location.href });
      return "";
    }
    const href = URL.createObjectURL(blob);
    make("a", { href, download: NAME }).click();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
    return "Photo saved.";
  } catch (error) {
    if (error.name === "AbortError") return ""; // the donor closed the share window
    console.error(error);
    return "Couldn't make the photo. Reload the page and try again.";
  }
}
