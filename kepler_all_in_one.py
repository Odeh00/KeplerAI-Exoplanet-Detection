"""
KEPLER EXOPLANET HUNTER - the whole project in one file
=======================================================
Sorts signals from NASA's Kepler telescope into: FALSE POSITIVE, CONFIRMED, CANDIDATE.

  PART 1  Preprocessing      clean the table, add the light feature, split by star
  PART 2  Models             MLP (table numbers), 1D CNN (light curves), CNN + table
  PART 3  Training           class weights, AdamW, early stopping
  PART 4  Model evaluation   accuracy, macro F1, ROC AUC, confusion matrix, error analysis
  PART 5  Run everything

Team: Mohammad Odeh (leader, models), Amer Al-Harahsheh (preprocessing),
      Aisha Darwish (evaluation), Shaimaa Abu Alia (visualization)

Install:
    pip install pandas numpy scikit-learn
    pip install torch --index-url https://download.pytorch.org/whl/cpu

Run (needs data/cumulative.csv next to this file):
    python kepler_all_in_one.py            preprocessing + MLP + evaluation
    python kepler_all_in_one.py --cnn      also trains the CNNs (about 1 hour on a CPU;
                                           needs the light curves in cnn/views)
Results are saved in all_in_one_outputs/.
"""
import argparse
import glob
import json
import os

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.metrics import (accuracy_score, confusion_matrix, f1_score,
                             precision_recall_fscore_support, roc_auc_score)
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.utils.class_weight import compute_class_weight

HERE = os.path.dirname(os.path.abspath(__file__))
CLASS_NAMES = ["FALSE POSITIVE", "CONFIRMED", "CANDIDATE"]
TARGET_MAPPING = {"FALSE POSITIVE": 0, "CONFIRMED": 1, "CANDIDATE": 2}
LIGHT_FEATURE = "koi_light_area"


# =====================================================================
# PART 1: PREPROCESSING
# =====================================================================
# Identifiers, the answer itself, and columns that would give the answer away
COLS_TO_DROP = [
    "rowid", "kepid", "kepoi_name", "kepler_name", "koi_disposition",
    "koi_pdisposition", "koi_score", "koi_fpflag_nt", "koi_fpflag_ss",
    "koi_fpflag_co", "koi_fpflag_ec", "koi_teq_err1", "koi_teq_err2",
    "koi_tce_delivname",
]


def preprocess(csv_path):
    """Read the NASA table and return the clean numbers, labels and star split."""
    df = pd.read_csv(csv_path)
    print("Loaded table:", df.shape)

    # New feature: light under the curve = transit depth (ppm) x duration (hours)
    df[LIGHT_FEATURE] = df["koi_depth"] * df["koi_duration"]

    # Labels, and the star each signal belongs to
    y = df["koi_disposition"].map(TARGET_MAPPING)
    valid = y.notna() & df["kepid"].notna()
    df = df.loc[valid].reset_index(drop=True)
    y = y.loc[valid].astype(int).reset_index(drop=True)
    stars = df["kepid"]

    # Remove leaking columns and columns that are completely empty
    X = df.drop(columns=COLS_TO_DROP, errors="ignore").dropna(axis=1, how="all")
    numeric = X.select_dtypes(include=[np.number]).columns.tolist()
    text = X.select_dtypes(exclude=[np.number]).columns.tolist()

    # Numbers: fill gaps with the median, then put on one scale
    steps = [("num", Pipeline([("imputer", SimpleImputer(strategy="median")),
                               ("scaler", StandardScaler())]), numeric)]
    if text:
        steps.append(("cat", Pipeline([("imputer", SimpleImputer(strategy="most_frequent")),
                                       ("encoder", OneHotEncoder(handle_unknown="ignore"))]), text))
    prep = ColumnTransformer(steps, sparse_threshold=0)

    # 70 / 15 / 15 split by star, so no star is in two parts
    train, rest = next(GroupShuffleSplit(n_splits=1, test_size=0.30, random_state=42)
                       .split(X, y, groups=stars))
    v, t = next(GroupShuffleSplit(n_splits=1, test_size=0.50, random_state=42)
                .split(X.iloc[rest], y.iloc[rest], groups=stars.iloc[rest]))
    split = {"train": train, "val": rest[v], "test": rest[t]}

    # Learn the medians and the scale from training rows only
    prep.fit(X.iloc[train])
    X_all = prep.transform(X).astype(np.float32)
    y_all = y.to_numpy(np.int64)

    # Safety checks
    s = {k: set(stars.iloc[i]) for k, i in split.items()}
    assert not (s["train"] & s["val"] or s["train"] & s["test"] or s["val"] & s["test"]), "A star is in two parts"
    assert np.isfinite(X_all).all(), "Missing values left after preprocessing"

    weights = compute_class_weight(class_weight="balanced", classes=np.unique(y_all[train]), y=y_all[train])
    names = [n.split("__", 1)[-1] for n in prep.get_feature_names_out()]
    print("Features:", len(names), "| train/val/test signals:", [len(split[k]) for k in ("train", "val", "test")])
    return {"X": X_all, "y": y_all, "split": split, "names": names,
            "class_w": [float(w) for w in weights],
            "koi": df["kepoi_name"].to_numpy(str), "snr": df["koi_model_snr"].to_numpy(float)}


# =====================================================================
# PART 2: MODELS
# =====================================================================
class KeplerMLP(nn.Module):
    """Main model. Table numbers (37) -> 128 -> 64 -> 3 class scores."""

    def __init__(self, n_in, n_out=3, hidden=(128, 64), dropout=0.3):
        super().__init__()
        layers, d = [], n_in
        for h in hidden:
            layers += [nn.Linear(d, h), nn.BatchNorm1d(h), nn.GELU(), nn.Dropout(dropout)]
            d = h
        layers.append(nn.Linear(d, n_out))
        self.net = nn.Sequential(*layers)

    def forward(self, x):
        return self.net(x)


def conv_block(c_in, c_out, k, pool, stride):
    return nn.Sequential(nn.Conv1d(c_in, c_out, k, padding=k // 2), nn.GELU(),
                         nn.Conv1d(c_out, c_out, k, padding=k // 2), nn.GELU(),
                         nn.MaxPool1d(pool, stride))


class KeplerCNN(nn.Module):
    """1D CNN on the light curve: the whole orbit (2001 points) and a close-up of the dip (201 points).
    With n_tab > 0 the table numbers are joined in before the last layers (CNN + table)."""

    def __init__(self, n_tab=0, dropout=0.3):
        super().__init__()
        self.glob = nn.Sequential(conv_block(1, 16, 5, 5, 2), conv_block(16, 32, 5, 5, 2),
                                  conv_block(32, 64, 5, 5, 2), conv_block(64, 128, 5, 5, 2), nn.AdaptiveMaxPool1d(8))
        self.loc = nn.Sequential(conv_block(1, 16, 5, 7, 2), conv_block(16, 32, 5, 7, 2), nn.AdaptiveMaxPool1d(8))
        self.n_tab = n_tab
        self.head = nn.Sequential(nn.Linear(128 * 8 + 32 * 8 + n_tab, 256), nn.GELU(), nn.Dropout(dropout),
                                  nn.Linear(256, 128), nn.GELU(), nn.Dropout(dropout), nn.Linear(128, 3))

    def forward(self, g, l, tab=None):
        parts = [self.glob(g.unsqueeze(1)).flatten(1), self.loc(l.unsqueeze(1)).flatten(1)]
        if self.n_tab:
            parts.append(tab)
        return self.head(torch.cat(parts, 1))


class MLPOnSameSignals(nn.Module):
    """The MLP with the CNN's inputs, so all three models are compared on the same signals."""

    def __init__(self, n_tab):
        super().__init__()
        self.m = KeplerMLP(n_tab)

    def forward(self, g, l, tab):
        return self.m(tab)


# =====================================================================
# PART 3: TRAINING
# =====================================================================
def set_seed(seed):
    np.random.seed(seed)
    torch.manual_seed(seed)


def train_mlp(X_tr, y_tr, X_va, y_va, class_w, seed, epochs=200, patience=25, lr=1e-3, batch=128):
    """Train the MLP and keep the version with the best validation macro F1."""
    set_seed(seed)
    model = KeplerMLP(X_tr.shape[1])
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.ReduceLROnPlateau(opt, mode="max", factor=0.5, patience=8)
    loss_fn = nn.CrossEntropyLoss(weight=torch.tensor(class_w, dtype=torch.float32))
    X_tr, y_tr, X_va = torch.from_numpy(X_tr), torch.from_numpy(y_tr), torch.from_numpy(X_va)
    gen = torch.Generator().manual_seed(seed)

    best, best_state, best_epoch, bad = -1.0, None, 0, 0
    for epoch in range(1, epochs + 1):
        model.train()
        perm = torch.randperm(len(X_tr), generator=gen)
        for i in range(0, len(perm), batch):
            idx = perm[i:i + batch]
            if len(idx) < 2:          # BatchNorm needs at least 2 rows
                continue
            opt.zero_grad()
            loss_fn(model(X_tr[idx]), y_tr[idx]).backward()
            opt.step()

        model.eval()
        with torch.no_grad():
            f1 = f1_score(y_va, model(X_va).argmax(1).numpy(), average="macro")
        sched.step(f1)
        if f1 > best + 1e-4:
            best, best_epoch, bad = f1, epoch, 0
            best_state = {k: v.clone() for k, v in model.state_dict().items()}
        else:
            bad += 1
            if bad >= patience:       # early stopping
                break
    model.load_state_dict(best_state)
    return model, best_epoch


def predict_mlp(model, X):
    model.eval()
    with torch.no_grad():
        return torch.softmax(model(torch.from_numpy(X)), dim=1).numpy()


def predict_cnn(model, data, batch=512):
    model.eval()
    out = []
    with torch.no_grad():
        for i in range(0, len(data["y"]), batch):
            s = slice(i, i + batch)
            out.append(torch.softmax(model(data["g"][s], data["l"][s], data["tab"][s]), 1))
    return torch.cat(out).numpy()


def train_cnn(kind, tr, va, class_w, seed, epochs=80, patience=15, lr=1e-3, batch=64):
    """kind: 'mlp', 'cnn' or 'hybrid' (CNN + table)."""
    set_seed(seed)
    n_tab = tr["tab"].shape[1]
    model = {"mlp": lambda: MLPOnSameSignals(n_tab), "cnn": lambda: KeplerCNN(0),
             "hybrid": lambda: KeplerCNN(n_tab)}[kind]()
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.ReduceLROnPlateau(opt, mode="max", factor=0.5, patience=6)
    loss_fn = nn.CrossEntropyLoss(weight=torch.tensor(class_w, dtype=torch.float32))
    n = len(tr["y"])
    best, best_state, best_epoch, bad = -1.0, None, 0, 0
    for epoch in range(1, epochs + 1):
        model.train()
        perm = torch.randperm(n)
        for i in range(0, n, batch):
            idx = perm[i:i + batch]
            if len(idx) < 2:
                continue
            g, l = tr["g"][idx], tr["l"][idx]
            if kind != "mlp":         # a transit looks the same backwards: free extra examples
                flip = torch.rand(len(idx)) < 0.5
                g = torch.where(flip[:, None], g.flip(1), g)
                l = torch.where(flip[:, None], l.flip(1), l)
            opt.zero_grad()
            loss_fn(model(g, l, tr["tab"][idx]), tr["y"][idx]).backward()
            opt.step()
        f1 = f1_score(va["y"].numpy(), predict_cnn(model, va).argmax(1), average="macro")
        sched.step(f1)
        if f1 > best + 1e-4:
            best, best_epoch, bad = f1, epoch, 0
            best_state = {k: v.clone() for k, v in model.state_dict().items()}
        else:
            bad += 1
            if bad >= patience:
                break
    model.load_state_dict(best_state)
    return model, best_epoch


def load_light_curves(data, folder):
    """Match the prepared light curves to the table, keeping the same star split."""
    views = {}
    for f in glob.glob(os.path.join(folder, "*.npz")):
        d = np.load(f)
        for k, g, l in zip(d["koi"], d["global_view"], d["local_view"]):
            views[str(k)] = (g, l)
    if not views:
        raise SystemExit(f"No light curves in {folder}. Run: python cnn/download_lightcurves.py")

    def subset(name):
        idx = [i for i in np.sort(data["split"][name]) if data["koi"][i] in views]
        g = np.nan_to_num(np.stack([views[data["koi"][i]][0] for i in idx]).astype(np.float32))
        l = np.nan_to_num(np.stack([views[data["koi"][i]][1] for i in idx]).astype(np.float32))
        return {"g": torch.from_numpy(g), "l": torch.from_numpy(l),
                "tab": torch.from_numpy(data["X"][idx]), "y": torch.from_numpy(data["y"][idx])}

    return subset("train"), subset("val"), subset("test")


# =====================================================================
# PART 4: MODEL EVALUATION
# =====================================================================
def evaluate(proba, y):
    """All scores for one model on the test signals."""
    pred = proba.argmax(1)
    p, r, f, s = precision_recall_fscore_support(y, pred, labels=[0, 1, 2], zero_division=0)
    return {
        "accuracy": float(accuracy_score(y, pred)),
        "macroF1": float(f1_score(y, pred, average="macro")),
        "rocAuc": float(roc_auc_score(y, proba, multi_class="ovr", average="macro")),
        "perClass": {CLASS_NAMES[i]: {"precision": float(p[i]), "recall": float(r[i]),
                                      "f1": float(f[i]), "signals": int(s[i])} for i in range(3)},
        "confusion": confusion_matrix(y, pred, labels=[0, 1, 2]).tolist(),
    }


def print_report(title, ev):
    print(f"\n{title}\n  accuracy {ev['accuracy']:.1%} | macro F1 {ev['macroF1']:.3f} | ROC AUC {ev['rocAuc']:.3f}")
    print(f"  {'':16}{'precision':>10}{'recall':>9}{'F1':>8}")
    for name, c in ev["perClass"].items():
        print(f"  {name:16}{c['precision']:>10.1%}{c['recall']:>9.1%}{c['f1']:>8.3f}")
    print("  Confusion matrix (rows = NASA's answer, columns = the model's answer):")
    for name, row in zip(CLASS_NAMES, ev["confusion"]):
        print(f"  {name:16}" + "".join(f"{v:>6}" for v in row))


def candidate_errors(ev):
    """How many errors involve CANDIDATE, the answer NASA has not decided yet."""
    cm = np.array(ev["confusion"])
    return {"allErrors": int(cm.sum() - np.trace(cm)),
            "withCandidate": int(cm[2, :2].sum() + cm[:2, 2].sum()),
            "planetVsFalseAlarm": int(cm[0, 1] + cm[1, 0])}


def accuracy_by_signal_strength(proba, y, snr):
    """Accuracy in four equal groups, from the weakest to the strongest signals."""
    t = pd.DataFrame({"right": proba.argmax(1) == y, "snr": snr}).dropna()
    return [float(v) for v in t.groupby(pd.qcut(t["snr"], 4), observed=True)["right"].mean()]


def without_candidates(X_tr, y_tr, X_va, y_va, X_te, y_te, seeds=3):
    """A separate network of the same design, trained on planet vs. false alarm only."""
    a, b, c = y_tr != 2, y_va != 2, y_te != 2
    y = y_tr[a]
    w = [len(y) / (2 * (y == 0).sum()), len(y) / (2 * (y == 1).sum()), 1.0]
    acc, auc = [], []
    for seed in range(seeds):
        model, _ = train_mlp(X_tr[a], y, X_va[b], y_va[b], w, seed)
        p = predict_mlp(model, X_te[c])[:, :2]
        p = p / p.sum(1, keepdims=True)
        acc.append(accuracy_score(y_te[c], p.argmax(1)))
        auc.append(roc_auc_score(y_te[c], p[:, 1]))
    return {"accuracy": float(np.mean(acc)), "rocAuc": float(np.mean(auc))}


def feature_importance(model, X, y, names, repeats=5, seed=0):
    """Shuffle one feature at a time and measure how much macro F1 drops."""
    rng = np.random.default_rng(seed)
    base = f1_score(y, predict_mlp(model, X).argmax(1), average="macro")
    out = []
    for j, name in enumerate(names):
        drops = []
        for _ in range(repeats):
            Xp = X.copy()
            Xp[:, j] = rng.permutation(Xp[:, j])
            drops.append(base - f1_score(y, predict_mlp(model, Xp).argmax(1), average="macro"))
        out.append((name, float(np.mean(drops))))
    return sorted(out, key=lambda t: t[1], reverse=True)


# =====================================================================
# PART 5: RUN EVERYTHING
# =====================================================================
def run_mlp(data, seeds, out):
    X, y, s = data["X"], data["y"], data["split"]
    (X_tr, y_tr), (X_va, y_va), (X_te, y_te) = [(X[s[k]], y[s[k]]) for k in ("train", "val", "test")]
    light = data["names"].index(LIGHT_FEATURE)
    no_light = lambda A: np.delete(A, light, axis=1)

    print(f"\nTraining the MLP {seeds} times, with and without the light feature...")
    f1_with, f1_without = [], []
    for seed in range(seeds):
        m, epoch = train_mlp(X_tr, y_tr, X_va, y_va, data["class_w"], seed)
        proba = predict_mlp(m, X_te)
        ev = evaluate(proba, y_te)
        if seed == 0:
            model, main_proba, main_ev, main_epoch = m, proba, ev, epoch
        m2, _ = train_mlp(no_light(X_tr), y_tr, no_light(X_va), y_va, data["class_w"], seed)
        ev2 = evaluate(predict_mlp(m2, no_light(X_te)), y_te)
        f1_with.append(ev["macroF1"])
        f1_without.append(ev2["macroF1"])
        print(f"  run {seed + 1}: macro F1 with light {ev['macroF1']:.3f} | without {ev2['macroF1']:.3f}")

    print_report("MLP, TEST RESULTS (first run)", main_ev)
    diff = np.array(f1_with) - np.array(f1_without)
    res = {
        "test": main_ev, "bestEpoch": main_epoch,
        "macroF1AllRuns": {"mean": float(np.mean(f1_with)), "std": float(np.std(f1_with))},
        "lightFeatureGain": {"mean": float(diff.mean()), "std": float(diff.std())},
        "errors": candidate_errors(main_ev),
        "accuracyBySignalStrength": accuracy_by_signal_strength(main_proba, y_te, data["snr"][s["test"]]),
        "withoutCandidates": without_candidates(X_tr, y_tr, X_va, y_va, X_te, y_te),
        "featureImportance": feature_importance(model, X_te, y_te, data["names"]),
    }
    e, b = res["errors"], res["withoutCandidates"]
    print(f"\nMacro F1 over {seeds} runs: {np.mean(f1_with):.3f} +/- {np.std(f1_with):.3f}")
    print(f"Light feature changes macro F1 by {diff.mean():+.4f} +/- {diff.std():.4f}")
    print(f"Errors: {e['allErrors']}, of which {e['withCandidate']} involve a candidate")
    print("Accuracy, weakest to strongest signals:", [f"{v:.0%}" for v in res["accuracyBySignalStrength"]])
    print(f"Same design trained without candidates: accuracy {b['accuracy']:.1%}, ROC AUC {b['rocAuc']:.2f}")
    print("Top 5 features:", [n for n, _ in res["featureImportance"][:5]])
    torch.save({"state_dict": model.state_dict(), "feature_names": data["names"], "classes": CLASS_NAMES},
               os.path.join(out, "kepler_mlp.pt"))
    return res


def run_cnn(data, seeds, folder, out):
    tr, va, te = load_light_curves(data, folder)
    y_tr, y_te = tr["y"].numpy(), te["y"].numpy()
    class_w = (len(y_tr) / (3 * np.bincount(y_tr, minlength=3))).tolist()
    print(f"\nCOMPARING MODELS ON LIGHT CURVES: {len(y_tr)} training and {len(y_te)} test signals", flush=True)
    res = {}
    for kind, title in (("mlp", "MLP"), ("cnn", "1D CNN"), ("hybrid", "CNN + table")):
        runs = []
        for seed in range(seeds):
            m, _ = train_cnn(kind, tr, va, class_w, seed)
            runs.append(evaluate(predict_cnn(m, te), y_te))
            if seed == 0:
                torch.save(m.state_dict(), os.path.join(out, f"kepler_{kind}_lightcurves.pt"))
        acc, f1 = [r["accuracy"] for r in runs], [r["macroF1"] for r in runs]
        res[title] = {"accuracy": float(np.mean(acc)), "macroF1": float(np.mean(f1)),
                      "macroF1Std": float(np.std(f1)), "firstRun": runs[0]}
        print(f"  {title:12} accuracy {np.mean(acc):.1%} | macro F1 {np.mean(f1):.3f} +/- {np.std(f1):.3f}", flush=True)
    return res


def main():
    ap = argparse.ArgumentParser(description="Kepler Exoplanet Hunter: the whole project in one file")
    ap.add_argument("--csv", default=os.path.join(HERE, "data", "cumulative.csv"), help="NASA KOI table")
    ap.add_argument("--views", default=os.path.join(HERE, "cnn", "views"), help="folder with prepared light curves")
    ap.add_argument("--out", default=os.path.join(HERE, "all_in_one_outputs"))
    ap.add_argument("--seeds", type=int, default=5, help="training runs for the MLP")
    ap.add_argument("--cnn", action="store_true", help="also train the 1D CNN and CNN + table (slow)")
    ap.add_argument("--cnn-seeds", type=int, default=3)
    args = ap.parse_args()
    if not os.path.exists(args.csv):
        raise SystemExit(f"Data file not found: {args.csv}\nPut cumulative.csv there or use --csv.")
    os.makedirs(args.out, exist_ok=True)
    cpus = os.cpu_count() or 2

    data = preprocess(args.csv)
    torch.set_num_threads(max(1, cpus // 2))
    results = {"mlp": run_mlp(data, args.seeds, args.out)}
    if args.cnn:
        torch.set_num_threads(max(1, cpus - 2))
        results["lightCurveComparison"] = run_cnn(data, args.cnn_seeds, args.views, args.out)

    with open(os.path.join(args.out, "results.json"), "w") as f:
        json.dump(results, f, indent=2)
    print("\nSaved the results and trained models in", args.out)


if __name__ == "__main__":
    main()
