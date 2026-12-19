# KeplerAI - Model Evaluation

Same split as `preprocess.py` (grouped by star, 70/15/15). Test split used once. Random models: 5 seeds on 3 classes and 3 on 2 classes (as in train_mlp.py and analyze_accuracy.py), mean ± std.

## 3 classes (FALSE POSITIVE / CONFIRMED / CANDIDATE)

| Model | Accuracy | Balanced acc. | Macro F1 | ROC AUC |
|---|---|---|---|---|
| Majority class | 0.532 | 0.333 | 0.232 | 0.500 |
| Logistic Regression | 0.660 | 0.673 | 0.643 | 0.841 |
| Random Forest | 0.750 ± 0.002 | 0.722 ± 0.002 | 0.715 ± 0.002 | 0.894 ± 0.000 |
| Gradient Boosting | 0.766 | 0.731 | 0.726 | 0.896 ± 0.000 |
| MLP (deep learning) | 0.722 ± 0.007 | 0.705 ± 0.005 | 0.698 ± 0.006 | 0.875 ± 0.004 |

Best baseline by macro F1: **Gradient Boosting**.
MLP minus Gradient Boosting, macro F1 (seed 0, star bootstrap): -0.019, 95% CI [-0.045, +0.006] -> the difference is not significant (the interval contains 0).

## 2 classes (FALSE POSITIVE vs CONFIRMED) - the proposal's task

| Model | Accuracy | Balanced acc. | Macro F1 | ROC AUC |
|---|---|---|---|---|
| Majority class | 0.707 | 0.500 | 0.414 | 0.500 |
| Logistic Regression | 0.885 | 0.900 | 0.870 | 0.969 |
| Random Forest | 0.931 ± 0.002 | 0.923 ± 0.001 | 0.918 ± 0.002 | 0.979 ± 0.000 |
| Gradient Boosting | 0.937 | 0.932 | 0.925 | 0.982 |
| MLP (deep learning) | 0.931 ± 0.005 | 0.923 ± 0.004 | 0.918 ± 0.005 | 0.980 ± 0.001 |

Best baseline by macro F1: **Gradient Boosting**.
MLP minus Gradient Boosting, macro F1 (seed 0, star bootstrap): -0.011, 95% CI [-0.028, +0.005] -> the difference is not significant (the interval contains 0).
