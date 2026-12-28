"""How well do photo fingerprints and text overlap find reused listings?

Catch rate: edited copies we make ourselves. False alarms: matches between listings from different
rescuers, which is an upper bound because some of those really are reposts.
Limits are chosen on one half of the rescuers and reported on the other half.
"""

import argparse
import base64
import io
import json
import re
import unicodedata
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image, ImageEnhance, ImageOps
from scipy.sparse import csr_matrix

from train_baseline import find_train_csv

GRID_W, GRID_H = 17, 16  # 16 x 16 left/right comparisons = 256 bits
GRAM = 5
MIN_TEXT = 60
STORY_LIMIT = 400


def fingerprint(image):
    """Must match photoBits in web/abuse.js."""
    # Whole numbers keep the sums exact, so JavaScript gets identical bits.
    gray = np.asarray(image.convert("RGB"), dtype=np.int64) @ np.array([299, 587, 114])
    h, w = gray.shape
    ys = np.arange(GRID_H + 1) * h // GRID_H
    xs = np.arange(GRID_W + 1) * w // GRID_W
    total = np.zeros((h + 1, w + 1), np.int64)
    total[1:, 1:] = gray.cumsum(0).cumsum(1)
    blocks = total[np.ix_(ys[1:], xs[1:])] - total[np.ix_(ys[:-1], xs[1:])] \
        - total[np.ix_(ys[1:], xs[:-1])] + total[np.ix_(ys[:-1], xs[:-1])]
    blocks = blocks / np.outer(np.diff(ys), np.diff(xs))
    return np.packbits(blocks[:, :-1] > blocks[:, 1:]).view(np.uint64)


def distance(a, b):
    different = a ^ b
    if hasattr(np, "bitwise_count"):
        return np.bitwise_count(different).sum(-1).astype(np.int64)
    return np.unpackbits(different.view(np.uint8), axis=-1).sum(-1).astype(np.int64)  # NumPy 1


def jpeg(image, quality):
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=quality)
    return Image.open(buffer)


def crop(image, share):
    w, h = image.size
    return image.crop((int(w * share), int(h * share), w - int(w * share), h - int(h * share)))


EDITS = {
    "half size": lambda im: im.resize((max(34, im.width // 2), max(32, im.height // 2))),
    "heavy compression": lambda im: jpeg(im, 25),
    "brighter": lambda im: ImageEnhance.Brightness(im).enhance(1.3),
    "crop 3% each side": lambda im: crop(im, 0.03),
    "crop 10% each side": lambda im: crop(im, 0.10),
    "mirrored": ImageOps.mirror,
}


def normal_text(text):
    kept = "".join(c for c in unicodedata.normalize("NFKC", text).lower() if unicodedata.category(c)[0] in "LN")
    return kept


# Must match hasContact in web/abuse.js.
CONTACT = re.compile(r"(?:[0-9][\s.()-]{0,2}){9}|@|https?:|www\.|\bwa\.me", re.IGNORECASE)


def has_contact(text):
    return bool(CONTACT.search(unicodedata.normalize("NFKC", text)))


def grams(text):
    """Must match textGrams in web/abuse.js."""
    clean = normal_text(text[:STORY_LIMIT])
    return {clean[i:i + GRAM] for i in range(len(clean) - GRAM + 1)} if len(clean) >= MIN_TEXT else set()


def jaccard(a, b):
    return len(a & b) / len(a | b) if a and b else 0.0


def change_words(text, share, rng, vocabulary):
    words = text.split()
    for i in np.flatnonzero(rng.random(len(words)) < share):
        words[i] = rng.choice(vocabulary)
    return " ".join(words)


def photo_study(df, folder):
    listings = df[[(folder / f"{p}-1.jpg").exists() for p in df["PetID"]]].reset_index(drop=True)

    def one(pet):
        with Image.open(folder / f"{pet}-1.jpg") as image:
            return fingerprint(image)

    with ThreadPoolExecutor(8) as pool:
        prints = np.stack(list(pool.map(one, listings["PetID"])))

    rescuer = listings["RescuerID"].astype("category").cat.codes.to_numpy()
    half = listings["half"].to_numpy()
    histogram = {0: np.zeros(257, int), 1: np.zeros(257, int)}
    nearest = {0: [], 1: []}
    close = []
    for h in (0, 1):
        index = np.flatnonzero(half == h)
        for position, i in enumerate(index):
            d = distance(prints[index], prints[i])
            other = rescuer[index] != rescuer[i]
            nearest[h].append(d[other].min())
            later = other.copy()
            later[: position + 1] = False
            histogram[h] += np.bincount(d[later], minlength=257)
            close += [(int(d[j]), listings["PetID"][i], listings["PetID"][index[j]])
                      for j in np.flatnonzero(later & (d <= 80))]

    rng = np.random.default_rng(0)
    edited = {0: {name: [] for name in EDITS}, 1: {name: [] for name in EDITS}}
    for h in (0, 1):
        for i in rng.choice(np.flatnonzero(half == h), 750, replace=False):
            with Image.open(folder / f"{listings['PetID'][i]}-1.jpg") as image:
                image = image.convert("RGB")
                for name, edit in EDITS.items():
                    edited[h][name].append(int(distance(prints[i], fingerprint(edit(image)))))
    return histogram, nearest, edited, sorted(close)


def text_study(df):
    rng = np.random.default_rng(0)
    out = {}
    for h in (0, 1):
        part = df[df["half"] == h]
        part = part.sample(min(5000, len(part)), random_state=0).reset_index(drop=True)
        sets = [grams(t) for t in part["Description"].fillna("")]
        keep = [i for i, s in enumerate(sets) if s]
        part, sets = part.iloc[keep].reset_index(drop=True), [sets[i] for i in keep]
        columns = np.concatenate([[zlib.crc32(g.encode()) % (1 << 22) for g in s] for s in sets])
        rows = np.repeat(np.arange(len(sets)), [len(s) for s in sets])
        m = csr_matrix((np.ones(len(rows), np.float32), (rows, columns)), shape=(len(sets), 1 << 22))
        m.data[:] = 1
        size = np.asarray(m.sum(1)).ravel()
        rescuer = part["RescuerID"].astype("category").cat.codes.to_numpy()
        best = np.zeros(len(sets))
        for start in range(0, len(sets), 500):
            shared = (m[start:start + 500] @ m.T).toarray()
            score = shared / (size[start:start + 500, None] + size[None] - shared)
            score[rescuer[start:start + 500, None] == rescuer[None]] = 0
            best[start:start + 500] = score.max(1)
        vocabulary = sorted({w for t in part["Description"].head(500) for w in t.split()})
        sample = rng.choice(len(sets), 1000, replace=False)
        edits = {f"{int(s * 100)}% of words changed":
                 [jaccard(sets[i], grams(change_words(part["Description"][i], s, rng, vocabulary))) for i in sample]
                 for s in (0.05, 0.1, 0.2, 0.3)}
        out[h] = {"best": best, "edits": edits, "n": len(sets)}
    return out


def write_parity(df, folder, path):
    """Reference values for tests/abuse.test.mjs. Holds competition data: keep out of Git."""
    photos = []
    for pet in df["PetID"]:
        file = folder / f"{pet}-1.jpg"
        if len(photos) == 25:
            break
        if file.exists():
            with Image.open(file) as image:
                image = image.convert("RGB")
                image.thumbnail((150, 150))
                photos.append({"width": image.width, "height": image.height,
                               "rgba": base64.b64encode(image.convert("RGBA").tobytes()).decode(),
                               "bits": np.unpackbits(fingerprint(image).view(np.uint8)).tolist()})
    stories = df["Description"].fillna("").head(500).tolist()
    texts = [{"a": a, "b": b, "overlap": jaccard(grams(a), grams(b))}
             for a, b in [*zip(stories, stories[1:]), *((s, s[10:]) for s in stories)]]
    path.write_text(json.dumps({"photos": photos, "texts": texts}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--photo-limit", type=int, nargs="+", default=[20, 30, 40, 50, 60, 70])
    parser.add_argument("--text-limit", type=float, nargs="+", default=[0.2, 0.3, 0.4, 0.5, 0.6])
    args = parser.parse_args()

    csv = find_train_csv("data")
    df = pd.read_csv(csv)
    rescuers = np.sort(df["RescuerID"].unique())
    chosen = set(np.random.default_rng(7).permutation(rescuers)[: len(rescuers) // 2])
    df["half"] = (~df["RescuerID"].isin(chosen)).astype(int)

    folder = csv.parent.parent / "train_images"
    Path("outputs").mkdir(exist_ok=True)
    write_parity(df, folder, Path("outputs") / "abuse_parity.json")
    histogram, nearest, edited, close = photo_study(df, folder)
    text = text_study(df)
    report = {"photo": {}, "text": {}}
    for h, label in ((0, "choose"), (1, "report")):
        photo_rows = pd.DataFrame([{
            "limit": t,
            "pairs_matched": int(histogram[h][: t + 1].sum()),
            "listings_matched": np.mean(np.array(nearest[h]) <= t),
            **{name: np.mean(np.array(d) <= t) for name, d in edited[h].items()},
        } for t in args.photo_limit])
        text_rows = pd.DataFrame([{
            "limit": t,
            "listings_matched": np.mean(text[h]["best"] >= t),
            **{name: np.mean(np.array(s) >= t) for name, s in text[h]["edits"].items()},
        } for t in args.text_limit])
        print(f"\nPHOTO, half to {label}: {len(nearest[h])} listings, {histogram[h].sum():,} pairs")
        print(photo_rows.round(4).to_string(index=False))
        print(f"\nTEXT, half to {label}: {text[h]['n']} listings")
        print(text_rows.round(4).to_string(index=False))
        report["photo"][label] = photo_rows.to_dict("records")
        report["text"][label] = text_rows.to_dict("records")

    out = Path("outputs")
    (out / "abuse_validation.json").write_text(json.dumps(report, indent=2))
    pd.DataFrame(close, columns=["distance", "a", "b"]).to_csv(out / "photo_matches.csv", index=False)


if __name__ == "__main__":
    main()
