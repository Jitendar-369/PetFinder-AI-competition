// Listing checklist. Quotes a past rate only where the data shows a clear gap.
// Health details are never scored: sterilised animals waited longer in the old listings,
// so a score there would reward wrong or missing information.

const CLEAR_GAP = 0.03;
const percent = (rate) => `${Math.round(rate * 100)}%`;

export const ageGroup = (months) => (months <= 3 ? "0-3" : months <= 12 ? "4-12" : "13+");
const AGE_TEXT = { "0-3": "up to 3 months old", "4-12": "4 to 12 months old", "13+": "over a year old" };

const photoGroup = (n) => (n === 0 ? "0" : n === 1 ? "1" : n === 2 ? "2" : n <= 4 ? "3-4" : "5+");
const textGroup = (n) => (n <= 50 ? "0-50" : n <= 150 ? "51-150" : n <= 400 ? "151-400" : "401+");

function compare(rates, age, now, best, nowText, bestText) {
  const a = rates[age][now];
  const b = rates[age][best];
  if (a - b < CLEAR_GAP) return null;
  return `Among past animals ${AGE_TEXT[age]}, ${percent(a)} of listings with ${nowText} waited over 100 days, against ${percent(b)} with ${bestText}.`;
}

export function buildChecklist(animal, rates) {
  const age = ageGroup(animal.Age);
  const items = [];

  const photos = animal.PhotoAmt;
  const photoText = { 0: "no photos", 1: "one photo", 2: "two photos", "3-4": "3 or 4 photos" };
  const photoEvidence = photos < 5 &&
    compare(rates.photos, age, photoGroup(photos), "5+", photoText[photoGroup(photos)], "5 or more");
  items.push(photos === 0 || photoEvidence
    ? { done: false, title: photos === 0 ? "Add photos" : "Add more photos, up to 5 or so", detail: photoEvidence || "" }
    : { done: true, title: photos === 1 ? "Has a photo" : `Has ${photos} photos` });

  const length = animal.DescriptionLength;
  const textEvidence = length <= 400 &&
    compare(rates.description, age, textGroup(length), "401+", "a description about this short", "more than 400 characters");
  items.push(length <= 50 || textEvidence
    ? {
        done: false,
        title: length === 0 ? "Write a description" : "Say more in the description",
        detail: `Cover temperament, routine, and how the animal gets on with children and other pets. ${textEvidence || ""}`.trim(),
      }
    : { done: true, title: "Description has useful length" });

  items.push(animal.HasName
    ? { done: true, title: "Has a name" }
    : {
        done: false,
        title: "Give a name",
        detail: compare(rates.name, age, "no", "yes", "no name", "a name") || "",
      });

  const unsure = [["Vaccinated", "vaccination"], ["Dewormed", "deworming"], ["Sterilized", "sterilisation"]]
    .filter(([key]) => animal[key] === 3)
    .map(([, label]) => label);
  items.push(unsure.length
    ? {
        done: false,
        title: `Confirm ${new Intl.ListFormat("en-GB").format(unsure)}`,
        detail: "Ask the vet or the previous carer, and record only what you know is true.",
      }
    : { done: true, title: "Health details are filled in" });

  return items.sort((a, b) => a.done - b.done);
}
