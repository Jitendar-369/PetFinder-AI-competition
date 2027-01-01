// What this device remembers. There are no accounts, so a rescuer's pets and a donor's monthly gifts are kept here.

function recall(name) {
  try {
    return JSON.parse(localStorage.getItem(name)) ?? [];
  } catch {
    return [];
  }
}

function keep(name, list) {
  try {
    localStorage.setItem(name, JSON.stringify(list));
  } catch (error) {
    console.warn("This device can't remember anything.", error);
  }
}

// The pets this device sent to the list: [{ id, key, name, gifts }]. gifts is how many the rescuer has heard about.
export const myPets = () => recall("tails-win-pets");
export const myPet = (id) => myPets().find((pet) => pet.id === id);
export const forget = (id) => keep("tails-win-pets", myPets().filter((pet) => pet.id !== id));
export const remember = (pet) =>
  keep("tails-win-pets", [...myPets().filter(({ id }) => id !== pet.id), { ...myPet(pet.id), ...pet }]);

// The monthly gifts: [{ who, feeds, rm, start, from }], as web/monthly.js makes them.
export const myGifts = () => recall("tails-win-monthly");
export const keepGifts = (gifts) => keep("tails-win-monthly", gifts);

// The names this donor has left after gifts, as web/names-core.js describes them.
export const myNames = () => recall("tails-win-names");
export const keepNames = (names) => keep("tails-win-names", names);
