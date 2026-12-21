"""Does looking at the first photo improve the long-wait model? Uses photo_embeddings.npz.

Each photo model is reduced to one number, a "photo score", by ridge regression. For training
rows that score comes from an inner split by rescuer, so LightGBM never sees a score that was
fitted on the same animal. The outer folds are the ones used for the published model.

Pass mark, set before any result was seen: ROC AUC up by at least 0.01 with the 95% interval
above zero, no loss in the funding test, and a model of about 25 MB or less.
"""

import argparse
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold, StratifiedGroupKFold

from backtest_funding import groups_by_score, hit_rate, weighted_hit_rate
from photo_score import ALPHAS, ridge_path, weighted_auc
from train_baseline import find_train_csv, make_features, predict_lightgbm

BACKBONES = ["mobilenet", "effnet", "dinov2", "clip"]


def photo_score(photo, has, y, groups, train, valid):
    """Out-of-fold score for training rows, and a score for validation rows. No photo gets the average."""
    rows, inner = train[has[train]], np.zeros((len(y), len(ALPHAS)))
    for a, b in GroupKFold(5).split(rows, groups=groups[rows]):
        inner[rows[b]] = ridge_path(photo[rows[a]], y[rows[a]], photo[rows[b]])
    best = int(np.argmax([roc_auc_score(y[rows], inner[rows, k]) for k in range(len(ALPHAS))]))
    score = np.full(len(y), y[rows].mean())
    score[rows] = inner[rows, best]
    seen = valid[has[valid]]
    score[seen] = ridge_path(photo[rows], y[rows], photo[seen])[:, best]
    return score


def run_fold(job):
    path, data, train, valid = job
    df = pd.read_csv(find_train_csv(data))
    x, y, groups = make_features(df), (df["AdoptionSpeed"] == 4).astype(int).to_numpy(), df["RescuerID"].to_numpy()
    saved = np.load(path)
    at = pd.Series(range(len(df)), index=df["PetID"])[saved["ids"]].to_numpy()
    has = np.zeros(len(df), dtype=bool)
    has[at] = True

    def fill(values, blank):
        out = np.full((len(df), values.shape[1]), blank, dtype=np.float32)
        out[at] = values
        return out

    def fit(extra):
        both = pd.concat([x, pd.DataFrame(extra, index=x.index)], axis=1)
        return predict_lightgbm(both.iloc[train], y[train], both.iloc[valid])

    stats = {f"stat{i}": c for i, c in enumerate(fill(saved["stats"], np.nan).T)}
    scores = {b: photo_score(fill(saved[b], 0), has, y, groups, train, valid) for b in BACKBONES}
    out = {"current model": fit({}), "+ simple photo statistics": fit(stats)}
    for b, s in scores.items():
        out[f"{b} photo score alone"] = s[valid]
        out[f"+ {b}"] = fit({"PhotoScore": s})
    out["+ mobilenet + statistics"] = fit({"PhotoScore": scores["mobilenet"], **stats})
    return valid, out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("embeddings")
    parser.add_argument("--data", default="data")
    args = parser.parse_args()
    df = pd.read_csv(find_train_csv(args.data))
    y = (df["AdoptionSpeed"] == 4).astype(int).to_numpy()
    folds = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42).split(df, y, groups=df["RescuerID"])
    preds = {}
    with ProcessPoolExecutor(3) as pool:
        for valid, out in pool.map(run_fold, [(args.embeddings, args.data, t, v) for t, v in folds]):
            for name, p in out.items():
                preds.setdefault(name, np.zeros(len(y)))[valid] = p

    ranked = {m: groups_by_score(y, p) for m, p in preds.items()}
    ones = np.ones(len(y), dtype=int)
    assert all(np.isclose(weighted_auc(r, ones), roc_auc_score(y, preds[m])) for m, r in ranked.items())
    owner = pd.factorize(df["RescuerID"])[0]
    n, rng, boot = owner.max() + 1, np.random.default_rng(42), {m: [] for m in preds}
    for _ in range(1000):
        weight = np.bincount(rng.integers(n, size=n), minlength=n)[owner]
        for m, r in ranked.items():
            boot[m].append((weighted_auc(r, weight), weighted_hit_rate(r, weight, 0.1)))
    boot = {m: np.array(v) for m, v in boot.items()}
    rows = []
    for m, p in preds.items():
        (la, lh), (ha, hh) = np.percentile(boot[m] - boot["current model"], [2.5, 97.5], axis=0)
        rows.append({"model": m, "auc": roc_auc_score(y, p), "auc change": roc_auc_score(y, p) - roc_auc_score(y, preds["current model"]),
                     "low": la, "high": ha, "top 10%": hit_rate(y, p, 0.1), "top10 low": lh, "top10 high": hh, "top 20%": hit_rate(y, p, 0.2)})
    table = pd.DataFrame(rows).set_index("model").round(4)
    print(table.to_string())
    Path("outputs").mkdir(exist_ok=True)
    table.to_csv("outputs/photo_comparison.csv")


if __name__ == "__main__":
    sys.exit(main())
