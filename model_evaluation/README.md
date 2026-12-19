# Model Evaluation - KeplerAI

This folder holds the model evaluation part of the project: how good the model really is on stars it never saw, and why it makes the mistakes it makes.

All numbers use the same split and the same runs as `train_mlp.py` and `analyze_accuracy.py`, so they match the project website. The split comes from `preprocess.py`: grouped by star, 70% train / 15% validation / 15% test, so no star appears in two splits. The test split is used only once, at the end.

## Files

| File | What it does |
|---|---|
| `analyze_accuracy.py` | Error analysis of the trained MLP: errors involving CANDIDATE, a binary model (FALSE POSITIVE vs CONFIRMED), and accuracy by signal strength |
| `evaluate_models.py` | Compares the MLP with simple baselines (majority class, logistic regression, random forest, gradient boosting), 5 seeds each, on 3 classes and on 2 classes |
| `evaluation_outputs/` | Results tables (CSV), `summary.md`, `accuracy_analysis.json` and the charts |

## Main results (test split, 1,406 signals)

| Metric | Value |
|---|---|
| Accuracy | 72.5% (always guessing "false positive" gives 53%) |
| Macro F1 | 0.707 (mean over 5 runs: 0.698 ± 0.006) |
| ROC AUC (one-vs-rest) | 0.876 |

F1 by class: FALSE POSITIVE 0.805, CONFIRMED 0.782, CANDIDATE 0.534.

## Where the errors come from

- 363 of the 387 test errors (94%) involve CANDIDATE, a label NASA has not decided yet.
- Planet and false alarm were confused only 24 times.
- The same network trained on FALSE POSITIVE vs CONFIRMED only reaches **93.1% accuracy** and ROC AUC 0.98 (mean of 3 runs).
- Weak signals are harder: accuracy rises from 61% for the weakest quarter of signals (SNR < 11.8) to 89% for the strongest (SNR > 82.2). Without candidates: 51% to 95%.

## Comparison with baselines (macro F1; 5 runs on 3 classes, 3 runs on 2 classes)

| Model | 3 classes | 2 classes |
|---|---|---|
| Majority class | 0.232 | 0.414 |
| Logistic Regression | 0.643 | 0.870 |
| Random Forest | 0.715 | 0.918 |
| Gradient Boosting | 0.726 | 0.925 |
| MLP (deep learning) | 0.698 | 0.918 |

Gradient boosting is slightly ahead of the MLP, but a paired bootstrap over test stars shows the difference is not significant (95% interval contains 0). On catalog numbers the MLP is as good as strong classic models; the expected gain from deep learning is on the raw light curves (CNN).

## How to run

From the project folder (the one that has `model_evaluation/` in it), after `preprocess.py` and `train_mlp.py`:

```
pip install pandas numpy scikit-learn joblib matplotlib torch
python model_evaluation/analyze_accuracy.py
python model_evaluation/evaluate_models.py
```
