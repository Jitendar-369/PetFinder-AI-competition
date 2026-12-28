"""If donations go to the listings ranked first, how many reach animals that really waited?

Every ranking is made on rescuers the method never saw. The simple rules are what a
shelter could do without a model.
"""

from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedGroupKFold

from train_baseline import find_train_csv, make_features, predict_lightgbm, predict_logistic

SHARES = (0.1, 0.2)
AGE_EDGES = [-1, 1, 2, 3, 6, 12, 24, 48, 1000]


def predict_age_rule(x_train, y_train, x_valid):
    """Past long-wait rate of the animal's age group."""
    groups = pd.cut(x_train["Age"], AGE_EDGES, labels=False)
    rates = pd.Series(y_train).groupby(groups.to_numpy()).mean()
    return pd.cut(x_valid["Age"], AGE_EDGES, labels=False).map(rates).fillna(y_train.mean()).to_numpy()


def hit_rate(y, p, share):
    """Share of the listings ranked first that waited over 100 days. Ties at the cut count as their average."""
    k = int(len(y) * share)
    cut = np.partition(p, len(p) - k)[len(p) - k]
    above, tied = p > cut, p == cut
    return (y[above].sum() + (k - above.sum()) * y[tied].mean()) / k


def groups_by_score(y, p):
    order = np.argsort(-p, kind="stable")
    starts = np.flatnonzero(np.r_[True, np.diff(p[order]) != 0])
    return order, starts, y[order]


def weighted_hit_rate(ranked, weight, share):
    """The same measure as hit_rate, with a count for each listing."""
    order, starts, y_sorted = ranked
    w = weight[order]
    size, hits = np.add.reduceat(w, starts), np.add.reduceat(w * y_sorted, starts)
    k = int(w.sum() * share)
    before = np.r_[0, np.cumsum(size)[:-1]]
    taken = np.clip(k - before, 0, size)
    return (hits * taken / np.maximum(size, 1)).sum() / k


def main():
    df = pd.read_csv(find_train_csv("data"))
    x, y = make_features(df), (df["AdoptionSpeed"] == 4).astype(int).to_numpy()
    methods = {"age rule": predict_age_rule, "logistic regression": predict_logistic, "LightGBM": predict_lightgbm}
    preds = {"no ranking": np.zeros(len(y)), "oldest first": x["Age"].to_numpy(dtype=float),
             **{m: np.zeros(len(y)) for m in methods}}
    folds = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42).split(x, y, groups=df["RescuerID"])
    for train, valid in folds:
        for name, predict in methods.items():
            preds[name][valid] = predict(x.iloc[train], y[train], x.iloc[valid])

    table = pd.DataFrame({f"top {s:.0%}": {m: hit_rate(y, p, s) for m, p in preds.items()} for s in SHARES})
    print(table.round(3).to_string(), flush=True)
    ones = np.ones(len(y), dtype=int)
    for m, p in preds.items():
        for s in SHARES:
            assert np.isclose(weighted_hit_rate(groups_by_score(y, p), ones, s), hit_rate(y, p, s)), (m, s)

    # Resample whole rescuers: each listing counts as often as its rescuer is drawn.
    rescuer = pd.factorize(df["RescuerID"])[0]
    rng = np.random.default_rng(42)
    ranked = {m: groups_by_score(y, preds[m]) for m in ("LightGBM", "age rule", "logistic regression")}
    gains = {(b, s): [] for b in ("age rule", "logistic regression") for s in SHARES}
    for _ in range(1000):
        weight = np.bincount(rng.integers(rescuer.max() + 1, size=rescuer.max() + 1), minlength=rescuer.max() + 1)[rescuer]
        rate = {(m, s): weighted_hit_rate(r, weight, s) for m, r in ranked.items() for s in SHARES}
        for b, s in gains:
            gains[b, s].append(rate["LightGBM", s] - rate[b, s])
    for (b, s), values in gains.items():
        low, high = np.percentile(values, [2.5, 97.5])
        print(f"LightGBM minus {b}, top {s:.0%}: 95% interval {low:+.3f} to {high:+.3f}")
    Path("outputs").mkdir(exist_ok=True)
    table.to_csv("outputs/funding_backtest.csv")


if __name__ == "__main__":
    main()
