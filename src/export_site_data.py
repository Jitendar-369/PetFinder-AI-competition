"""Write web/site-data.json: form labels, risk bands, the past rates behind the checklist, and what the order needs.

Only labels and aggregates are written, never individual listings.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedGroupKFold

from train_baseline import find_train_csv, make_features, predict_lightgbm
from validate_order import quick_left, typical_listing

AGE_EDGES = [-1, 3, 12, np.inf]
AGE_KEYS = ["0-3", "4-12", "13+"]
FEW_LISTINGS = 30


def rates(x, y, column, edges, keys):
    age = pd.cut(x["Age"], AGE_EDGES, labels=AGE_KEYS)
    group = pd.cut(x[column], edges, labels=keys)
    table = pd.DataFrame({"age": age, "group": group, "y": y}).groupby(["age", "group"], observed=False)["y"]
    mean = table.mean()
    return {a: {k: round(float(mean[(a, k)]), 3) for k in keys} for a in AGE_KEYS}


def main():
    train_csv = find_train_csv("data")
    labels = train_csv.parent.parent
    df = pd.read_csv(train_csv)
    x = make_features(df)
    y = (df["AdoptionSpeed"] == 4).astype(int).to_numpy()

    preds = np.zeros(len(df))
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)
    for train_idx, valid_idx in splitter.split(x, y, groups=df["RescuerID"]):
        preds[valid_idx] = predict_lightgbm(x.iloc[train_idx], y[train_idx], x.iloc[valid_idx])

    counts = x["Breed1"].value_counts()
    breeds = pd.read_csv(labels / "BreedLabels.csv").sort_values("BreedName")
    states = pd.read_csv(labels / "StateLabels.csv")
    colors = pd.read_csv(labels / "ColorLabels.csv")

    payload = {
        "average": round(float(y.mean()), 3),
        # 40th and 80th percentiles of held-out predictions.
        "bands": [round(float(q), 3) for q in np.quantile(preds, [0.4, 0.8])],
        "breeds": [
            {"id": int(b.BreedID), "type": int(b.Type), "name": b.BreedName,
             "n": int(counts.get(b.BreedID, 0)), "few": bool(counts.get(b.BreedID, 0) < FEW_LISTINGS)}
            for b in breeds.itertuples()
        ],
        "states": [{"id": int(s.StateID), "name": s.StateName} for s in states.itertuples()],
        "colors": [{"id": int(c.ColorID), "name": c.ColorName} for c in colors.itertuples()],
        "rates": {
            "photos": rates(x, y, "PhotoAmt", [-1, 0, 1, 2, 4, np.inf], ["0", "1", "2", "3-4", "5+"]),
            "description": rates(x, y, "DescriptionLength", [-1, 50, 150, 400, np.inf],
                                 ["0-50", "51-150", "151-400", "401+"]),
            "name": rates(x, y, "HasName", [-1, 0, 1], ["no", "yes"]),
        },
        # For the order donors see, tested in validate_order.py.
        "order": {
            "typical": typical_listing(x),
            "left": [[days, round(share, 4)] for days, share in quick_left(df["AdoptionSpeed"].to_numpy())],
        },
    }
    path = Path("web") / "site-data.json"
    path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"bands={payload['bands']} average={payload['average']} kb={path.stat().st_size / 1024:.0f}")


if __name__ == "__main__":
    main()
