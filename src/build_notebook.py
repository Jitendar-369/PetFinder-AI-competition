"""Write notebooks/tails-win.ipynb. Functions are copied from src/ so the notebook matches the site.

Run it with: python -m nbconvert --to notebook --execute --inplace notebooks/tails-win.ipynb
"""

import ast
from pathlib import Path

import nbformat
from nbformat.v4 import new_code_cell, new_markdown_cell, new_notebook

SRC = Path(__file__).parent


def copy(file, *names):
    """Source of the named top-level functions and constants, in the order given."""
    text = (SRC / file).read_text(encoding="utf-8")
    found = {}
    for node in ast.parse(text).body:
        if isinstance(node, ast.FunctionDef):
            found[node.name] = ast.get_source_segment(text, node)
        elif isinstance(node, ast.Assign):
            for target in node.targets:
                for name in ast.walk(target):
                    if isinstance(name, ast.Name):
                        found[name.id] = ast.get_source_segment(text, node)
    parts = []
    for name in names:
        if found[name] not in parts:
            parts.append(found[name])
    return "\n\n".join(parts)


cells = []
md = lambda text: cells.append(new_markdown_cell(text.strip()))
code = lambda text: cells.append(new_code_cell(text.strip()))

md("""
# Tails Win: who will wait longest, and can we trust the page asking for help?

Tails Win lets people feed the rescue dogs and cats that will probably wait longest for a home. A rescuer adds a pet, sees how long it may wait and what to improve in the listing, and sends it to a shared list. A person checks each new pet. Then donors can feed one pet, a whole shelter, or a pet that looks like their own.

This notebook contains the analysis behind each part:

1. **Long-wait model:** which animals are still unadopted after 100 days?
2. **Error analysis:** where is it right, wrong and overconfident?
3. **The order donors see:** do gifts reach the animals that wait, without punishing a rescuer for a better listing?
4. **Listing checklist:** which advice does the data support, and which would do harm?
5. **Browser export:** the model runs on the visitor's device, so there is no prediction server.
6. **Checks on new pets:** can we spot copied photos and stories?
7. **Costs and funds:** what does a gift feed, and what would have to be true for this to pay its way?
8. **Photo score:** does looking at the first photo improve the estimate?
9. **Twin page:** can the site find an animal that looks like the donor's own pet?

**Data:** past listings and photos from PetFinder.my, the starter data of this competition. Section 8 also downloads my compressed copy of an openly licensed image model. Nothing is fetched from PetFinder.my's website.
""")

code("""
import io, json, re, time, unicodedata, zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import lightgbm as lgb
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from IPython.display import display
from joblib import Parallel, delayed
from PIL import Image, ImageEnhance, ImageOps
from scipy.sparse import csr_matrix
from scipy.special import gammaln
from sklearn.compose import ColumnTransformer
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import average_precision_score, brier_score_loss, log_loss, roc_auc_score
from sklearn.model_selection import GroupKFold, StratifiedGroupKFold, StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

START = time.time()
lgb.register_logger(type("Quiet", (), {"info": lambda s, m: None, "warning": lambda s, m: None})())

BLUE, INK, SOFT, GRID = "#257de0", "#191919", "#666666", "#e3e3e3"
plt.rcParams.update({
    "figure.dpi": 110, "font.size": 10, "text.color": INK, "axes.labelcolor": SOFT, "axes.edgecolor": GRID,
    "xtick.color": SOFT, "ytick.color": SOFT, "axes.spines.top": False, "axes.spines.right": False,
    "axes.titlesize": 11, "axes.titleweight": "bold", "axes.titlelocation": "left", "axes.titlecolor": INK,
    "axes.axisbelow": True, "grid.color": GRID, "grid.linewidth": 0.8,
})


def find_data():
    # Look a few folders deep only: the data has 174,000 files and a full walk is slow.
    for root in (Path("/kaggle/input"), Path("data"), Path("../data")):
        for depth in ("", "*/", "*/*/", "*/*/*/"):
            for csv in root.glob(depth + "petfinder-adoption-prediction/train/train.csv"):
                return csv.parent.parent
    raise FileNotFoundError("Add the petfinder-ai-fur-good competition data to this notebook.")


DATA = find_data()
df = pd.read_csv(DATA / "train" / "train.csv")
y = (df["AdoptionSpeed"] == 4).astype(int).to_numpy()
print(f"{len(df):,} listings from {df['RescuerID'].nunique():,} rescuers; {y.mean():.1%} still listed after 100 days")
""")

md("""
## 1. Long-wait model

**Target.** `AdoptionSpeed == 4`, meaning no adoption after 100 days. These are the animals whose care costs run longest.

**Validation.** Five folds, grouped by rescuer. Some rescuers have hundreds of listings with similar text and photos, so a random split would let the model recognise the rescuer. Grouping measures what matters here: how it does for a rescuer it has never seen.

**Baselines.** The overall average, age alone, and logistic regression on the same features. LightGBM uses fixed settings that I did not tune on these folds.
""")

code(copy("train_baseline.py", "CATEGORICAL", "NUMERIC", "make_features", "predict_base_rate",
          "predict_logistic", "fit_lightgbm", "predict_lightgbm", "score") + '''


def predict_age_only(x_train, y_train, x_valid):
    edges = [-1, 1, 2, 3, 6, 12, 24, 48, np.inf]
    rate = pd.Series(y_train).groupby(pd.cut(x_train["Age"].to_numpy(), edges, labels=False)).mean()
    return pd.Series(pd.cut(x_valid["Age"].to_numpy(), edges, labels=False)).map(rate).to_numpy()


MODELS = {"average only": predict_base_rate, "age only": predict_age_only,
          "logistic regression": predict_logistic, "LightGBM": predict_lightgbm}
x = make_features(df)
rescuers = df["RescuerID"].to_numpy()
folds = list(StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42).split(x, y, groups=rescuers))


def held_out(fit_predict, folds):
    p = np.zeros(len(y))
    for train, valid in folds:
        p[valid] = fit_predict(x.iloc[train], y[train], x.iloc[valid])
    return p


preds = {name: held_out(f, folds) for name, f in MODELS.items()}
scores = pd.DataFrame({name: score(y, p) for name, p in preds.items()}).T
display(scores.round(3))
''')

md("""
**Is the gain over logistic regression real?** I resample whole rescuers, not listings, because listings from one rescuer are not independent. I also check how much a random split would have flattered the score.
""")

code("""
groups = [np.flatnonzero(rescuers == r) for r in np.unique(rescuers)]
rng = np.random.default_rng(0)
boot = []
for _ in range(500):
    rows = np.concatenate([groups[i] for i in rng.integers(len(groups), size=len(groups))])
    best, base = (roc_auc_score(y[rows], preds[m][rows]) for m in ("LightGBM", "logistic regression"))
    boot.append((best, best - base))
low, high = np.percentile(boot, [2.5, 97.5], axis=0)
print(f"LightGBM ROC AUC {scores.loc['LightGBM', 'roc_auc']:.3f}, 95% interval {low[0]:.3f} to {high[0]:.3f}")
print(f"Gain over logistic regression, 95% interval {low[1]:.3f} to {high[1]:.3f}")

random_folds = list(StratifiedKFold(5, shuffle=True, random_state=42).split(x, y))
leaky = roc_auc_score(y, held_out(predict_lightgbm, random_folds))
print(f"With a random split instead, ROC AUC would read {leaky:.3f}")
""")

md("""
## 2. Error analysis

The site says "of 100 similar listings, about N would wait more than 100 days". That sentence is only honest if the probabilities are calibrated, so I check that first.
""")

code("""
p = preds["LightGBM"]
tenth = pd.qcut(p, 10, labels=False)
calibration = pd.DataFrame({"predicted": p, "actual": y}).groupby(tenth).mean()

fig, ax = plt.subplots(figsize=(5.2, 4.4))
ax.grid(True)
ax.plot([0, 0.75], [0, 0.75], color=SOFT, lw=1.5, ls=(0, (4, 3)))
ax.text(0.60, 0.66, "perfect", color=SOFT, rotation=41, ha="center", va="center")
ax.plot(calibration["predicted"], calibration["actual"], color=BLUE, lw=2, marker="o", ms=8, mec="white", mew=1.5)
ax.set(xlim=(0, 0.75), ylim=(0, 0.75), xlabel="Predicted share waiting over 100 days", ylabel="Actual share",
       title="Predicted and actual waits agree")
plt.show()
display(calibration.round(3).T)
""")

code(copy("train_baseline.py", "error_analysis") + '''


slices = error_analysis(df, y, p)
few = x["Breed1"].map(x["Breed1"].value_counts()) < 30
for name, rows in {"main breed has under 30 listings": few, "more than one animal": x["Quantity"] > 1}.items():
    rows = rows.to_numpy()
    slices.loc[len(slices)] = [name, rows.sum(), y[rows].mean(), p[rows].mean(), roc_auc_score(y[rows], p[rows])]
display(slices.round(3))

order = np.argsort(-p)
triage = pd.DataFrame([{"share flagged": s, "flagged that did wait": y[order[:int(len(y) * s)]].mean(),
                        "long waits found": y[order[:int(len(y) * s)]].sum() / y.sum()} for s in (0.1, 0.2, 0.3)])
display(triage.round(3))
''')

md("""
**What the model relies on.** I shuffle one column at a time in the held-out folds and record how far ROC AUC falls.
""")

code("""
rng = np.random.default_rng(42)
drops = {c: [] for c in x.columns}
for train, valid in folds:
    model = fit_lightgbm(x.iloc[train], y[train])
    base = roc_auc_score(y[valid], model.predict_proba(x.iloc[valid])[:, 1])
    for c in drops:
        shuffled = x.iloc[valid].copy()
        shuffled[c] = rng.permutation(shuffled[c].to_numpy())
        drops[c].append(base - roc_auc_score(y[valid], model.predict_proba(shuffled)[:, 1]))
importance = pd.Series({c: np.mean(v) for c, v in drops.items()}).sort_values()

top = importance.tail(8)
fig, ax = plt.subplots(figsize=(6.4, 3.4))
bars = ax.barh(top.index, top.values, color=BLUE, height=0.55)
ax.bar_label(bars, fmt="%.3f", padding=4, color=INK)
ax.set(title="Age and breed matter most", xlabel="Fall in ROC AUC when shuffled", xlim=(0, top.max() * 1.15))
ax.tick_params(length=0)
plt.show()
""")

md("""
## 3. The order donors see

On the site, pets without food come first, and then the longest expected waits. The estimate above can't set that order as it is, for two reasons.

**A better listing would cost a pet its place.** The site asks rescuers for more photos and a longer text. Both lower the estimate, so the pet would move back in line for food. For the order, I hold everything a rescuer can improve at a typical value: photos, videos, text length, name and fee. What is left is the pet itself, such as its age, breed, health and state.

**A pet that has already waited is likelier to wait long**, because the quick adoptions are over by then. If *p* is the chance on the first day, and *s* is the share of adopted pets that were still waiting after this many days, the chance becomes *p* / (*p* + (1 - *p*) *s*).
""")

code(copy("validate_order.py", "LISTING", "DAYS", "SEEN_AFTER", "typical_listing", "quick_left", "after_waiting") + '''


speed = df["AdoptionSpeed"].to_numpy()
itself, after = np.zeros(len(y)), np.zeros((len(y), len(SEEN_AFTER)))
for train, valid in folds:
    model = fit_lightgbm(x.iloc[train], y[train])
    rows = x.iloc[valid]
    same = rows.assign(**typical_listing(x.iloc[train])).astype(rows.dtypes.to_dict())
    itself[valid] = model.predict_proba(same)[:, 1]
    after[valid] = after_waiting(itself[valid][:, None], np.array(SEEN_AFTER), quick_left(speed[train]))
print("Typical listing:", typical_listing(x))
print("Adopted pets still waiting, by day:", {days: f"{share:.0%}" for days, share in quick_left(speed)})
''')

md("""
**Would donations reach the right animals?** Suppose donors feed only the pets ranked first. I count how many of those really waited over 100 days, and compare the model with rules a shelter could use without one. Every ranking is made on rescuers the method never saw.
""")

code(copy("backtest_funding.py", "SHARES", "hit_rate", "groups_by_score", "weighted_hit_rate") + '''


rankings = {"no ranking": np.zeros(len(y)), "oldest first": x["Age"].to_numpy(dtype=float), "age group": preds["age only"],
            "logistic regression": preds["logistic regression"], "LightGBM, whole listing": preds["LightGBM"],
            "LightGBM, the pet itself": itself}
funding = pd.DataFrame({f"top {s:.0%}": {m: hit_rate(y, r, s) for m, r in rankings.items()} for s in SHARES})
funding["ROC AUC"] = {m: roc_auc_score(y, r) for m, r in rankings.items()}
display(funding.round(3))
''')

md("""
The site uses the last row. Is it really better than the simpler rules, and what does leaving out the listing cost? I resample whole rescuers and show 95% intervals for the difference, in percentage points.
""")

code("""
owner = pd.factorize(df["RescuerID"])[0]
rng = np.random.default_rng(42)
ranked = {m: groups_by_score(y, r) for m, r in rankings.items()}
pairs = [("LightGBM, the pet itself", "age group"), ("LightGBM, the pet itself", "logistic regression"),
         ("LightGBM, the pet itself", "LightGBM, whole listing"), ("LightGBM, whole listing", "age group")]
gains = {(a, b, s): [] for a, b in pairs for s in SHARES}
for _ in range(1000):
    weight = np.bincount(rng.integers(owner.max() + 1, size=owner.max() + 1), minlength=owner.max() + 1)[owner]
    rate = {(m, s): weighted_hit_rate(r, weight, s) for m, r in ranked.items() for s in SHARES}
    for a, b, s in gains:
        gains[a, b, s].append(100 * (rate[a, s] - rate[b, s]))
display(pd.DataFrame({f"top {s:.0%}": {f"{a}, minus {b}": "{:+.1f} to {:+.1f}".format(*np.percentile(gains[a, b, s], [2.5, 97.5]))
                                       for a, b in pairs} for s in SHARES}))
""")

md("""
**Reading this.** The model is useful for deciding who to help first, and poor as a verdict on one animal. Even in the highest-risk fifth, more than four in ten did not wait over 100 days. Leaving out the listing costs a little accuracy. I accept that, because otherwise the checklist would work against the pets it should help.

**Does the wait make the order better?** The data only says whether an animal was adopted on the first day, within 7, 30 or 90 days, or not within 100. So I look at every pet again after 7 and after 30 days, if it was still there.
""")

code("""
still = np.stack([speed >= 0, speed > 1, speed > 2], axis=1)
display(pd.DataFrame([{"day": day, "pets still waiting": still[:, i].sum(), "predicted without the wait": itself[still[:, i]].mean(),
                       "predicted with the wait": after[still[:, i], i].mean(), "really waited over 100 days": y[still[:, i]].mean()}
                      for i, day in enumerate(SEEN_AFTER)]).set_index("day").round(3))

# A shelter has new pets and old ones, so each pet is seen on one of these days, if it is still there.
visit, row = np.random.default_rng(7).integers(len(SEEN_AFTER), size=len(y)), np.arange(len(y))
here, risk = still[row, visit], after[row, visit]
orders = {"the wait alone": visit.astype(float), "the pet itself": itself, "the pet itself and its wait": risk}
print(f"A mixed shelter of {here.sum():,} pets, of which {y[here].mean():.1%} waited over 100 days")
display(pd.DataFrame({name: {**{f"top {s:.0%}": hit_rate(y[here], r[here], s) for s in SHARES}, "ROC AUC": roc_auc_score(y[here], r[here])}
                      for name, r in orders.items()}).T.round(3))
""")

md("""
With the wait, the predicted shares match the real ones, and the order gets a little better.

**Are the words on the donor cards true?** Donors read a sentence, with the number behind it. From 60%, a card says the pet "will probably wait over 3 months in all". Up to 40%, it "will probably find a home within 3 months". In between, it "could wait". How often did each come true in this mixed shelter?
""")

code(copy("validate_twins.py", "interval") + '''


percent = np.floor(risk[here] * 100 + 0.5)  # the site rounds first
said = np.select([percent >= 60, percent > 40], ["will probably wait over 3 months", "could wait over 3 months"],
                 "will probably find a home within 3 months")
came_true = np.where(percent > 40, y[here], 1 - y[here])
rows = []
for sentence in ("will probably wait over 3 months", "could wait over 3 months", "will probably find a home within 3 months"):
    those = said == sentence
    low, high = interval(came_true[those], rescuers[here][those])
    rows.append({"the card says": sentence, "pets": those.sum(), "came true": came_true[those].mean(), "low": low, "high": high})
display(pd.DataFrame(rows).set_index("the card says").round(3))
''')

md("""
**Who gets fed first?** On "Feed them all", one gift feeds many pets of a shelter for a day. Dogs and cats take turns, and in each the longest expected wait comes first. I draw 5,000 shelters of 50 dogs and 50 cats from the mixed shelter above. How many of the pets that the first gift feeds really waited over 100 days?
""")

code("""
FED = {10: 6, 20: 13, 50: 34, 100: 69}  # pets that a gift in RM feeds for a day, worked out in section 7
kinds = [np.flatnonzero(here & (x["Type"] == kind)) for kind in (1, 2)]
rng = np.random.default_rng(0)
waited = []
for _ in range(5000):
    drawn = [rng.choice(kind, 50, replace=False) for kind in kinds]
    line = np.stack([rows[np.argsort(-risk[rows], kind="stable")] for rows in drawn], axis=1)
    cat_first = rng.random(50) < 0.5
    line[cat_first] = line[cat_first, ::-1]
    waited.append(y[line.ravel()])
waited = np.array(waited)
fed = [{"gift": f"RM{gift}", "pets fed": n, "really waited over 100 days": waited[:, :n].mean()} for gift, n in FED.items()]
display(pd.DataFrame([*fed, {"gift": "everyone in the shelter", "pets fed": 100, "really waited over 100 days": waited.mean()}])
        .set_index("gift").round(3))
""")

md("""
A shelter feeds every animal either way. The order only decides whose food is paid for first.
""")

md("""
## 4. Listing checklist: what the data supports

A tempting feature is "change a field and watch your score improve". The data shows why that would be harmful.
""")

code("""
age = pd.cut(x["Age"], [-1, 3, 12, np.inf], labels=["0-3 months", "4-12 months", "over 1 year"])


def rates(values):
    return pd.DataFrame({"age": age, "v": values, "y": y}).pivot_table(index="v", columns="age", values="y", observed=True)


display(rates(x["Sterilized"].map({1: "sterilised", 2: "not sterilised", 3: "not sure"})).rename_axis("").round(3))
""")

md("""
Sterilised animals waited **longer** in every age group. Sterilising an animal doesn't plausibly cause that. A more likely reason is that animals sterilised before adoption had often been in care for longer. I can't test that with this data. Either way, a score that improves when you hide a sterilisation would reward false health information.

So the checklist never scores health details. It covers only photos, description, name and unconfirmed health fields, and quotes a past rate only where the gap is at least 3 percentage points.
""")

code("""
photos = pd.cut(x["PhotoAmt"], [-1, 0, 1, 2, 4, np.inf], labels=["0", "1", "2", "3-4", "5+"])
table = rates(photos)
fig, axes = plt.subplots(1, 3, figsize=(9.6, 3.2), sharey=True)
for ax, group in zip(axes, table.columns):
    bars = ax.bar(table.index.astype(str), table[group], color=BLUE, width=0.5)
    ax.bar_label(bars, fmt=lambda v: f"{v:.0%}", padding=3, color=INK)
    ax.set_title(group)
    ax.set_xlabel("Photos in the listing")
    ax.tick_params(length=0)
    ax.yaxis.set_major_formatter(lambda v, _: f"{v:.0%}")
axes[0].set_ylabel("Waited over 100 days")
axes[0].set_ylim(0, 0.8)
fig.suptitle("Listings with more photos waited less, most clearly for young animals", x=0.01, ha="left", fontweight="bold")
fig.tight_layout()
plt.show()

length = pd.cut(x["DescriptionLength"], [-1, 50, 150, 400, np.inf], labels=["0-50", "51-150", "151-400", "over 400"])
display(rates(length).rename_axis("description length").round(3))
""")

md("""
These are associations. A rescuer with time to take five photos may differ in other ways too. The site says so next to the checklist.

## 5. Browser export

The final model trains on every listing and is saved as plain trees. The site walks them in about 20 lines of JavaScript. Here I walk the same file in Python and compare it with LightGBM.
""")

code(copy("export_model.py", "compact") + '''


final = fit_lightgbm(x, y)
exported = {"features": list(x.columns),
            "trees": [compact(t["tree_structure"]) for t in final.booster_.dump_model()["tree_info"]]}
Path("model.json").write_text(json.dumps(exported, separators=(",", ":")))


def walk(trees, row):
    total = 0.0
    for node in trees:
        while isinstance(node, dict):
            value = row[node["f"]]
            node = node["l"] if (value in node["in"] if "in" in node else value <= node["le"]) else node["r"]
        total += node
    return 1 / (1 + np.exp(-total))


saved = json.loads(Path("model.json").read_text())
sample = x.sample(1000, random_state=0)
gap = np.abs([walk(saved["trees"], row) for row in sample.to_numpy()] - final.predict_proba(sample)[:, 1]).max()
print(f"{Path('model.json').stat().st_size / 1024:.0f} KB, largest difference on 1,000 listings: {gap:.1e}")
assert gap < 1e-9
''')

md("""
## 6. Checks on new pets

Anyone can send a pet to the list, so a person looks at each one before donors see it. The staff page compares them all and points out four things:

- **A photo used twice:** a 256-bit fingerprint records whether each of 16 x 16 blocks is brighter than the block to its right. Copies differ in few bits.
- **A similar story:** the share of 5-character sequences two stories have in common. Characters work for Malay, English and Chinese without a word splitter.
- **Contact details in a story:** a phone number, bank account, mail address or link could lead donors to pay outside the site.
- **No cat or dog in the photo:** section 9 counts how often this is wrong about photos that do show one.

There are no fraud labels in this data. For the copies, I measure two things:

- **Catch rate:** how many edited copies are still matched?
- **Matches between different rescuers:** an upper bound on false alarms, because some of those really are reposts.

Rescuers are split into two halves, so each result can be checked on listings from different people.
""")

code(copy("validate_abuse.py", "GRID_W", "GRAM", "MIN_TEXT", "STORY_LIMIT", "fingerprint", "distance", "jpeg", "crop",
          "EDITS", "normal_text", "grams", "jaccard", "change_words", "photo_study", "text_study"))

code("""
names = np.sort(df["RescuerID"].unique())
first = set(np.random.default_rng(7).permutation(names)[: len(names) // 2])
df["half"] = (~df["RescuerID"].isin(first)).astype(int)

histogram, nearest, edited, close = photo_study(df, DATA / "train_images")
text = text_study(df)

photo_rows = [{"half": h + 1, "limit": t, "pairs matched": int(histogram[h][: t + 1].sum()),
               **{name: np.mean(np.array(d) <= t) for name, d in edited[h].items()}}
              for h in (0, 1) for t in (20, 30, 40, 50, 60)]
print(f"Photos: {len(nearest[0]) + len(nearest[1]):,} listings, {histogram[0].sum() + histogram[1].sum():,} pairs")
display(pd.DataFrame(photo_rows).set_index(["half", "limit"]).round(3))

text_rows = [{"half": h + 1, "limit": t, "listings matched": np.mean(text[h]["best"] >= t),
              **{name: np.mean(np.array(s) >= t) for name, s in text[h]["edits"].items()}}
             for h in (0, 1) for t in (0.2, 0.3, 0.4, 0.5)]
print(f"Stories: {text[0]['n'] + text[1]['n']:,} listings")
display(pd.DataFrame(text_rows).set_index(["half", "limit"]).round(3))

d = np.array([c[0] for c in close])
print("Photo pairs from different rescuers by distance:",
      {f"{a}-{b}": int(((d >= a) & (d <= b)).sum()) for a, b in ((0, 20), (21, 40), (41, 50), (51, 60))})
""")

code(copy("validate_abuse.py", "CONTACT", "has_contact") + '''


stories = df["Description"].fillna("")
asks = stories.str.contains(r"\\b(?:call|sms|whatsapp|contact|text me)\\b", case=False)
print(f"{asks.mean():.0%} of past stories ask people to call, text or get in touch")
print(f"{stories.map(has_contact).mean():.1%} contain a long number, a mail address or a link, "
      f"and {stories.str.contains('[0-9]{7}').mean():.2%} a phone number")
''')

md("""
**Photo limit: 40 bits.** Every cross-rescuer pair up to 50 bits was checked by eye. All 28 pairs at 20 bits or less were the same picture, sometimes with a caption added. There were none from 21 to 40. Every pair from 41 to 50 was two different pictures, mostly similar floors and rooms. Both halves were used before settling on 40, so treat the lack of false alarms as encouraging rather than proven. The pairs aren't shown here because some include people.

**Story limit: 0.3.** Matches are often innocent. Many come from a few rescue groups sharing a template, which is also why the two halves differ. A similar story therefore only asks staff to look closer. It never holds a page.

**Contact details.** Many past stories ask people to call or text, but the numbers themselves are missing. They were evidently removed before the data was shared, so I can't test this warning here. It could appear often, and it only asks staff to look closer.

**What gets through.** Mirrored photos, crops of more than a few percent, and any fake with its own photo and story. A match isn't proof of fraud either, since two people may be helping the same litter. A person always decides. Confirming a rescuer's identity and paying against receipts would be needed before real money moves, and neither is built.

## 7. Costs and funds

A gift pays for food, and nothing else. All prices are published figures, collected in December 2026.

- **Food:** RM2,500 a day for 1,750 animals at the [Seberang Perai SPCA in Penang](https://www.freemalaysiatoday.com/category/nation/2026/07/27/how-penang-animal-shelter-with-no-kill-policy-cares-for-1700-strays) (July 2026), or about RM1.43 each. People also give that shelter rice, milk and pet food, so the real cost is higher. [H.O.P.E. in Johor](https://thesmartlocal.my/hope-animal-shelter/amp/) spent about RM1.44 each (2020).
- **Payment fee:** RM1.25 by online banking (FPX), or 1.8% by Malaysian card ([Billplz Basic](https://main.billplz.com/pricing)).
- **Predictions:** RM0, because they run on the visitor's device.
- **Hosting:** the site is a set of static files, which free hosts serve.
- **Shared list:** pets and gifts are kept in Firebase. Its [free plan](https://firebase.google.com/pricing) allows 50,000 reads a day. With 30 real pets on the list, a page needs about 70 reads, so that covers about 700 page views a day. Beyond that, Google lists [US$0.03 per 100,000 reads](https://cloud.google.com/firestore/pricing), before regional differences.

I show RM0 for these free plans, and RM50 a month as a cautious paid case. Not counted is the time of the person who checks each new pet.
""")

code("""
FOOD = 2500 / 1750  # RM a day for one animal
FEES = {"online banking": lambda gift: 1.25, "card": lambda gift: 0.018 * gift}
feeds = {gift: int((gift - FEES["online banking"](gift)) / FOOD) for gift in FED}
assert feeds == FED  # as on the site
print("One gift by online banking feeds for a day:", ", ".join(f"RM{gift} {n} pets" for gift, n in feeds.items()))
display(pd.DataFrame({f"RM{gift}": {f"fee, {way}": f"{fee(gift) / gift:.1%}" for way, fee in FEES.items()} for gift in (5, 10, 20, 50, 100)}))
""")

md("""
The fixed fee takes a quarter of an RM5 gift, so the site accepts no less than that and suggests RM20.

**Would it pay its way?** I have no donation data, so the share of users who give is an **assumption**, shown as a range for 1,000 users a month.
""")

code("""
GIFT, USERS = 20, 1000
net = GIFT - FEES["online banking"](GIFT)
rows = []
for share in (0.002, 0.005, 0.01, 0.02):
    gifts = USERS * share
    rows.append({"share who give (assumed)": f"{share:.1%}", "gifts": gifts, "given (RM)": gifts * GIFT, "after fees (RM)": gifts * net,
                 "days of food for one pet": gifts * FED[GIFT], "after RM50 hosting (RM)": gifts * net - 50})
display(pd.DataFrame(rows).set_index("share who give (assumed)").round(2))
print(f"Gifts of RM{GIFT} needed to cover RM50 hosting: {int(np.ceil(50 / net))} a month")
""")

md("""
## 8. Does looking at the photo help?

Everything above only counts photos. Here a small pretrained image model, DINOv2 (ViT-S/14, Apache 2.0 licence), describes each listing's first photo with 384 numbers. I compressed it to 23 MB so it can run in a visitor's browser ([export code](https://github.com/Jitendar-369/PetFinder-AI-competition/blob/main/src/export_photo_model.py)). It was not trained on this competition's data.

Ridge regression turns the 384 numbers into one **photo score**, which joins the listing details as one more LightGBM input. For training rows, that score comes from an inner split by rescuer, so the trees never see a score fitted on the same animal. Listings without a photo keep the first model.

**Pass mark, set before any photo result:** ROC AUC up by at least 0.01 with the 95% interval above zero, no loss in the funding test, and a model of about 25 MB or less.

Photos are scored one at a time, as the site does, because this compressed model gives slightly different numbers for a batch. This takes several minutes.
""")

code("""
import subprocess
import sys
import urllib.request
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "onnxruntime"], check=True)
MODEL = Path("photo-model.onnx")
urllib.request.urlretrieve("https://raw.githubusercontent.com/Jitendar-369/PetFinder-AI-competition/03e2a9b819f9eeeb93c6eaee059c7140e2ac1b7a/web/photo-model.onnx", MODEL)
print(f"{MODEL.stat().st_size / 1e6:.1f} MB")
""")

code('''
SIZE = 224


''' + copy("export_photo_model.py", "shrink_weights", "shrink", "read") + "\n\n\n" + copy("validate_twins.py", "colour_boxes") + '''


def describe(paths):
    """For each photo, the model's 384 numbers. For section 9 also its colours and its fingerprint."""
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(str(MODEL), options, providers=["CPUExecutionProvider"])
    found = []
    for path in paths:
        pixels = read(path)
        numbers = session.run(None, {"pixels": pixels[None].astype(np.float32)})[0][0]
        found.append((numbers.astype(float), colour_boxes(pixels)[0], fingerprint(Image.fromarray(pixels))))
    return [np.stack(column) for column in zip(*found)]


def describe_all(paths):
    began = time.time()
    parts = Parallel(n_jobs=-1)(delayed(describe)(paths[i:i + 100]) for i in range(0, len(paths), 100))
    print(f"{len(paths):,} photos described in {(time.time() - began) / 60:.1f} minutes")
    return [np.concatenate(column) for column in zip(*parts)]


photo_paths = [DATA / "train_images" / f"{i}-1.jpg" for i in df["PetID"]]
has = np.array([path.exists() for path in photo_paths])
first_numbers, first_boxes, first_prints = describe_all([path for path, ok in zip(photo_paths, has) if ok])
photo = np.zeros((len(df), 384))
photo[has] = first_numbers
''')

code(copy("photo_score.py", "ALPHAS", "ridge_path", "tidy", "fit_photo_score", "weighted_auc") + '''


with_photo, photo_alone = preds["LightGBM"].copy(), np.full(len(y), y.mean())
for train, valid in folds:
    rows, seen = train[has[train]], valid[has[valid]]
    own_score, best = fit_photo_score(photo[rows], y[rows], rescuers[rows])
    model = fit_lightgbm(x.iloc[rows].assign(PhotoScore=own_score), y[rows])
    fresh = tidy(ridge_path(photo[rows], y[rows], photo[seen])[:, best])
    photo_alone[seen] = fresh
    with_photo[seen] = model.predict_proba(x.iloc[seen].assign(PhotoScore=fresh))[:, 1]

pair = {"details only": preds["LightGBM"], "photo only": photo_alone, "details and photo": with_photo}
display(pd.DataFrame({m: {"ROC AUC": roc_auc_score(y, q), "top 10% funded": hit_rate(y, q, 0.1), "top 20% funded": hit_rate(y, q, 0.2)}
                      for m, q in pair.items()}).T.round(3))

old, new = (groups_by_score(y, pair[m]) for m in ("details only", "details and photo"))
rng = np.random.default_rng(42)
level, gain = [], []
for _ in range(1000):
    weight = np.bincount(rng.integers(owner.max() + 1, size=owner.max() + 1), minlength=owner.max() + 1)[owner]
    a, b = ([weighted_auc(r, weight), weighted_hit_rate(r, weight, 0.1)] for r in (old, new))
    level.append(b[0])
    gain.append(np.subtract(b, a))
low, high = np.percentile(gain, [2.5, 97.5], axis=0)
print(f"Details and photo: ROC AUC {roc_auc_score(y, with_photo):.3f}, 95% interval {np.percentile(level, 2.5):.3f} to {np.percentile(level, 97.5):.3f}")
print(f"Gain in ROC AUC, 95% interval {low[0]:+.3f} to {high[0]:+.3f}")
print(f"Top 10% funded: {hit_rate(y, preds['LightGBM'], 0.1):.3f} to {hit_rate(y, with_photo, 0.1):.3f}, gain 95% interval {low[1]:+.3f} to {high[1]:+.3f}")
tenth = pd.qcut(with_photo[has], 10, labels=False)
check = pd.DataFrame({"predicted": with_photo[has], "actual": y[has]}).groupby(tenth).mean()
print(f"Largest gap between predicted and actual in any tenth: {(check['predicted'] - check['actual']).abs().max():.3f}")
''')

md("""
**What this does and doesn't show.** The photo adds real information about which listings wait. It can't say why: the score mixes the animal's looks, the picture's quality and the setting. So the site uses it only for the estimate a rescuer sees, and never says that a different photo would get an animal adopted sooner. It plays no part in the order donors see, because then a better photo could cost a pet its place.

## 9. Can the site find a look-alike?

On the twin page, a donor adds a photo of their own cat or dog and meets the animal that looks most like it. The same image model turns both photos into 384 numbers. Then two fitted steps decide which numbers matter:

- **Pairs of photos** (linear discriminant analysis): what stays the same between two photos of one animal, but differs between animals.
- **Listing details** (ridge regression, at half the weight): what tells colour, fur length and age.

The twin is the animal with the highest cosine similarity. Everything is fitted on half of the rescuers and tested on the other half, so the matching has never seen the animals below. I ask two questions:

- **Same animal:** given another photo of an animal, does it pick that animal's first photo out of 50? Near copies of the first photo are left out, because they would be too easy.
- **Look-alike:** does the closest of 50 animals from other rescuers have the same listed colour, fur length and age group?

I compare it with the photo model on its own, with colours alone, and with guessing.
""")

code(copy("validate_twins.py", "SPECIES", "ON_PAGE", "COPY", "LOWEST", "CLOSE", "pick_photos", "mark_unseen", "unit", "looks",
          "fit_matcher", "fit_type", "breed_averages", "first_among", "same_animal", "look_alikes", "none_close", "compare",
          "summarise", "page_checks"))

code("""
pets = df[has].reset_index(drop=True)
pets["unseen"] = mark_unseen(pets)
picks = pick_photos(df, DATA / "train_images")
own = pd.Index(pets["PetID"]).get_indexer([name.rsplit("-", 1)[0] for name in picks])
other_numbers, other_boxes, other_prints = describe_all([DATA / "train_images" / f"{name}.jpg" for name in picks])
near_copy = distance(first_prints[own], other_prints) <= COPY
print(f"{near_copy.sum()} of {len(picks):,} other photos are near copies of the first photo and are left out")

report = summarise(compare(pets, first_numbers, other_numbers, own, near_copy,
                           lambda rows: unit(np.sqrt(first_boxes[rows])), lambda rows: unit(np.sqrt(other_boxes[rows]))))
METHODS = {"twin.html": "twin page", "photo model alone": "photo model alone", "colour alone": "colours alone", "chance": "guessing"}
QUESTIONS = {"first of 50": "right animal out of 50", "first of 100": "right animal out of 100", "first of 1000": "right animal out of 1,000",
             "first in rescuer": "right one of the rescuer's own animals", "same colour": "look-alike has the same colour",
             "same fur length": "look-alike has the same fur length", "same age group": "look-alike has the same age group"}
display(pd.DataFrame({title: {q: report["both"][key][method]["share"] for key, q in QUESTIONS.items()} for method, title in METHODS.items()}).round(3))
for group in ("both", "dogs", "cats"):
    found = report[group]["first of 50"]["twin.html"]
    print(f"Right animal out of 50, {group}: {found['share']:.1%}, 95% interval {found['interval'][0]:.1%} to {found['interval'][1]:.1%}, {found['questions']:,} questions")
print(f"No close twin among 50 random animals: {report['both']['no close twin']['twin.html']['share']:.1%} of pets")
print("Two smaller checks on the page:", page_checks(pets, first_numbers, other_numbers, own))

bars = pd.Series({title: report["both"]["first of 50"][method]["share"] for method, title in METHODS.items()})[::-1]
fig, ax = plt.subplots(figsize=(6.4, 2.6))
ax.bar_label(ax.barh(bars.index, bars.values, color=BLUE, height=0.55), fmt=lambda v: f"{v:.0%}", padding=4, color=INK)
ax.set(title="Right animal picked out of 50, given another photo of it", xlim=(0, 1))
ax.xaxis.set_visible(False)
ax.spines["bottom"].set_visible(False)
ax.tick_params(length=0)
plt.show()
""")

md("""
**Reading this.** The page recognises an animal much better than it finds a look-alike, and donors want the second. The closest animal from another rescuer shares the colour and the age group clearly more often than chance, but the fur length only a little more often. The listed colours are often rough, so I read those rows as a rough guide. Two photos of one animal often share a background, which makes the first question easier. Among one rescuer's own animals, which often share the place too, the page still beats guessing by far.

**When nothing is close.** Below a likeness of 0.3, the page says there is no close twin yet. That line comes from 197 pairs of photos, which Claude, an AI assistant, judged without seeing the scores. Below 0.3, 1 of 39 pairs looked alike. Above 0.6, 13 of 14 did. No person has judged them yet. The site's 50 dogs and 50 cats were chosen to cover more looks than a random 50, and all come from rescuers it was not fitted on. On 5,302 other past listings, 3.75% had no close twin among them.

**What this can't show.** Whether meeting a look-alike makes people give more. That needs a real trial.

## Limitations

- **Old listings.** The data is historical, so patterns may have changed. The animals in it are never shown as needing help now.
- **Patterns, not causes.** Nothing here shows that editing a listing gets an animal adopted sooner.
- **No donation data.** Whether people give is untested. It needs a real trial.
- **The estimate reads only the first photo.** Listing photos from 2019 may differ from what phones take today.
- **Rare breeds.** The site warns when a main breed has fewer than 30 past listings.
""")

code("""
print(f"Finished in {(time.time() - START) / 60:.1f} minutes")
""")

notebook = new_notebook(cells=cells, metadata={
    "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
    "language_info": {"name": "python"},
})
path = SRC.parent / "notebooks" / "tails-win.ipynb"
path.parent.mkdir(exist_ok=True)
nbformat.validate(notebook)
nbformat.write(notebook, path)
print(f"{path.name}: {len(cells)} cells")
