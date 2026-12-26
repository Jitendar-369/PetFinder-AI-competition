"""Can twin.html find a look-alike? Tests its matching on past listings.

Same animal: another photo of an animal is the question, and it should find that animal's first photo among others.
Look-alikes: does the closest animal from another rescuer have the same colour, fur length and age group?
The matching is fitted on one half of the rescuers. Every result comes from the other half.

Once, about 25 minutes:  python src/validate_twins.py --prepare && node src/score_photos.mjs 5 twin_photo
Then, about a minute:    python src/validate_twins.py
"""

import argparse
import json
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image
from scipy.special import gammaln
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler

from export_photo_model import read
from train_baseline import find_train_csv
from validate_abuse import distance, fingerprint

OUT = Path("outputs")
SPECIES = {"dogs": 1, "cats": 2}
ON_PAGE = 50  # example animals of each species on twin.html
COPY = 40  # review.html calls photos this close the same picture
LOWEST = 0.2  # twin.html finds no cat or dog in a photo less like every breed average than this
# Below this likeness, twin.html says there's no close twin. Claude compared the photos of 197 pairs of pets with the
# scores hidden. Below 0.3, 1 of 39 pairs looked alike and 10 not at all. From 0.3 to 0.4, 16 of 53 looked alike and
# 10 not at all. Above 0.6, 13 of 14 looked alike.
CLOSE = 0.3


def pick_photos(df, folder):
    """One random other photo of each single animal that has more than one."""
    rng = np.random.default_rng(7)
    picks = []
    for pet, photos, animals in df[["PetID", "PhotoAmt", "Quantity"]].itertuples(index=False):
        if animals == 1 and photos >= 2 and (folder / f"{pet}-1.jpg").exists():
            pick = f"{pet}-{rng.integers(2, int(photos) + 1)}"
            if (folder / f"{pick}.jpg").exists():
                picks.append(pick)
    return picks


def prepare(csv):
    """Shrinks the picked photos the way the browser does."""
    folder = csv.parent.parent / "train_images"
    picks = pick_photos(pd.read_csv(csv), folder)
    with ProcessPoolExecutor(4) as pool, open(OUT / "twin_photos.bin", "wb") as file:
        for pixels in pool.map(read, [folder / f"{pick}.jpg" for pick in picks], chunksize=32):
            file.write(pixels.tobytes())
    (OUT / "twin_photo_ids.json").write_text(json.dumps(picks))
    print(f"{len(picks)} photos ready")


def numbers(name):
    ids = json.loads((OUT / f"{name}_ids.json").read_text())
    return ids, np.fromfile(OUT / f"{name}_features.f32", "<f4").reshape(len(ids), -1).astype(float)


def mark_unseen(df):
    """True for the half of the rescuers that the matching is tested on."""
    rescuers = np.sort(df["RescuerID"].unique())
    fitted = np.random.default_rng(7).permutation(rescuers)[: len(rescuers) // 2]
    return ~df["RescuerID"].isin(fitted)


def load(csv):
    """Listings with a photo, the numbers for their first photos and for the other photos, and whose those are."""
    ids, first = numbers("photo")
    other_ids, other = numbers("twin_photo")
    df = pd.read_csv(csv).set_index("PetID").loc[ids].reset_index()
    df["unseen"] = mark_unseen(df)
    return df, first, other, pd.Index(ids).get_indexer([name.rsplit("-", 1)[0] for name in other_ids])


def pixels(name):
    return np.memmap(OUT / f"{name}s.bin", np.uint8, "r").reshape(-1, 224, 224, 3)


def unit(x):
    return x / np.linalg.norm(x, axis=-1, keepdims=True)


def looks(df):
    """Yes/no columns for colour, fur length and age group."""
    colours = df[["Color1", "Color2", "Color3"]]
    age = pd.cut(df["Age"], [-1, 3, 12, 1000], labels=False)
    columns = [df["Color1"] == c for c in range(1, 8)] + [(colours == c).any(axis=1) for c in range(1, 8)]
    return np.column_stack(columns + [df["FurLength"] == f for f in (1, 2, 3)] + [age == a for a in range(3)]) * 1.0


def fit_matcher(type_, df, first, own, other, copy):
    """Turns the 384 numbers into ones whose cosine likeness says how alike two animals of one species are.

    The first 128 come from pairs of photos: what stays the same for one animal but differs between animals.
    The rest come from listing details, at half the weight, so that colour, fur and age count too.
    """
    fit = ((df["Type"] == type_) & (df["Quantity"] == 1) & ~df["unseen"]).to_numpy()
    pair, photos = fit[own] & ~copy, first[fit]
    pairs = LinearDiscriminantAnalysis(solver="eigen", shrinkage=0.3)
    pairs.fit(np.vstack([first[own[pair]], other[pair]]), np.tile(np.arange(pair.sum()), 2))
    scale = StandardScaler().fit(photos)
    details = Ridge(alpha=3000).fit(scale.transform(photos), looks(df[fit]))
    mean = photos.mean(0)
    parts = [pairs.scalings_[:, :128], details.coef_.T / scale.scale_[:, None]]
    parts = [part / np.sqrt((((photos - mean) @ part) ** 2).sum(1).mean()) for part in parts]
    return mean, np.hstack([parts[0], 0.5 * parts[1]])


def fit_type(df, first):
    """One weight for each number. A sum over 0.5 means a cat."""
    fit = ~df["unseen"].to_numpy()
    scale = StandardScaler().fit(first[fit])
    model = Ridge(alpha=3000).fit(scale.transform(first[fit]), df["Type"][fit] == 2)
    weights = model.coef_ / scale.scale_
    return model.intercept_ - scale.mean_ @ weights, weights


def breed_averages(df, first):
    """An average photo of each common breed. A photo unlike all of them probably shows no cat or dog."""
    breeds = df["Breed1"].where(~df["unseen"])
    counts = breeds.value_counts()
    return unit(np.stack([unit(first[breeds == breed]).mean(0) for breed in counts.index[counts >= 25]]))


def colour_boxes(photos):
    """How many pixels of each photo fall in each of 512 colour boxes. The baseline: no model, just colour."""
    part = np.asarray(photos).reshape(-1, 224 * 224, 3).astype(np.int32) >> 5
    boxes = part[..., 0] * 64 + part[..., 1] * 8 + part[..., 2]
    return np.stack([np.bincount(row, minlength=512) for row in boxes])


def colours(photos):
    with ThreadPoolExecutor(6) as pool:
        counts = pool.map(colour_boxes, (photos[i:i + 100] for i in range(0, len(photos), 100)))
        return unit(np.sqrt(np.vstack(list(counts))))


def copies(own):
    """Marks other photos that are the first photo again, or nearly. Those would be too easy."""
    photos, others = pixels("photo"), pixels("twin_photo")

    def close(i):
        one, two = (fingerprint(Image.fromarray(np.asarray(p))) for p in (photos[own[i]], others[i]))
        return distance(one, two) <= COPY

    with ThreadPoolExecutor(6) as pool:
        return np.array(list(pool.map(close, range(len(own)))))


def first_among(beaten, others, n):
    """Chance that the right answer comes first among n animals drawn at random, from how many of all others beat it."""
    left, n = others - beaten, n - 1
    with np.errstate(invalid="ignore"):
        log = gammaln(left + 1) - gammaln(np.maximum(left - n, 0) + 1) - gammaln(others + 1) + gammaln(others - n + 1)
    return np.where(left >= n, np.exp(log), 0.0)


def interval(values, rescuer):
    """95% interval of the average, resampling whole rescuers."""
    group = pd.factorize(rescuer)[0]
    total, count = np.bincount(group, values), np.bincount(group)
    draws = np.random.default_rng(42).multinomial(len(count), np.full(len(count), 1 / len(count)), size=1000)
    return np.percentile((draws @ total) / (draws @ count), [2.5, 97.5]).round(4).tolist()


def same_animal(question, answers, own, rescuer):
    """One row for each question. rescuer is for the answers."""
    likeness = question @ answers.T
    closer = likeness > likeness[np.arange(len(own)), own][:, None]
    same = rescuer == rescuer[own][:, None]
    beaten, others = closer.sum(1), len(answers) - 1
    out = {f"first of {n}": first_among(beaten, others, n) for n in (ON_PAGE, 100, 1000)}
    out["first of all"] = (beaten == 0) * 1.0
    # Photos of one animal often share a place. Animals of one rescuer do too, so this can't be won by the place alone.
    out["first in rescuer"] = np.where(same.sum(1) >= 3, ((closer & same).sum(1) == 0) * 1.0, np.nan)
    chance = {f"first of {n}": np.full(len(own), 1 / n) for n in (ON_PAGE, 100, 1000)}
    chance |= {"first of all": np.full(len(own), 1 / len(answers)),
               "first in rescuer": np.where(same.sum(1) >= 3, 1 / same.sum(1), np.nan)}
    return pd.DataFrame(out), pd.DataFrame(chance)


def look_alikes(points, df):
    """How often the closest of ON_PAGE random animals from other rescuers has the same details."""
    likeness = points @ points.T
    rescuer = pd.factorize(df["RescuerID"])[0]
    likeness[rescuer[:, None] == rescuer] = -9
    order, count = np.argsort(-likeness, axis=1), (likeness > -9).sum(1)
    labels = {"colour": df["Color1"], "fur length": df["FurLength"], "age group": pd.cut(df["Age"], [-1, 3, 12, 1000], labels=False)}
    out, chance = {}, {}
    for name, label in labels.items():
        label = label.to_numpy()
        out[f"same {name}"], chance[f"same {name}"] = np.zeros(len(df)), np.zeros(len(df))
        for i, n in enumerate(count):
            agree = label[order[i, :n]] == label[i]
            closest = first_among(np.arange(n), n - 1, ON_PAGE)  # chance that nothing closer is drawn
            out[f"same {name}"][i], chance[f"same {name}"][i] = agree @ closest / closest.sum(), agree.mean()
    return pd.DataFrame(out), pd.DataFrame(chance)


def none_close(points, rescuer):
    """For each animal, the chance that none of ON_PAGE random animals from other rescuers is a close twin."""
    others = rescuer[:, None] != rescuer
    close = others & (points @ points.T >= CLOSE)
    return first_among(close.sum(1), others.sum(1), ON_PAGE + 1)


def compare(df, first, other, own, copy, first_colours, other_colours):
    """Every answer, for each species and method. The last two arguments turn row numbers into colours."""
    unseen, tables = df["unseen"].to_numpy(), {}
    for name, type_ in SPECIES.items():
        mean, step = fit_matcher(type_, df, first, own, other, copy)
        test = ((df["Type"] == type_) & (df["Quantity"] == 1)).to_numpy() & unseen
        rows, asked = np.flatnonzero(test), np.flatnonzero(test[own] & ~copy)
        answers, right = df.iloc[rows].reset_index(drop=True), pd.Series(range(len(rows)), rows)[own[asked]].to_numpy()
        rescuer = pd.factorize(answers["RescuerID"])[0]
        methods = {
            "twin.html": (unit((first[rows] - mean) @ step), unit((other[asked] - mean) @ step)),
            "photo model alone": (unit(first[rows]), unit(other[asked])),
            "colour alone": (first_colours(rows), other_colours(asked)),
        }
        for method, (a, q) in methods.items():
            (hits, luck), (alike, alike_luck) = same_animal(q, a, right, rescuer), look_alikes(a, answers)
            if method == "twin.html":
                alike["no close twin"] = none_close(a, rescuer)
            tables[name, method] = hits.assign(who=rescuer[right]), alike.assign(who=rescuer)
            tables[name, "chance"] = luck.assign(who=rescuer[right]), alike_luck.assign(who=rescuer)
        print(f"{name}: {len(asked)} questions, {len(rows)} animals from {rescuer.max() + 1} rescuers")
    return tables


def summarise(tables):
    """The average of every measure, with its interval, for dogs, for cats and for both."""
    report = {}
    for name in (*SPECIES, "both"):
        for method in ("twin.html", "photo model alone", "colour alone", "chance"):
            parts = [[t.assign(who=t["who"] + 1e6 * SPECIES[s]) for t in tables[s, method]] for s in SPECIES if name in (s, "both")]
            for table in (pd.concat(t) for t in zip(*parts)):
                for measure in table.columns.drop("who"):
                    t = table.dropna(subset=measure)
                    report.setdefault(name, {}).setdefault(measure, {})[method] = {
                        "share": round(t[measure].mean(), 4), "interval": interval(t[measure], t["who"]), "questions": len(t)}
    return report


def page_checks(df, first, other, own):
    """How often the page mistakes the species or finds no pet, on photos from the same unseen rescuers."""
    unseen, listed = df["unseen"].to_numpy(), df["Type"].to_numpy()
    photos, listed = np.vstack([first[unseen], other[unseen[own]]]), np.r_[listed[unseen], listed[own][unseen[own]]]
    base, weights = fit_type(df, first)
    likeness = (unit(photos) @ breed_averages(df, first).T).max(1)
    return {"photos": len(photos), "wrong species": round(float(((photos @ weights + base > 0.5) != (listed == 2)).mean()), 4),
            "told there is no pet": round(float((likeness < LOWEST).mean()), 4)}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", default="data")
    parser.add_argument("--prepare", action="store_true")
    args = parser.parse_args()
    csv = find_train_csv(args.data)
    if args.prepare:
        return prepare(csv)

    df, first, other, own = load(csv)
    copy = copies(own)
    np.save(OUT / "twin_copies.npy", copy)  # make_twins.py leaves them out too
    print(f"{copy.sum()} of {len(own)} other photos are near copies of the first photo and are left out")

    report = summarise(compare(df, first, other, own, copy, lambda rows: colours(pixels("photo")[rows]),
                               lambda rows: colours(pixels("twin_photo")[rows])))
    for name, measures in report.items():
        print(f"\n{name}")
        print(pd.DataFrame({k: {m: f"{v['share']:.1%} ({v['interval'][0]:.1%} to {v['interval'][1]:.1%})" for m, v in r.items()}
                            for k, r in measures.items()}).T.to_string())
    report["checks"] = page_checks(df, first, other, own)
    print("\n", report["checks"])
    (OUT / "twin_validation.json").write_text(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
