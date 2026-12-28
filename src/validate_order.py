"""Tests the order donors see: by the pet itself and how long it has already waited.

A better listing must not cost a pet its place, so the parts a rescuer can improve are held at typical values.
A pet that has already waited is more likely to wait long, because the quick adoptions are over by then.
Same folds and settings as src/backtest_funding.py, so every pet is ranked by a model that never saw its rescuer.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold

from backtest_funding import groups_by_score, hit_rate, predict_age_rule, weighted_hit_rate
from train_baseline import find_train_csv, fit_lightgbm, make_features

LISTING = ["PhotoAmt", "VideoAmt", "DescriptionLength", "HasName", "Fee"]
# AdoptionSpeed only says: adopted on day 0, within 7 days, within 30, within 90, or still waiting after 100.
DAYS = {0: 0, 1: 7, 2: 30, 3: 90}
SEEN_AFTER = [0, 7, 30]  # the days on which the test looks at a pet that is still waiting


def typical_listing(x):
    """What a normal listing has: the median number of photos and so on, and a name."""
    return {c: 1 if c == "HasName" else int(x[c].median()) for c in LISTING}


def quick_left(speed):
    """Of the pets adopted in the end, the share still waiting after each number of days."""
    adopted = speed[speed < 4]
    return [[0, 1.0], [1, float((adopted > 0).mean())]] + [
        [days, float((adopted > kind).mean())] for kind, days in DAYS.items() if days
    ]


def after_waiting(p, waited, left):
    """The chance of a wait over 100 days, for a pet that has already waited this long."""
    share = np.interp(waited, *zip(*left))
    return p / (p + (1 - p) * share)


def main():
    df = pd.read_csv(find_train_csv("data"))
    x, speed = make_features(df), df["AdoptionSpeed"].to_numpy()
    y = (speed == 4).astype(int)
    waited = np.array(SEEN_AFTER)
    p = {name: np.zeros(len(y)) for name in ("whole listing", "the pet itself", "age rule")}
    with_wait = np.zeros((len(y), len(waited)))
    for train, valid in StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42).split(x, y, groups=df["RescuerID"]):
        model = fit_lightgbm(x.iloc[train], y[train])
        rows = x.iloc[valid]
        same = rows.assign(**typical_listing(x.iloc[train])).astype(rows.dtypes.to_dict())
        p["whole listing"][valid] = model.predict_proba(rows)[:, 1]
        p["the pet itself"][valid] = model.predict_proba(same)[:, 1]
        p["age rule"][valid] = predict_age_rule(x.iloc[train], y[train], rows)
        left = quick_left(speed[train])
        with_wait[valid] = after_waiting(p["the pet itself"][valid][:, None], waited, left)

    print("New listings, nobody has waited yet")
    print(pd.DataFrame({name: {"ROC AUC": roc_auc_score(y, q), "top 10%": hit_rate(y, q, 0.1), "top 20%": hit_rate(y, q, 0.2)}
                        for name, q in p.items()}).T.round(3).to_string())
    rescuer = pd.factorize(df["RescuerID"])[0]
    people, rng = rescuer.max() + 1, np.random.default_rng(42)
    ranked = {name: groups_by_score(y, q) for name, q in p.items()}
    gains = {"age rule": [], "whole listing": []}
    for _ in range(1000):
        weight = np.bincount(rng.integers(people, size=people), minlength=people)[rescuer]
        rate = {name: weighted_hit_rate(r, weight, 0.1) for name, r in ranked.items()}
        for other in gains:
            gains[other].append(rate["the pet itself"] - rate[other])
    for other, values in gains.items():
        low, high = np.percentile(values, [2.5, 97.5])
        print(f"The pet itself minus {other}, top 10%: 95% interval {low:+.3f} to {high:+.3f}")

    # A shelter on one day: every pet is seen on day 0, day 7 or day 30, if it is still there.
    print("\nPets that are still waiting, predicted and real share that waits over 100 days")
    still = np.array([[True, s > 1, s > 2] for s in speed])
    for i, days in enumerate(waited):
        here = still[:, i]
        print(f"after {days:2d} days: {here.sum():6,} pets, predicted {with_wait[here, i].mean():.3f}, real {y[here].mean():.3f}, "
              f"without the wait {p['the pet itself'][here].mean():.3f}")
    day = np.random.default_rng(7).integers(len(waited), size=len(y))
    row = np.arange(len(y))
    here = still[row, day]
    mixed = {"the pet itself": p["the pet itself"], "and its wait": with_wait[row, day], "only the wait": waited[day].astype(float)}
    print(f"\nA mixed shelter of {here.sum():,} pets, {y[here].mean():.1%} wait over 100 days")
    result = {name: {"ROC AUC": roc_auc_score(y[here], q[here]), "top 10%": hit_rate(y[here], q[here], 0.1),
                     "top 20%": hit_rate(y[here], q[here], 0.2)} for name, q in mixed.items()}
    print(pd.DataFrame(result).T.round(3).to_string())
    Path("outputs").mkdir(exist_ok=True)
    Path("outputs/order.json").write_text(json.dumps({"typical": typical_listing(x), "left": quick_left(speed)}))
    print("\ntypical listing", typical_listing(x), "\nadopted pets still waiting", quick_left(speed))


if __name__ == "__main__":
    main()
