"""Makes web/twins for twin.html: small copies of a few listing photos, and what the page needs to compare a photo.

The photos belong to PetFinder.my. The site may show them with credit but not let visitors download or share them, so
web/twins stays out of Git, and cards and shared links use a drawing. All of these animals come from the half of
rescuers that the matching was not fitted on.

python src/make_twins.py    # about a minute, after validate_twins.py
"""

import argparse
import base64
import json
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image

from export_photo_model import read
from train_baseline import find_train_csv
from validate_abuse import distance, fingerprint
from validate_twins import CLOSE, COPY, LOWEST, ON_PAGE, OUT, breed_averages, fit_matcher, fit_type, load, numbers, unit

SITE = Path("web")
SIDE = 400
TINY, GAP = 96, 10  # one picture shows all the animals at this size

# Chosen by eye among named, healthy animals that weren't adopted in 100 days, so that most pets look like one of them.
# No people and no readable text. After each photo: the square to keep, as left, top and side, and two coat colours for
# the drawing, by their ids in site-data.json. The colours are by eye too, because some listings are wrong: one calls a
# ginger kitten white. Add new animals at the end, or links to the others will show the wrong one.
CATS = {
    "8b86fd668-1": ((0, 10, 360), (6, 5)), "4059df1bf-1": ((0, 95, 360), (3, 7)), "767907867-1": ((95, 0, 300), (1, 0)),
    "6eb6c99b4-1": ((0, 100, 300), (7, 0)), "4b31d7b1e-1": ((0, 40, 360), (1, 7)),
    "0822db812-1": ((75, 0, 480), (3, 5)), "ae7f59170-1": ((80, 0, 300), (7, 6)), "bce639e60-1": ((5, 65, 285), (3, 5)),
    "aa7dc1913-1": ((0, 40, 345), (6, 5)), "08e8e74c3-1": ((0, 140, 290), (4, 5)),
    "d5b9cbf05-1": ((10, 0, 427), (7, 6)), "3e3743dc7-1": ((0, 0, 480), (1, 3)), "62955be50-1": ((0, 75, 290), (6, 0)),
    "d4af42055-1": ((40, 0, 300), (6, 7)), "8364bf2eb-1": ((0, 74, 270), (1, 7)), "a640f7cf6-1": ((0, 50, 359), (6, 5)),
    "9e5011264-1": ((0, 115, 472), (7, 0)), "ec0316213-1": ((0, 0, 267), (1, 7)), "311799b58-1": ((0, 17, 359), (5, 2)),
    "343962804-1": ((0, 99, 314), (2, 3)), "8fcaaf6e0-1": ((0, 0, 300), (7, 0)), "0ced977d7-1": ((159, 0, 480), (1, 0)),
    "e6aceb97f-1": ((101, 0, 299), (2, 5)), "56583003c-1": ((69, 14, 276), (7, 1)),
    "4e6750363-1": ((0, 0, 324), (1, 3)), "4bb09fefb-1": ((0, 0, 270), (3, 7)), "fb30a71b2-1": ((83, 0, 300), (7, 6)),
    "b3fb62c05-1": ((0, 62, 241), (1, 7)), "205dd56e1-1": ((132, 0, 360), (3, 5)),
    "0173c456c-1": ((159, 0, 480), (1, 3)), "e2204552c-1": ((16, 0, 300), (6, 5)), "f861c3c77-1": ((0, 0, 300), (1, 7)),
    "d5262ce2b-1": ((52, 0, 479), (3, 7)), "3779a7d91-1": ((0, 8, 359), (6, 7)), "99aa7a5a6-1": ((55, 0, 481), (4, 5)),
    "eed6f01c9-1": ((0, 0, 299), (7, 5)), "bbd225f09-1": ((0, 24, 225), (7, 1)), "86afe98e6-1": ((121, 0, 480), (2, 5)),
    "898ad5d4c-1": ((0, 132, 331), (1, 3)), "fc037ca46-2": ((0, 0, 299), (7, 5)), "19f4d65b7-1": ((69, 0, 300), (6, 5)),
    "3f108e7bc-1": ((0, 0, 480), (5, 6)), "ec138f2a8-1": ((76, 0, 300), (6, 5)), "2e1e8bbe3-1": ((0, 25, 359), (5, 7)),
    "ee63ca0b4-1": ((0, 13, 273), (7, 1)), "f9159b6df-1": ((34, 0, 300), (2, 5)),
    "c753c9bd8-1": ((245, 0, 360), (6, 7)), "01b26743c-1": ((14, 0, 300), (5, 4)),
    "42e7de7c0-1": ((59, 29, 558), (2, 3)), "7697109cd-1": ((0, 78, 286), (5, 2)),
}
DOGS = {
    "e315452b5-1": ((0, 55, 320), (4, 5)), "8e5356302-1": ((0, 50, 360), (1, 3)), "f83c963d2-1": ((0, 20, 423), (7, 5)),
    "092c46fdd-1": ((20, 50, 320), (1, 0)), "ea4c18b67-1": ((30, 60, 330), (7, 0)),
    "1bc9bf272-1": ((0, 30, 360), (1, 3)), "53fba6573-1": ((35, 90, 240), (1, 7)),
    "6ac7e0c51-1": ((190, 40, 370), (4, 5)), "61dc8345a-1": ((170, 0, 430), (4, 5)),
    "b6492d3b1-1": ((0, 90, 360), (3, 0)), "63e212498-1": ((110, 50, 520), (7, 0)),
    "29aa0b74b-1": ((35, 0, 480), (7, 1)), "ef14861df-1": ((150, 90, 430), (1, 3)),
    "f665c5189-1": ((85, 0, 424), (5, 0)), "d4c3abf4c-1": ((22, 0, 480), (3, 1)), "76a045292-1": ((0, 99, 269), (7, 5)),
    "b32339429-1": ((11, 86, 240), (5, 1)), "9a9f6c753-1": ((0, 28, 299), (3, 0)),
    "3e411bd12-1": ((0, 17, 359), (3, 7)), "453125325-1": ((25, 50, 248), (5, 1)),
    "9725fc542-1": ((33, 0, 567), (7, 3)), "6333963fe-1": ((7, 39, 228), (7, 1)),
    "479500716-1": ((0, 129, 270), (3, 0)), "79d5a2615-1": ((21, 0, 300), (7, 5)),
    "0063bd7e0-1": ((0, 157, 269), (3, 5)), "0a38a1059-1": ((0, 7, 299), (1, 3)), "851302ab1-1": ((0, 58, 359), (3, 5)),
    "2a2b95086-1": ((5, 0, 270), (2, 1)), "0b110b315-3": ((50, 118, 240), (3, 7)),
    "802a18435-1": ((137, 0, 480), (1, 3)), "8685546cb-1": ((210, 0, 360), (7, 1)),
    "257a99aa2-1": ((45, 96, 314), (3, 7)), "f38727a35-1": ((0, 0, 359), (1, 0)),
    "3cdaf32d2-1": ((0, 10, 269), (6, 7)), "dc0ee2c73-1": ((127, 0, 266), (3, 1)),
    "653f94080-1": ((57, 0, 583), (7, 3)), "a854aca45-1": ((41, 0, 300), (5, 7)), "ff498c903-1": ((0, 0, 346), (1, 3)),
    "790a68c0c-1": ((28, 0, 240), (4, 5)), "727a1c793-1": ((0, 83, 270), (3, 1)), "8b17616d3-3": ((75, 0, 300), (1, 0)),
    "54ab4b5d2-1": ((0, 0, 299), (3, 1)), "d476272d7-1": ((0, 0, 269), (2, 7)), "c82705cf4-1": ((0, 16, 331), (6, 5)),
    "acc76c678-1": ((0, 66, 359), (4, 7)), "1ba69dec6-1": ((243, 0, 360), (2, 1)), "fc710f1e8-1": ((0, 8, 300), (5, 7)),
    "e99eda1f6-1": ((0, 49, 315), (7, 3)), "0058586f1-3": ((90, 0, 480), (2, 0)), "c37bb10fd-1": ((65, 0, 300), (2, 3)),
}
SAMPLES = {"cat": ("cfe66604e-1", (30, 0, 300)), "dog": ("290c3cd9e-1", (0, 10, 360))}  # for visitors without a photo


def pet_of(photo):
    return photo.split("-")[0]


def small_copy(source, square, target):
    left, top, side = square
    with Image.open(source) as image:
        kept = image.convert("RGB").crop((left, top, left + side, top + side))
    clean = Image.new("RGB", kept.size)  # a new picture, so no hidden data comes along
    clean.paste(kept)
    clean.thumbnail((SIDE, SIDE), Image.LANCZOS)
    clean.save(target, quality=82, optimize=True)
    return read(target)


def group_photo(files, target, columns=10):
    """All the animals in one small picture, because 100 separate photos would be slow to load."""
    step = TINY + GAP
    sheet = Image.new("RGB", (columns * step - GAP, -(-len(files) // columns) * step - GAP), "white")
    for i, file in enumerate(files):
        with Image.open(file) as image:
            sheet.paste(image.resize((TINY, TINY), Image.LANCZOS), (i % columns * step, i // columns * step))
    sheet.save(target, quality=80, optimize=True)


def describe(name, photos):
    """The 384 numbers for each photo, from the browser's own engine."""
    np.stack(list(photos.values())).tofile(OUT / f"{name}s.bin")
    (OUT / f"{name}_ids.json").write_text(json.dumps(list(photos)))
    subprocess.run(["node", "src/score_photos.mjs", "4", name], check=True)
    ids, values = numbers(name)
    return dict(zip(ids, values))


def whole(values):
    return np.round(values).astype(int).tolist()


def pack(row):
    """One byte for each number, as text, and what to multiply the bytes by."""
    scale = np.abs(row).max() / 127
    return base64.b64encode(np.round(row / scale).astype(np.int8).tobytes()).decode(), float(f"{scale:.4g}")


def unpack(texts):
    return np.stack([np.frombuffer(base64.b64decode(text), np.int8) for text in texts]) * 1.0


def likeness(photos, match):
    """How alike twin.html finds each photo and each of its animals, worked out from the finished file."""
    step = unpack(match["step"]) * np.array(match["scales"])[:, None]
    return unit(photos @ step.T + match["bases"]) @ unit(unpack(match["points"].values())).T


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
    shown = [pet_of(photo) for photo in (*CATS, *DOGS)]
    used = [*shown, *(pet_of(photo) for photo, _ in SAMPLES.values())]
    assert listing.loc[used, "unseen"].all() and listing.loc[used, "RescuerID"].is_unique
    assert (listing.loc[shown, "AdoptionSpeed"] == 4).all()  # as twin.html and sponsor.html say
    assert (listing.loc[used, "Quantity"] == 1).all()

    folder = SITE / "twins"
    folder.mkdir(exist_ok=True)
    groups = {"cat": (2, CATS), "dog": (1, DOGS)}
    pictures, checks, animals = {}, {}, []
    for species, (type_, chosen) in groups.items():
        assert len(chosen) == ON_PAGE
        for i, (photo, (square, coat)) in enumerate(chosen.items(), 1):
            id_, details = f"{species}-{i:02}", listing.loc[pet_of(photo)]
            pictures[id_] = small_copy(photos / f"{photo}.jpg", square, folder / f"{id_}.jpg")
            original = fingerprint(Image.open(photos / f"{photo}.jpg"))
            for file in sorted(photos.glob(f"{pet_of(photo)}-*.jpg")):
                with Image.open(file) as image:
                    if distance(fingerprint(image), original) > COPY:
                        checks[f"{id_}/{file.stem}"] = read(file)
            name = details["Name"].strip()
            animals.append({
                "id": id_, "name": name.capitalize() if name.isupper() else name, "Type": type_, "Age": int(details["Age"]),
                "coat": coat, "breed": breed[details["Breed1"]], "state": state[details["State"]]})
        photo, square = SAMPLES[species]
        pictures[f"sample-{species}"] = small_copy(photos / f"{photo}.jpg", square, folder / f"sample-{species}.jpg")
    animals = [animal for pair in zip(animals[:ON_PAGE], animals[ON_PAGE:]) for animal in pair]  # cat, dog, cat, dog
    faces = [animals[i ^ (i // 10 % 2)]["id"] for i in range(len(animals))]  # every other row starts with a dog
    group_photo([folder / f"{id_}.jpg" for id_ in faces], folder / "all.jpg")
    seen = describe("twin_example", pictures | checks)

    match, samples = {}, []
    for species, (type_, _) in groups.items():
        # Likeness is the cosine between two photos after the fitted step.
        mean, step = fit_matcher(type_, df, first, own, other, copy)
        ids = [animal["id"] for animal in animals if animal["Type"] == type_]
        rows, scales = zip(*(pack(column) for column in step.T))
        points = unit((np.stack([seen[id_] for id_ in ids]) - mean) @ step)
        match[type_] = {"bases": np.round(-mean @ step, 5).tolist(), "scales": scales, "step": rows,
                        "points": {id_: pack(point)[0] for id_, point in zip(ids, points)}}
        x = np.round(seen[f"sample-{species}"], 2)
        found = unit((x - mean) @ step) @ points.T
        samples.append({"id": f"sample-{species}", "Type": type_, "numbers": x.tolist(),
                        "twin": ids[found.argmax()], "likeness": round(found.max(), 3)})  # for tests/twin.test.mjs

    base, weights = fit_type(df, first)
    data = {
        "close": CLOSE,
        "match": match,
        "samples": samples,
        "type": {"base": round(base, 4), "weights": np.round(weights, 6).tolist()},
        "kinds": [whole(kind * 1000) for kind in breed_averages(df, first)],
        "lowest": LOWEST,
    }
    note = "Past PetFinder.my listings, shown as examples. They are not up for adoption now. Photos: PetFinder.my"
    for name, content in (("animals", {"note": note, "animals": animals}), ("matching", data)):
        (folder / f"{name}.json").write_text(json.dumps(content, separators=(",", ":")), encoding="utf-8")

    # Does the finished file work? The other photos of these animals should find them.
    rows = []
    for name, (type_, _) in groups.items():
        asked = [key for key in checks if key.startswith(name)]
        x = np.stack([seen[key] for key in asked])
        found, ids = likeness(x, match[type_]), list(match[type_]["points"])
        rows.append(pd.DataFrame({
            "species": name, "animal": [key.split("/")[0] for key in asked], "answer": np.array(ids)[found.argmax(1)],
            "wrong species": (data["type"]["base"] + x @ data["type"]["weights"] > 0.5) != (type_ == 2),
            "told no pet": (unit(x) @ unit(np.array(data["kinds"]) * 1.0).T).max(1) < LOWEST,
            "told no close twin": found.max(1) < CLOSE}))
    rows = pd.concat(rows)
    rows["first"] = rows["answer"] == rows["animal"]
    results = ["first", "wrong species", "told no pet", "told no close twin"]
    print(rows.groupby("species")[results].agg(["sum", "count"]).to_string())
    print("first, averaged by animal:", round(rows.groupby("animal")["first"].mean().mean(), 3))

    # What do other pets get? These come from unseen rescuers and aren't on the page.
    for name, (type_, chosen) in groups.items():
        pets = np.flatnonzero((df["Type"] == type_) & (df["Quantity"] == 1) & df["unseen"] & ~df["PetID"].isin(used))
        on_page = listing.loc[[pet_of(photo) for photo in chosen]]
        found = likeness(first[pets], match[type_])
        found[df["RescuerID"].to_numpy()[pets][:, None] == on_page["RescuerID"].to_numpy()] = -1
        for n in (14, ON_PAGE):  # the page began with 14
            same = on_page["Color1"].to_numpy()[found[:, :n].argmax(1)] == df["Color1"].to_numpy()[pets]
            none = found[:, :n].max(1) < CLOSE
            print(f"{len(pets)} other {name}s, {n} on the page: {none.mean():.1%} have no close twin. "
                  f"Same listed main colour: {same[~none].mean():.0%} of close twins, {same[none].mean():.0%} of the rest")
    sizes = {file.name: file.stat().st_size / 1e3 for file in folder.iterdir()}
    print(f"{len(pictures)} photos, {sum(sizes[f'{id_}.jpg'] for id_ in pictures) / 1e3:.2f} MB;",
          ", ".join(f"{name} {sizes[name]:.0f} KB" for name in ("all.jpg", "animals.json", "matching.json")))


if __name__ == "__main__":
    main()
