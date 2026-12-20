// Checks the site's JavaScript against Python. Run after src/export_model.py.
import { readFileSync } from "node:fs";
import { predictRisk, textFeatures } from "../web/model.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const model = read("../web/model.json");
const { rows, expected, names, descriptions } = read("../outputs/parity.json");
const lengthAt = model.features.indexOf("DescriptionLength");
const nameAt = model.features.indexOf("HasName");

let worst = 0;
let textMismatches = 0;
rows.forEach((row, i) => {
  worst = Math.max(worst, Math.abs(predictRisk(model, row) - expected[i]));
  const text = textFeatures(names[i], descriptions[i]);
  if (text.DescriptionLength !== row[lengthAt] || text.HasName !== row[nameAt]) textMismatches += 1;
});

console.log(`rows=${rows.length} largest_difference=${worst.toExponential(2)} text_mismatches=${textMismatches}`);
if (!(worst < 1e-9) || textMismatches) process.exit(1);
