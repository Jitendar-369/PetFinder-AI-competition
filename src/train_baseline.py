"""Baseline long-wait model on the Adoption Prediction tabular data.

Target: AdoptionSpeed == 4 (not adopted after 100 days).
Folds are grouped by rescuer so one rescuer never appears in both train and validation.
"""

import argparse
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, log_loss, roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

CATEGORICAL = [
    "Type", "Breed1", "Breed2", "Gender", "Color1", "Color2", "Color3",
    "MaturitySize", "FurLength", "Vaccinated", "Dewormed", "Sterilized", "Health", "State",
]
NUMERIC = ["Age", "Quantity", "Fee", "PhotoAmt", "VideoAmt", "DescriptionLength", "HasName"]


def make_features(df):
    out = df.copy()
    out["DescriptionLength"] = out["Description"].fillna("").str.len()
    name = out["Name"].fillna("").str.strip().str.lower()
    out["HasName"] = (~name.isin(["", "no name", "no name yet"])).astype(int)
    return out[CATEGORICAL + NUMERIC]


def predict_base_rate(x_train, y_train, x_valid):
    return np.full(len(x_valid), y_train.mean())


def predict_logistic(x_train, y_train, x_valid):
    model = make_pipeline(
        ColumnTransformer([
            ("cat", OneHotEncoder(handle_unknown="ignore", min_frequency=20), CATEGORICAL),
            ("num", StandardScaler(), NUMERIC),
        ]),
        LogisticRegression(max_iter=2000),
    )
    model.fit(x_train, y_train)
    return model.predict_proba(x_valid)[:, 1]


def fit_lightgbm(x_train, y_train):
    # Fixed settings on purpose: tuning on these folds would make the scores optimistic.
    model = lgb.LGBMClassifier(
        n_estimators=300, learning_rate=0.02, num_leaves=15, min_child_samples=50,
        subsample=0.8, subsample_freq=1, colsample_bytree=0.8, reg_lambda=1.0,
        random_state=42, verbose=-1,
    )
    # Raw integer codes (no pandas categories) so the browser can use the trees as they are.
    model.fit(x_train, y_train, categorical_feature=CATEGORICAL)
    return model


def predict_lightgbm(x_train, y_train, x_valid):
    return fit_lightgbm(x_train, y_train).predict_proba(x_valid)[:, 1]


MODELS = {
    "base_rate": predict_base_rate,
    "logistic": predict_logistic,
    "lightgbm": predict_lightgbm,
}


def score(y, p):
    return {
        "roc_auc": float(roc_auc_score(y, p)),
        "avg_precision": float(average_precision_score(y, p)),
        "log_loss": float(log_loss(y, p)),
        "brier": float(brier_score_loss(y, p)),
    }


def evaluate(df, folds=5):
    x = make_features(df)
    y = (df["AdoptionSpeed"] == 4).astype(int).to_numpy()
    splitter = StratifiedGroupKFold(n_splits=folds, shuffle=True, random_state=42)
    preds = {name: np.zeros(len(df)) for name in MODELS}
    for train_idx, valid_idx in splitter.split(x, y, groups=df["RescuerID"]):
        for name, fit_predict in MODELS.items():
            preds[name][valid_idx] = fit_predict(x.iloc[train_idx], y[train_idx], x.iloc[valid_idx])
    return y, preds


def error_analysis(df, y, p):
    frame = pd.DataFrame({
        "species": df["Type"].map({1: "dog", 2: "cat"}).to_numpy(),
        "age_group": pd.cut(df["Age"], [-1, 3, 12, 36, np.inf],
                            labels=["0-3m", "4-12m", "1-3y", "3y+"]).to_numpy(),
        "y": y,
        "p": p,
    })
    rows = []
    for column in ["species", "age_group"]:
        for value, group in frame.groupby(column, observed=True):
            rows.append({
                "slice": f"{column}={value}",
                "n": len(group),
                "actual_rate": group["y"].mean(),
                "predicted_rate": group["p"].mean(),
                "roc_auc": roc_auc_score(group["y"], group["p"]) if group["y"].nunique() > 1 else np.nan,
            })
    return pd.DataFrame(rows)


def find_train_csv(root):
    for path in sorted(Path(root).rglob("train.csv")):
        if "AdoptionSpeed" in pd.read_csv(path, nrows=0).columns:
            return path
    raise SystemExit(f"No Adoption Prediction train.csv found under {root}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", default="data", help="folder holding the downloaded data")
    parser.add_argument("--out", default="outputs", help="folder for results")
    args = parser.parse_args()

    df = pd.read_csv(find_train_csv(args.data))
    y, preds = evaluate(df)
    results = {name: score(y, p) for name, p in preds.items()}
    slices = error_analysis(df, y, preds["lightgbm"])

    out = Path(args.out)
    out.mkdir(exist_ok=True)
    (out / "baseline_scores.json").write_text(json.dumps(results, indent=2))
    slices.to_csv(out / "error_by_slice.csv", index=False)

    print(f"rows={len(df)} long_wait_rate={y.mean():.3f}")
    print(pd.DataFrame(results).T.round(4).to_string())
    print()
    print(slices.round(3).to_string(index=False))


if __name__ == "__main__":
    main()
