"""
KeplerAI - Model Evaluation.

Compares the team's deep learning model (PyTorch MLP) against simple baselines,
on the SAME train / validation / test split made by preprocess.py.

Two tasks:
  * 3class : FALSE POSITIVE vs CONFIRMED vs CANDIDATE   (what the MLP was built for)
  * binary : FALSE POSITIVE vs CONFIRMED                 (what the proposal asks for:
                                                           planet vs not-planet)

Models:
  * Majority class     - always guesses the most common class (the floor)
  * Logistic Regression
  * Random Forest
  * Gradient Boosting  (HistGradientBoosting)
  * MLP (deep learning) - same recipe as train_mlp.py, needs PyTorch

Every model is fit on train only. The MLP uses validation for early stopping.
The test split is touched only once, at the end. Random models run with 5 seeds,
and results are reported as mean +/- std
(5 seeds on 3 classes, 3 on 2 classes, the same as train_mlp.py and analyze_accuracy.py).

Statistical check: a paired bootstrap over test STARS (not rows, because planets
on the same star are not independent) gives a 95% interval for
"MLP macro-F1 minus the best baseline's macro-F1".

Run (from the kepler_project folder, after preprocess.py):
    python model_evaluation/evaluate_models.py
    python model_evaluation/evaluate_models.py --seeds 3          # faster

Outputs go to model_evaluation/evaluation_outputs/:
    results_3class.csv, results_binary.csv   mean/std of every metric per model
    per_class_3class.csv                     precision/recall/F1 per class
    summary.md                               ready-to-paste tables for the report
    comparison_3class.png, comparison_binary.png
    confusion_3class.png, confusion_binary.png
    roc_binary.png
"""
import argparse
import json
import os
import sys
import time
import warnings

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, balanced_accuracy_score, confusion_matrix, f1_score,
                             precision_recall_fscore_support, roc_auc_score, roc_curve)
from sklearn.utils.class_weight import compute_class_weight

warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))   # model_evaluation/
ROOT = os.path.dirname(HERE)                        # project folder
sys.path.insert(0, ROOT)
CLASS_NAMES = ["FALSE POSITIVE", "CONFIRMED", "CANDIDATE"]

try:
    import torch
    from train_mlp import predict_proba as mlp_proba, train_one as mlp_train
    HAS_TORCH = True
except ImportError:
    HAS_TORCH = False


# ---------------------------------------------------------------- data
def load_task(d, task):
    """Return train/val/test arrays (+ test row positions) for one task."""
    out = {}
    for split in ("train", "val", "test"):
        X, y = d[f"X_{split}"], d[f"y_{split}"]
        keep = np.ones(len(y), bool) if task == "3class" else (y != 2)
        out[split] = (X[keep], y[keep], np.where(keep)[0])
    return out


# ---------------------------------------------------------------- models
def sklearn_models(seed):
    return {
        "Majority class": DummyClassifier(strategy="most_frequent"),
        "Logistic Regression": LogisticRegression(max_iter=3000, class_weight="balanced"),
        "Random Forest": RandomForestClassifier(n_estimators=400, min_samples_leaf=2, class_weight="balanced",
                                                n_jobs=-1, random_state=seed),
        "Gradient Boosting": HistGradientBoostingClassifier(max_iter=400, learning_rate=0.05,
                                                            class_weight="balanced", early_stopping=False,
                                                            random_state=seed),
    }


DETERMINISTIC = {"Majority class", "Logistic Regression"}


def fit_mlp(data, n_classes, seed, epochs, patience):
    (Xtr, ytr, _), (Xva, yva, _), (Xte, _, _) = data["train"], data["val"], data["test"]
    w = compute_class_weight("balanced", classes=np.arange(n_classes), y=ytr).tolist()
    if n_classes == 2:
        w.append(1.0)   # the network always has 3 outputs; class 2 never appears in binary training
    model, info = mlp_train(Xtr, ytr, Xva, yva, w, seed, epochs=epochs, patience=patience,
                            lr=1e-3, batch=128)
    p = mlp_proba(model, Xte)[:, :n_classes]
    return p / p.sum(1, keepdims=True), info["bestEpoch"]


# ---------------------------------------------------------------- metrics
def scores(y, proba, n_classes):
    pred = proba.argmax(1)
    if n_classes == 2:
        auc = roc_auc_score(y, proba[:, 1])
    else:
        auc = roc_auc_score(y, proba, multi_class="ovr", average="macro")
    return {"accuracy": accuracy_score(y, pred), "balanced_acc": balanced_accuracy_score(y, pred),
            "macro_f1": f1_score(y, pred, average="macro"), "roc_auc": auc}


def star_bootstrap(y, pa, pb, stars, n=2000, seed=0):
    """95% CI of macroF1(a) - macroF1(b), resampling whole stars."""
    rng = np.random.default_rng(seed)
    uniq = np.unique(stars)
    rows_of = {s: np.where(stars == s)[0] for s in uniq}
    ya, yb = pa.argmax(1), pb.argmax(1)
    diffs = np.empty(n)
    for i in range(n):
        idx = np.concatenate([rows_of[s] for s in rng.choice(uniq, len(uniq))])
        diffs[i] = f1_score(y[idx], ya[idx], average="macro") - f1_score(y[idx], yb[idx], average="macro")
    return float(np.mean(diffs)), float(np.percentile(diffs, 2.5)), float(np.percentile(diffs, 97.5))


# ---------------------------------------------------------------- plots
COLORS = {"Majority class": "#b0b0b0", "Logistic Regression": "#6b8fb8", "Random Forest": "#4f9a6a",
          "Gradient Boosting": "#c9933a", "MLP (deep learning)": "#b8505a"}


def plot_comparison(table, task, path):
    metrics = [("accuracy", "Accuracy"), ("macro_f1", "Macro F1"), ("roc_auc", "ROC AUC")]
    models = table.index.tolist()
    fig, ax = plt.subplots(figsize=(9, 4.2))
    width = 0.8 / len(models)
    x = np.arange(len(metrics))
    for i, m in enumerate(models):
        means = [table.loc[m, f"{k}_mean"] for k, _ in metrics]
        stds = [table.loc[m, f"{k}_std"] for k, _ in metrics]
        ax.bar(x + i * width - 0.4 + width / 2, means, width, yerr=stds, capsize=3,
               label=m, color=COLORS.get(m, "#888"))
    ax.set_xticks(x, [t for _, t in metrics])
    ax.set_ylim(0, 1.05)
    ax.set_ylabel("Test score (mean ± std over seeds)")
    ax.set_title(f"Model comparison on the test stars - {task}")
    ax.legend(fontsize=8, ncol=3, loc="lower center", bbox_to_anchor=(0.5, -0.32), frameon=False)
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def plot_confusions(y, probas, labels, task, path):
    models = [m for m in probas if m != "Majority class"]
    fig, axes = plt.subplots(1, len(models), figsize=(3.6 * len(models), 3.6))
    for ax, m in zip(np.atleast_1d(axes), models):
        cm = confusion_matrix(y, probas[m].argmax(1), labels=range(len(labels)), normalize="true")
        ax.imshow(cm, cmap="Blues", vmin=0, vmax=1)
        for i in range(len(labels)):
            for j in range(len(labels)):
                ax.text(j, i, f"{cm[i, j]:.2f}", ha="center", va="center",
                        color="white" if cm[i, j] > 0.5 else "black", fontsize=9)
        short = [l.replace("FALSE POSITIVE", "FALSE POS.") for l in labels]
        ax.set_xticks(range(len(labels)), short, rotation=30, ha="right", fontsize=8)
        ax.set_yticks(range(len(labels)), short, fontsize=8)
        ax.set_xlabel("Predicted")
        ax.set_title(m, fontsize=10)
    np.atleast_1d(axes)[0].set_ylabel("True (row-normalised)")
    fig.suptitle(f"Confusion matrices on the test stars - {task} (seed 0)")
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def plot_roc(y, probas, path):
    fig, ax = plt.subplots(figsize=(5, 5))
    for m, p in probas.items():
        if m == "Majority class":
            continue
        fpr, tpr, _ = roc_curve(y, p[:, 1])
        ax.plot(fpr, tpr, label=f"{m} (AUC {roc_auc_score(y, p[:, 1]):.3f})", color=COLORS.get(m), lw=1.8)
    ax.plot([0, 1], [0, 1], ls="--", color="#999", lw=1)
    ax.set_xlabel("False positive rate")
    ax.set_ylabel("True positive rate (CONFIRMED found)")
    ax.set_title("ROC - planet vs false positive (seed 0)")
    ax.legend(fontsize=8, loc="lower right")
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


# ---------------------------------------------------------------- main loop
def run_task(d, stars_all, task, args, out_dir):
    data = load_task(d, task)
    n_classes = 3 if task == "3class" else 2
    labels = CLASS_NAMES[:n_classes]
    (Xtr, ytr, _), (Xte, yte, te_pos) = data["train"], data["test"]
    stars = stars_all[d["test_idx"]][te_pos]
    print(f"\n=== {task}: train {len(ytr)}, val {len(data['val'][1])}, test {len(yte)} rows, "
          f"{len(np.unique(stars))} test stars ===")

    n_seeds = args.seeds if task == "3class" else args.binary_seeds
    runs, seed0 = [], {}
    for seed in range(n_seeds):
        for name, model in sklearn_models(seed).items():
            if name in DETERMINISTIC and seed > 0:
                continue
            t = time.time()
            model.fit(Xtr, ytr)
            p = model.predict_proba(Xte)
            runs.append({"model": name, "seed": seed, **scores(yte, p, n_classes), "seconds": time.time() - t})
            if seed == 0:
                seed0[name] = p
        if HAS_TORCH:
            t = time.time()
            p, best_epoch = fit_mlp(data, n_classes, seed, args.epochs, args.patience)
            runs.append({"model": "MLP (deep learning)", "seed": seed, **scores(yte, p, n_classes),
                         "seconds": time.time() - t})
            if seed == 0:
                seed0["MLP (deep learning)"] = p
        print(f"  seed {seed} done")

    df = pd.DataFrame(runs)
    order = list(dict.fromkeys(df["model"]))
    agg = df.groupby("model").agg(["mean", lambda v: float(np.std(v))]).drop(columns=["seed"], level=0)
    agg.columns = agg.columns.set_levels(["mean", "std"], level=1)
    agg.columns = [f"{a}_{b}" for a, b in agg.columns]
    agg = agg.loc[order].fillna(0.0)
    agg.round(4).to_csv(os.path.join(out_dir, f"results_{task}.csv"))

    per_class = []
    for m, p in seed0.items():
        pr, rc, f1, sup = precision_recall_fscore_support(yte, p.argmax(1), labels=range(n_classes),
                                                          zero_division=0)
        for i, c in enumerate(labels):
            per_class.append({"model": m, "class": c, "precision": pr[i], "recall": rc[i], "f1": f1[i],
                              "support": int(sup[i])})
    pd.DataFrame(per_class).round(4).to_csv(os.path.join(out_dir, f"per_class_{task}.csv"), index=False)

    plot_comparison(agg, task, os.path.join(out_dir, f"comparison_{task}.png"))
    plot_confusions(yte, seed0, labels, task, os.path.join(out_dir, f"confusion_{task}.png"))
    if n_classes == 2:
        plot_roc(yte, seed0, os.path.join(out_dir, "roc_binary.png"))

    baselines = agg.drop(index=[m for m in ("MLP (deep learning)", "Majority class") if m in agg.index])
    best = baselines["macro_f1_mean"].idxmax()
    boot = None
    if "MLP (deep learning)" in seed0:
        boot = star_bootstrap(yte, seed0["MLP (deep learning)"], seed0[best], stars)
    return agg, best, boot, pd.DataFrame(per_class)


def fmt(m, s):
    return f"{m:.3f} ± {s:.3f}" if s > 0 else f"{m:.3f}"


def write_summary(results, args, path):
    lines = ["# KeplerAI - Model Evaluation", "",
             f"Same split as `preprocess.py` (grouped by star, 70/15/15). Test split used once. "
             f"Random models: {args.seeds} seeds on 3 classes and {args.binary_seeds} on 2 classes "
             f"(as in train_mlp.py and analyze_accuracy.py), mean ± std.", ""]
    if not HAS_TORCH:
        lines += ["> PyTorch was not found, so the MLP is missing from these tables. "
                  "Run again inside `kepler_env`.", ""]
    for task, (agg, best, boot, _) in results.items():
        title = ("3 classes (FALSE POSITIVE / CONFIRMED / CANDIDATE)" if task == "3class"
                 else "2 classes (FALSE POSITIVE vs CONFIRMED) - the proposal's task")
        lines += [f"## {title}", "", "| Model | Accuracy | Balanced acc. | Macro F1 | ROC AUC |",
                  "|---|---|---|---|---|"]
        for m in agg.index:
            r = agg.loc[m]
            lines.append(f"| {m} | {fmt(r.accuracy_mean, r.accuracy_std)} | "
                         f"{fmt(r.balanced_acc_mean, r.balanced_acc_std)} | "
                         f"{fmt(r.macro_f1_mean, r.macro_f1_std)} | {fmt(r.roc_auc_mean, r.roc_auc_std)} |")
        lines.append("")
        lines.append(f"Best baseline by macro F1: **{best}**.")
        if boot:
            mean, lo, hi = boot
            verdict = ("the MLP is clearly better" if lo > 0 else
                       "the baseline is clearly better" if hi < 0 else
                       "the difference is not significant (the interval contains 0)")
            lines.append(f"MLP minus {best}, macro F1 (seed 0, star bootstrap): "
                         f"{mean:+.3f}, 95% CI [{lo:+.3f}, {hi:+.3f}] -> {verdict}.")
        lines.append("")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=os.path.join(ROOT, "preprocessing_outputs", "processed_kepler_data.npz"))
    ap.add_argument("--csv", default=os.path.join(ROOT, "data", "cumulative.csv"))
    ap.add_argument("--out", default=os.path.join(HERE, "evaluation_outputs"))
    ap.add_argument("--seeds", type=int, default=5)
    ap.add_argument("--binary-seeds", type=int, default=3,
                    help="seeds for the 2-class task (3, as in analyze_accuracy.py)")
    ap.add_argument("--epochs", type=int, default=200)
    ap.add_argument("--patience", type=int, default=25)
    ap.add_argument("--tasks", nargs="+", default=["3class", "binary"], choices=["3class", "binary"])
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    if HAS_TORCH:
        torch.set_num_threads(max(1, os.cpu_count() // 2))
    else:
        print("WARNING: PyTorch not found - the MLP will be skipped. Activate kepler_env first.")

    d = np.load(args.data)
    kepid = pd.read_csv(args.csv, usecols=["kepoi_name", "kepid"]).set_index("kepoi_name")["kepid"]
    stars_all = kepid.loc[d["koi"]].to_numpy()

    t0 = time.time()
    results = {task: run_task(d, stars_all, task, args, args.out) for task in args.tasks}
    print("\n" + write_summary(results, args, os.path.join(args.out, "summary.md")))
    print(f"\nDone in {time.time() - t0:.0f} s. Everything is in {args.out}")


if __name__ == "__main__":
    main()
