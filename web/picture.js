// The picture of a pet on a card. A photo loads only when its card comes near the screen. Until then, and if it can't
// load, a drawing stands in for it. The photo of a made-up pet shows another animal, so it says "Example".
import { make } from "./dom.js";
import { drawing } from "./drawing.js";
import { readPhoto } from "./store.js";

const NEAR = "500px";
const jobs = new WeakMap();
const observer = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    observer.unobserve(target);
    jobs.get(target)();
  }
}, { rootMargin: NEAR });

export function whenNear(element, job) {
  jobs.set(element, job);
  observer.observe(element);
}

// scene picks the background of the drawing.
export function pictureOf({ id, animal, photo, madeUp }, name, scene) {
  const box = make("div", { className: "picture" });
  const show = async (src) => {
    const image = make("img", { alt: `Photo of ${name}`, src });
    await image.decode();
    box.replaceChildren(image, ...(madeUp ? [make("span", { className: "example", textContent: "Example" })] : []));
  };
  whenNear(box, async () => {
    const sketch = drawing(animal, scene);
    sketch.setAttribute("role", "img");
    sketch.setAttribute("aria-label", `Drawing of ${name}`);
    box.append(sketch);
    try {
      const src = photo ?? (madeUp ? null : await readPhoto(id));
      if (src) await show(src);
    } catch (error) {
      console.warn("The drawing stays, because the photo couldn't load.", error);
    }
  });
  return box;
}
