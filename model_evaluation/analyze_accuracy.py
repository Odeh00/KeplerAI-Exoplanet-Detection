"""
Why isn't the accuracy higher? Three checks on the trained MLP, saved for the website.

  1. How many test errors involve the CANDIDATE class (an undecided label).
  2. A binary model on the clear question only: FALSE POSITIVE vs CONFIRMED
     (same split, same recipe as train_mlp.py, 3 seeds).
  3. Accuracy by signal-to-noise ratio (koi_model_snr quartiles): does noise hurt?

Run after train_mlp.py:   python model_evaluation/analyze_accuracy.py
Writes model_outputs/accuracy_analysis.json and web/data/accuracy_analysis.js
"""
import json
import os
import sys
import warnings

import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score


warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # project folder (this file is in model_evaluation/)
sys.path.insert(0, HERE)
from train_mlp import predict_proba, train_one  # noqa: E402


def main():
    d = np.load(os.path.join(HERE, "preprocessing_outputs", "processed_kepler_data.npz"))
    with open(os.path.join(HERE, "model_outputs", "metrics.json")) as f:
        metrics = json.load(f)
    with open(os.path.join(HERE, "web", "data", "model_results.js"), encoding="utf-8") as f:
        preds = json.loads(f.read().split("=", 1)[1].strip().rstrip(";"))["predictions"]

    # 1) errors involving CANDIDATE
    cm = np.array(metrics["test"]["confusion"])
    total_err = int(cm.sum() - np.trace(cm))
    cand_err = int(cm[2].sum() - cm[2, 2] + cm[:, 2].sum() - cm[2, 2])
    fp_conf_err = int(cm[0, 1] + cm[1, 0])

    # 2) binary model: FALSE POSITIVE (0) vs CONFIRMED (1)
    keep = lambda y: y != 2
    Xtr, ytr = d["X_train"][keep(d["y_train"])], d["y_train"][keep(d["y_train"])]
    Xva, yva = d["X_val"][keep(d["y_val"])], d["y_val"][keep(d["y_val"])]
    Xte, yte = d["X_test"][keep(d["y_test"])], d["y_test"][keep(d["y_test"])]
    w = [len(ytr) / (2 * (ytr == 0).sum()), len(ytr) / (2 * (ytr == 1).sum()), 1.0]
    runs = []
    for seed in range(3):
        model, _ = train_one(Xtr, ytr, Xva, yva, w, seed, epochs=200, patience=25, lr=1e-3, batch=128)
        p = predict_proba(model, Xte)[:, :2]
        p = p / p.sum(1, keepdims=True)
        pred = p.argmax(1)
        runs.append([accuracy_score(yte, pred), f1_score(yte, pred, average="macro"), roc_auc_score(yte, p[:, 1])])
        print(f"binary seed {seed}: acc {runs[-1][0]:.4f}  F1 {runs[-1][1]:.4f}  AUC {runs[-1][2]:.4f}")
    r = np.array(runs)

    # 3) accuracy by signal-to-noise quartile (3-class model, test split)
    raw = pd.read_csv(os.path.join(HERE, "data", "cumulative.csv")).set_index("kepoi_name")
    koi = d["koi"][d["test_idx"]]
    t = pd.DataFrame({"y": d["y_test"], "pred": [int(np.argmax(preds[k])) for k in koi],
                      "snr": raw.loc[koi, "koi_model_snr"].values}).dropna()
    t["q"] = pd.qcut(t["snr"], 4)
    snr = []
    for q, x in t.groupby("q", observed=True):
        nc = x[x.y != 2]
        snr.append({"lo": round(float(max(q.left, 0)), 1), "hi": round(float(q.right), 1), "n": int(len(x)),
                    "acc": round(float((x.y == x.pred).mean()), 4),
                    "accNoCand": round(float((nc.y == nc.pred).mean()), 4),
                    "candShare": round(float((x.y == 2).mean()), 4)})

    out = {
        "errors": {"total": total_err, "candidate": cand_err, "fpConf": fp_conf_err},
        "binary": {"acc": round(float(r[:, 0].mean()), 4), "accStd": round(float(r[:, 0].std()), 4),
                   "f1": round(float(r[:, 1].mean()), 4), "auc": round(float(r[:, 2].mean()), 4), "seeds": len(runs)},
        "snr": snr,
    }
    with open(os.path.join(HERE, "model_outputs", "accuracy_analysis.json"), "w") as f:
        json.dump(out, f, indent=2)
    with open(os.path.join(HERE, "web", "data", "accuracy_analysis.js"), "w", encoding="utf-8") as f:
        f.write("window.ACC_ANALYSIS = " + json.dumps(out, separators=(",", ":")) + ";\n")
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
