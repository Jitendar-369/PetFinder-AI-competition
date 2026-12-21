"""Long-wait model with a photo score, for listings whose first photo is available.

The compressed DINOv2 model (src/export_photo_model.py) describes each photo with 384 numbers, computed
by the browser's own engine (src/score_photos.mjs). Ridge regression turns them into one photo score.
Scores for training rows come from an inner split by rescuer, so the trees never see a score that
was fitted on the same animal. Listings without a photo keep the model in web/model.json.

    python src/photo_score.py             # test on unseen rescuers
    python src/photo_score.py --export    # write web/photo-trees.json
"""

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold, StratifiedGroupKFold

from backtest_funding import groups_by_score, hit_rate, weighted_hit_rate
from train_baseline import CATEGORICAL, NUMERIC, find_train_csv, fit_lightgbm, make_features, predict_lightgbm

ALPHAS = [30, 100, 300, 1000, 3000, 10000, 30000]


def ridge_path(x_train, y_train, x_valid):
    """Predictions for every alpha, one column each."""
    mean, std = x_train.mean(0), x_train.std(0) + 1e-6
    a, b = (x_train - mean) / std, (x_valid - mean) / std
    values, vectors = np.linalg.eigh(a.T @ a)
    target = vectors.T @ (a.T @ (y_train - y_train.mean()))
    return np.column_stack([b @ (vectors @ (target / (values + alpha))) for alpha in ALPHAS]) + y_train.mean()


def tidy(score):
    """Three decimals, because that is what a sponsor link carries."""
    return np.round(np.clip(score, 0, 1), 3)


def fit_photo_score(photo, y, groups):
    """Out-of-fold scores for these rows, and the chosen strength."""
    inner = np.zeros((len(y), len(ALPHAS)))
    for a, b in GroupKFold(5).split(photo, groups=groups):
        inner[b] = ridge_path(photo[a], y[a], photo[b])
    best = int(np.argmax([roc_auc_score(y, inner[:, k]) for k in range(len(ALPHAS))]))
    return tidy(inner[:, best]), best


def load(path, column, data="data"):
    df = pd.read_csv(find_train_csv(data))
    if str(path).endswith(".f32"):  # written by score_photos.mjs
        ids = json.loads(Path(path).with_name("photo_ids.json").read_text())
        values = np.fromfile(path, dtype="<f4").reshape(len(ids), -1)
    else:
        saved = np.load(path)
        ids, values = saved["ids"], saved[column]
    at = pd.Series(range(len(df)), index=df["PetID"])[ids].to_numpy()
    photo = np.zeros((len(df), values.shape[1]), dtype=np.float64)
    photo[at] = values
    has = np.zeros(len(df), dtype=bool)
    has[at] = True
    return df, photo, has


def run_fold(job):
    path, column, train, valid = job
    df, photo, has = load(path, column)
    x, y, groups = make_features(df), (df["AdoptionSpeed"] == 4).astype(int).to_numpy(), df["RescuerID"].to_numpy()
    current = predict_lightgbm(x.iloc[train], y[train], x.iloc[valid])
    rows, seen = train[has[train]], valid[has[valid]]
    score, best = fit_photo_score(photo[rows], y[rows], groups[rows])
    model = fit_lightgbm(x.iloc[rows].assign(PhotoScore=score), y[rows])
    fresh = tidy(ridge_path(photo[rows], y[rows], photo[seen])[:, best])
    both = current.copy()
    both[has[valid]] = model.predict_proba(x.iloc[seen].assign(PhotoScore=fresh))[:, 1]
    return valid, current, both


def weighted_auc(ranked, weight):
    order, starts, y_sorted = ranked
    w = weight[order]
    pos, neg = np.add.reduceat(w * y_sorted, starts), np.add.reduceat(w * (1 - y_sorted), starts)
    below = neg.sum() - np.cumsum(neg)
    return (pos * (below + neg / 2)).sum() / (pos.sum() * neg.sum())


def test(path, column):
    df, _, has = load(path, column)
    y = (df["AdoptionSpeed"] == 4).astype(int).to_numpy()
    folds = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42).split(df, y, groups=df["RescuerID"])
    current, both = np.zeros(len(y)), np.zeros(len(y))
    with ProcessPoolExecutor(3) as pool:
        for valid, a, b in pool.map(run_fold, [(path, column, t, v) for t, v in folds]):
            current[valid], both[valid] = a, b
    ranked = [groups_by_score(y, p) for p in (current, both)]
    owner = pd.factorize(df["RescuerID"])[0]
    n, rng, change, level = owner.max() + 1, np.random.default_rng(42), [], []
    for _ in range(1000):
        weight = np.bincount(rng.integers(n, size=n), minlength=n)[owner]
        a, b = ([weighted_auc(r, weight), weighted_hit_rate(r, weight, 0.1)] for r in ranked)
        change.append(np.subtract(b, a))
        level.append(b[0])
    low, high = np.percentile(change, [2.5, 97.5], axis=0)
    print(f"{column}: ROC AUC {roc_auc_score(y, current):.3f} -> {roc_auc_score(y, both):.3f} "
          f"(95% interval {np.percentile(level, 2.5):.3f} to {np.percentile(level, 97.5):.3f}), change {low[0]:+.3f} to {high[0]:+.3f}")
    print(f"  top tenth funded that waited: {hit_rate(y, current, 0.1):.1%} -> {hit_rate(y, both, 0.1):.1%}, change {low[1]:+.3f} to {high[1]:+.3f}")
    tenth = pd.qcut(both[has], 10, labels=False)
    table = pd.DataFrame({"predicted": both[has], "actual": y[has]}).groupby(tenth).mean()
    print(f"  largest calibration gap by tenth: {(table['predicted'] - table['actual']).abs().max():.3f}")


def export(path, column):
    from export_model import compact

    df, photo, has = load(path, column)
    x, y = make_features(df).loc[has], (df["AdoptionSpeed"] == 4).astype(int).to_numpy()[has]
    photo = photo[has]
    score, best = fit_photo_score(photo, y, df["RescuerID"].to_numpy()[has])
    x = x.assign(PhotoScore=score)
    model = fit_lightgbm(x, y)
    # The ridge as plain weights on the raw photo features.
    zero, one = np.zeros((1, photo.shape[1])), np.eye(photo.shape[1])
    base = float(ridge_path(photo, y, zero)[0, best])
    weights = ridge_path(photo, y, one)[:, best] - base
    payload = {"features": CATEGORICAL + NUMERIC + ["PhotoScore"],
               "photo": {"base": base, "weights": [float(f"{w:.8g}") for w in weights]},
               "trees": [compact(t["tree_structure"]) for t in model.booster_.dump_model()["tree_info"]]}
    Path("web/photo-trees.json").write_text(json.dumps(payload, separators=(",", ":")))
    # Competition data: for the parity test only, never in Git.
    Path("outputs/photo_parity.json").write_text(json.dumps({
        "rows": x.to_numpy().tolist(), "expected": model.predict_proba(x)[:, 1].tolist(),
        "photo_features": photo[:300].tolist(), "photo_scores": tidy(ridge_path(photo, y, photo[:300])[:, best]).tolist()}))
    print(f"web/photo-trees.json {Path('web/photo-trees.json').stat().st_size / 1024:.0f} KB")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--features", default="outputs/photo_features.f32")
    parser.add_argument("--column", default="dinov2_small")
    parser.add_argument("--export", action="store_true")
    args = parser.parse_args()
    (export if args.export else test)(args.features, args.column)


if __name__ == "__main__":
    main()
