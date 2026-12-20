// Long-wait risk from the exported LightGBM trees. Works in the browser and in Node.
// Every feature in model.features is required.

const NO_NAME = new Set(["", "no name", "no name yet"]);

// Must match make_features in src/train_baseline.py (tests/parity.mjs checks this).
export function textFeatures(name, description) {
  return {
    DescriptionLength: [...description].length,
    HasName: NO_NAME.has(name.trim().toLowerCase()) ? 0 : 1,
  };
}

export function predictRisk(model, values) {
  let score = 0;
  for (let node of model.trees) {
    while (typeof node !== "number") {
      const value = values[node.f];
      const goLeft = node.in ? node.in.includes(value) : value <= node.le;
      node = goLeft ? node.l : node.r;
    }
    score += node;
  }
  return 1 / (1 + Math.exp(-score));
}

export function toValues(model, animal) {
  return model.features.map((name) => {
    const value = Number(animal[name]);
    if (animal[name] === "" || animal[name] == null || !Number.isFinite(value)) {
      throw new Error(`Missing or invalid value for ${name}`);
    }
    return value;
  });
}
