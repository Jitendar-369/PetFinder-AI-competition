"""Calibration, permutation importance and triage value of the long-wait model (held-out folds)."""

from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold

from train_baseline import CATEGORICAL, NUMERIC, find_train_csv, fit_lightgbm, make_features


def main():
    df = pd.read_csv(find_train_csv("data"))
    x = make_features(df)
    y = (df["AdoptionSpeed"] == 4).astype(int).to_numpy()
    rng = np.random.default_rng(42)
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)

    preds = np.zeros(len(df))
    drops = {column: [] for column in CATEGORICAL + NUMERIC}
    for train_idx, valid_idx in splitter.split(x, y, groups=df["RescuerID"]):
        model = fit_lightgbm(x.iloc[train_idx], y[train_idx])
        x_valid, y_valid = x.iloc[valid_idx], y[valid_idx]
        preds[valid_idx] = model.predict_proba(x_valid)[:, 1]
        base = roc_auc_score(y_valid, preds[valid_idx])
        for column in drops:
            shuffled = x_valid.copy()
            shuffled[column] = rng.permutation(shuffled[column].to_numpy())
            drops[column].append(base - roc_auc_score(y_valid, model.predict_proba(shuffled)[:, 1]))

    importance = pd.Series({c: np.mean(v) for c, v in drops.items()}).sort_values(ascending=False)

    bins = pd.qcut(preds, 10, labels=False)
    calibration = pd.DataFrame({"bin": bins, "predicted": preds, "actual": y}).groupby("bin").mean()

    order = np.argsort(-preds)
    triage = []
    for share in (0.1, 0.2, 0.3):
        top = order[: int(len(y) * share)]
        triage.append({"flagged_share": share, "precision": y[top].mean(), "recall": y[top].sum() / y.sum()})
    triage = pd.DataFrame(triage)

    out = Path("outputs")
    out.mkdir(exist_ok=True)
    importance.rename("auc_drop").to_csv(out / "importance.csv")
    calibration.to_csv(out / "calibration.csv")
    triage.to_csv(out / "triage.csv", index=False)

    print("AUC drop when a column is shuffled:")
    print(importance.head(10).round(4).to_string())
    print("\nCalibration by tenth of predicted risk:")
    print(calibration.round(3).to_string())
    print("\nFlagging the highest-risk animals:")
    print(triage.round(3).to_string(index=False))


if __name__ == "__main__":
    main()
