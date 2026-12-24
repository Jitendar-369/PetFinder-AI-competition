"""Makes web/twins for twin.html: small copies of a few listing photos, and what the page needs to compare a photo.

The photos belong to PetFinder.my. The site may show them with credit but not let visitors download or share them, so
web/twins stays out of Git, and cards and shared links use a drawing. All of these animals come from the half of
rescuers that the matching was not fitted on.

python src/make_twins.py    # about a minute, after validate_twins.py
"""

import argparse
import json
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image

from export_photo_model import read
from train_baseline import find_train_csv
from validate_abuse import distance, fingerprint
from validate_twins import COPY, LOWEST, ON_PAGE, OUT, breed_averages, fit_matcher, fit_type, load, numbers, unit

SITE = Path("web")
SIDE = 400

# Chosen by eye among named, healthy animals that weren't adopted in 100 days. No people and no readable text.
# After each listing: the square to keep, as left, top and side, and two coat colours for the drawing, by their ids in
# site-data.json. The colours are by eye too, because some listings are wrong: one calls a ginger kitten white.
CATS = {
    "8b86fd668": ((0, 10, 360), (6, 5)), "4059df1bf": ((0, 95, 360), (3, 7)), "767907867": ((95, 0, 300), (1, 0)),
    "6eb6c99b4": ((0, 100, 300), (7, 0)), "4b31d7b1e": ((0, 40, 360), (1, 7)), "0822db812": ((75, 0, 480), (3, 5)),
    "ae7f59170": ((80, 0, 300), (7, 6)), "bce639e60": ((5, 65, 285), (3, 5)), "aa7dc1913": ((0, 40, 345), (6, 5)),
    "08e8e74c3": ((0, 140, 290), (4, 5)), "d5b9cbf05": ((10, 0, 427), (7, 6)), "3e3743dc7": ((0, 0, 480), (1, 3)),
    "62955be50": ((0, 75, 290), (6, 0)), "d4af42055": ((40, 0, 300), (6, 7)),
}
DOGS = {
    "e315452b5": ((0, 55, 320), (4, 5)), "8e5356302": ((0, 50, 360), (1, 3)), "f83c963d2": ((0, 20, 423), (7, 5)),
    "092c46fdd": ((20, 50, 320), (1, 0)), "ea4c18b67": ((30, 60, 330), (7, 0)), "1bc9bf272": ((0, 30, 360), (1, 3)),
    "53fba6573": ((35, 90, 240), (1, 7)), "6ac7e0c51": ((190, 40, 370), (4, 5)), "61dc8345a": ((170, 0, 430), (4, 5)),
    "b6492d3b1": ((0, 90, 360), (3, 0)), "63e212498": ((110, 50, 520), (7, 0)), "29aa0b74b": ((35, 0, 480), (7, 1)),
    "ef14861df": ((150, 90, 430), (1, 3)), "f665c5189": ((85, 0, 424), (5, 0)),
}
SAMPLES = {"cat": ("cfe66604e", (30, 0, 300)), "dog": ("290c3cd9e", (0, 10, 360))}  # for visitors without a photo


def small_copy(source, square, target):
    left, top, side = square
    with Image.open(source) as image:
        kept = image.convert("RGB").crop((left, top, left + side, top + side))
    clean = Image.new("RGB", kept.size)  # a new picture, so no hidden data comes along
    clean.paste(kept)
    clean.thumbnail((SIDE, SIDE), Image.LANCZOS)
    clean.save(target, quality=82, optimize=True)
    return read(target)


def describe(name, photos):
    """The 384 numbers for each photo, from the browser's own engine."""
    np.stack(list(photos.values())).tofile(OUT / f"{name}s.bin")
    (OUT / f"{name}_ids.json").write_text(json.dumps(list(photos)))
    subprocess.run(["node", "src/score_photos.mjs", "4", name], check=True)
    ids, values = numbers(name)
    return dict(zip(ids, values))


def whole(values):
    return np.round(values).astype(int).tolist()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", default="data")
    csv = find_train_csv(parser.parse_args().data)
    photos = csv.parent.parent / "train_images"
    df, first, other, own = load(csv)
    copy = np.load(OUT / "twin_copies.npy")
    listing = df.set_index("PetID")
    site = json.loads((SITE / "site-data.json").read_text(encoding="utf-8"))
    breed, state = ({item["id"]: item["name"] for item in site[key]} for key in ("breeds", "states"))
    used = [*CATS, *DOGS, *(pet for pet, _ in SAMPLES.values())]
    assert listing.loc[used, "unseen"].all() and listing.loc[used, "RescuerID"].is_unique
    assert (listing.loc[[*CATS, *DOGS], "AdoptionSpeed"] == 4).all()  # as twin.html and sponsor.html say
    assert (listing.loc[used, "Quantity"] == 1).all()

    folder = SITE / "twins"
    folder.mkdir(exist_ok=True)
    groups = {"cat": (2, CATS), "dog": (1, DOGS)}
    pictures, checks = {}, {}
    for species, (_, chosen) in groups.items():
        assert len(chosen) == ON_PAGE
        for i, (pet, (square, _)) in enumerate(chosen.items(), 1):
            pictures[f"{species}-{i:02}"] = small_copy(photos / f"{pet}-1.jpg", square, folder / f"{species}-{i:02}.jpg")
            original = fingerprint(Image.open(photos / f"{pet}-1.jpg"))
            for file in sorted(photos.glob(f"{pet}-*.jpg")):
                with Image.open(file) as image:
                    if distance(fingerprint(image), original) > COPY:
                        checks[f"{species}-{i:02}/{file.stem}"] = read(file)
        pet, square = SAMPLES[species]
        pictures[f"sample-{species}"] = small_copy(photos / f"{pet}-1.jpg", square, folder / f"sample-{species}.jpg")
    seen = describe("twin_example", pictures | checks)

    ranked = {}
    for species, (type_, chosen) in groups.items():
        # Likeness is the cosine between two photos after the fitted step. For one photo, its length is the same
        # against every animal, so each animal needs only 384 weights and a base to rank them.
        mean, step = fit_matcher(type_, df, first, own, other, copy)
        points = unit((np.stack([seen[f"{species}-{i:02}"] for i in range(1, ON_PAGE + 1)]) - mean) @ step)
        weights = points @ step.T
        weights = np.round(weights * 999 / np.abs(weights).max())
        ranked[species] = [{
            "id": f"{species}-{i:02}", "name": listing["Name"][pet].strip(), "Type": type_, "Age": int(listing["Age"][pet]),
            "coat": coat, "breed": breed[listing["Breed1"][pet]], "state": state[listing["State"][pet]],
            "base": round(float(-mean @ w)), "weights": whole(w),
        } for i, ((pet, (_, coat)), w) in enumerate(zip(chosen.items(), weights), 1)]

    base, weights = fit_type(df, first)
    kinds = breed_averages(df, first)
    data = {
        "note": "Past PetFinder.my listings, shown as examples. They are not up for adoption now. Photos: PetFinder.my",
        "animals": [animal for pair in zip(*ranked.values()) for animal in pair],
        "samples": [{"id": f"sample-{s}", "Type": t, "numbers": np.round(seen[f"sample-{s}"], 2).tolist()} for s, (t, _) in groups.items()],
        "type": {"base": round(base, 4), "weights": np.round(weights, 6).tolist()},
        "kinds": [whole(kind * 1000) for kind in kinds],
        "lowest": LOWEST,
    }
    (folder / "animals.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")

    # Does the finished file work? The other photos of these animals should find them.
    rows = []
    for name in checks:
        x, (answer, _) = seen[name], name.split("/")
        species = answer.split("-")[0]
        scores = {a["id"]: a["base"] + np.dot(a["weights"], x) for a in ranked[species]}
        rows.append({"species": species, "animal": answer, "first": max(scores, key=scores.get) == answer,
                     "wrong species": (data["type"]["base"] + np.dot(data["type"]["weights"], x) > 0.5) != (species == "cat"),
                     "told no pet": (unit(np.array(data["kinds"]) * 1.0) @ unit(x)).max() < LOWEST})
    rows = pd.DataFrame(rows)
    print(rows.groupby("species")[["first", "wrong species", "told no pet"]].agg(["sum", "count"]).to_string())
    print("first, averaged by animal:", round(rows.groupby("animal")["first"].mean().mean(), 3))
    size = sum(file.stat().st_size for file in folder.glob("*.jpg"))
    print(f"{len(pictures)} photos, {size / 1e6:.2f} MB; animals.json {(folder / 'animals.json').stat().st_size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
