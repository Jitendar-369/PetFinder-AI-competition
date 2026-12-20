"""Train on all profiles and write the trees to web/model.json for web/model.js."""

import json
from pathlib import Path

import numpy as np
import pandas as pd

from train_baseline import CATEGORICAL, NUMERIC, find_train_csv, fit_lightgbm, make_features


def compact(node):
    if "leaf_value" in node:
        return node["leaf_value"]
    out = {"f": node["split_feature"], "l": compact(node["left_child"]), "r": compact(node["right_child"])}
    if node["decision_type"] == "==":
        out["in"] = [int(v) for v in str(node["threshold"]).split("||")]
    else:
        out["le"] = node["threshold"]
    return out


def main():
    df = pd.read_csv(find_train_csv("data"))
    x = make_features(df)
    y = (df["AdoptionSpeed"] == 4).astype(int).to_numpy()
    model = fit_lightgbm(x, y)
    dump = model.booster_.dump_model()

    web = Path("web")
    web.mkdir(exist_ok=True)
    payload = {
        "features": CATEGORICAL + NUMERIC,
        "trees": [compact(t["tree_structure"]) for t in dump["tree_info"]],
    }
    (web / "model.json").write_text(json.dumps(payload, separators=(",", ":")))

    # Reference predictions for the parity test. They contain competition data: keep out of Git.
    out = Path("outputs")
    out.mkdir(exist_ok=True)
    rows = x.to_numpy().tolist()
    reference = {
        "rows": rows,
        "expected": np.asarray(model.predict_proba(x)[:, 1]).tolist(),
        "names": df["Name"].fillna("").tolist(),
        "descriptions": df["Description"].fillna("").tolist(),
    }
    (out / "parity.json").write_text(json.dumps(reference))
    print(f"trees={len(payload['trees'])} model_kb={(web / 'model.json').stat().st_size / 1024:.0f}")


if __name__ == "__main__":
    main()
