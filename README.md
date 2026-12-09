# Kepler Exoplanet Hunter

Deep learning on NASA's Kepler Objects of Interest (KOI) table: tell confirmed planets,
candidates, and false positives apart, and study the "light under the curve" of each transit.
The website runs from disk in English and Arabic, with no server needed.

## Results (test split, never seen in training)

| Metric | Value |
|---|---|
| Accuracy | 72.5% |
| Macro F1 | 0.707 |
| ROC AUC (macro, one-vs-rest) | 0.876 |

Confirmed planets and false positives are rarely confused. Most errors involve
CANDIDATE, which is expected, since candidates are still unresolved.

**Light under the curve (depth × duration):** across 5 seeds, macro F1 changed by
−0.0008 ± 0.0054 (better in 2 of 5 runs), and the feature ranks 26 of 37 in importance.
So the proxy does not help yet, because it repeats what depth and duration already tell the model.
The next step is the real light curves from NASA MAST with a 1D CNN.

## Why isn't the accuracy higher?

Checked on the test stars by `analyze_accuracy.py`:

1. **The CANDIDATE label is undecided.** 363 of the 387 test errors (94%) involve CANDIDATE, a class
   NASA hasn't resolved yet. On the clear question, confirmed planet vs. false positive, the same network
   reaches **93.1% accuracy (ROC AUC 0.98)**.
2. **Weak signals are noisy.** Test accuracy rises from 61% for the weakest quarter of signals
   (signal-to-noise below 12) to 89% for the strongest (above 82); without candidates, from 51% to 95%.
3. **Catalog numbers lose the shape of the dip.** That's the reason for the CNN plan.

## Team

- **Mohammad Jamal Odeh** (محمد جمال عودة), team leader
- Amer Ayman Mansour Al-Harahsheh (عامر أيمن منصور الحراحشة), contributor
- Aisha Abdulaziz Mohammad Darwish (عائشة عبد العزيز محمد درويش), contributor
- Shaimaa Adnan Ali Abu Alia (شيماء عدنان علي أبو عليا), contributor

## Project layout

```
kepler_project/
  data/cumulative.csv                 dataset (Kaggle / NASA Exoplanet Archive KOI table)
  preprocess.py                       step 2: clean, add light feature, split by star
  train_mlp.py                        step 4: PyTorch MLP + ablation + feature importance
  build_web.py                        bundles the code for the website's Code tab
  original/contributor_preprocess.py  the contributor's original script, unchanged
  preprocessing_outputs/              processed arrays, fitted preprocessor, class weights
  model_outputs/                      kepler_mlp.pt, metrics.json
  index.html                          the website (open it in Chrome or Edge)
  web/css, web/js                     styles, app, translations, highlighter
  web/data/                           generated data the website loads
```

## Run it

```bash
pip install pandas numpy scikit-learn joblib
pip install torch --index-url https://download.pytorch.org/whl/cpu
python preprocess.py
python train_mlp.py
python analyze_accuracy.py
python build_web.py
```

Then open `index.html` in a browser. The tabs:

- **Home**: the project in one page, with a live transit animation and key numbers.
- **Explorer**: planets orbiting a star; click one for its data and the model's verdict.
- **Light under the curve**: a transit simulator. The planet crosses its star (to scale from the
  transit depth), the brightness curve is drawn live, and the gold area is summed in ppm·hours.
- **Model**: architecture, confusion matrix, scores by class, training curves, feature importance,
  and the with/without light-feature comparison.
- **Data splits**: train / validation / test by star, class mix, and leakage checks.
- **Code**: every project file with highlighting, search, copy, and download.

## Next: a CNN on the real light curves

See [CNN_PLAN.md](CNN_PLAN.md). Phase 0 is done: `cnn/feasibility_check.py` downloaded Kepler-227 from
NASA MAST (17 quarters, 7.4 MB, 28 s) and measured the real light under the curve of Kepler-227 b
(1,672 ppm·h, against 1,821 from depth × duration). Extra install:

```bash
pip install lightkurve truststore
```

## Changes from the contributor's preprocessing

1. Fixed the crash at the end (`data` was never defined).
2. Added the `koi_light_area` feature.
3. Saved split indices and the processed matrix for all rows, so the model can predict every planet.
4. Added `--drop-candidates` to train on FALSE POSITIVE vs CONFIRMED only.
