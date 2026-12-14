---
name: co-scientist-ml-regression
description: |
  ML regression and sparse modeling skill. Linear/nonlinear regression, polynomial features, L1/L2 regularization, Lasso, Elastic Net, exact subset search, Bayesian model averaging, cross-validation, and regression diagnostics.
  Use for sparse modeling (sparse modelling, スパースモデリング, 疎モデリング), exhaustive-search sparse modeling (全状態探索型スパースモデリング, 全状態探索), Weight Diagrams, Lasso, Elastic Net, sparse regression, feature selection, regularized regression, or polynomial regression.
---

# ML regression

Linear/nonlinear regression and sparse modeling with L1/L2 regularization, feature selection, cross-validation, and regression diagnostics.

## Use This Skill When

- Linear/nonlinear regression.
- Regularization (L1/L2/ElasticNet).
- Polynomial features.
- Cross-validation.
- Regression diagnostics pipelines.
- Sparse modeling and feature selection with Lasso or Elastic Net.
- Exhaustive Bayesian subset regression and posterior inclusion probabilities.

## Required Inputs

- Research objective, decision target, or hypothesis.
- Available data, source constraints, and domain assumptions.
- Required outputs, success metrics, and deadline or reproducibility constraints.

## Workflow

1. Confirm scope, assumptions, and the exact artifact set to save.
2. Apply the narrowest domain method that answers the request with defensible evidence.
3. Save code, tables, figures, and intermediate outputs to files instead of chat-only output.
4. State limitations, uncertainty, and any validation or sensitivity checks performed.
5. Append skill selection, handoff I/O, and file writes to `logs/process-log.jsonl`.

## Sparse Modeling in Jupyter

Use the project's existing Jupyter notebook and Python kernel. `numpy`, `scipy`, `pandas`, `scikit-learn`, and `matplotlib` support this workflow; verify imports and record versions and seeds before analysis. The AIRA Docker and WSLC images include these dependencies. If the active kernel lacks them, report the missing packages and use the project's approved environment setup; do not silently substitute another kernel.

1. Define the outcome, prediction or feature-selection objective, data provenance, units, sample size, features, missingness, and any grouping or time ordering. Identify domain constraints and a suitable evaluation metric before fitting.
2. Set aside a final test set before preprocessing or model selection. Use group-aware or temporal splits for both the holdout and cross-validation when required; do not split correlated groups or future observations across the boundary. If the data are insufficient for a defensible split, state the limitation rather than report training performance as test performance.
3. Compare a simple baseline (e.g. mean prediction) and an appropriate non-sparse baseline (e.g. Ridge) with Lasso and/or Elastic Net; justify the choice. Use scikit-learn `Pipeline` with any imputation and `StandardScaler` inside the pipeline, and tune model parameters with `GridSearchCV` on the training data only. This ensures preprocessing is refit within each cross-validation fold. For sparse matrices, preserve sparsity with `StandardScaler(with_mean=False)` when appropriate. For classification or inverse problems, select an appropriate sparse estimator and validation metric rather than applying regression mechanically.
4. Evaluate the selected model once on the held-out test set; report the metric, selected hyperparameters, number of nonzero coefficients, and coefficients with feature names. State whether coefficients use standardized or original units; if converting them, account for the fitted scaling and intercept. For stability, compare selected features across training-only resamples or folds, without tuning on the test set. Check convergence warnings and sensitivity to regularization and correlated predictors.
5. Save reproducible code/cells, split and parameter settings, metrics, coefficients, and stability results to project files; cite notebook cells for reported numbers and figures. Record the steps and skill usage in `lab-notebook.md` and `logs/process-log.jsonl`. Treat sparse coefficients as associations, not causal effects; feature selection can be unstable and does not by itself establish statistical significance. Disclose data and validation limits.

### Exhaustive Search (全状態探索型スパースモデリング)

When exact search is requested, use this method in place of the Lasso/Elastic Net fitting steps unless they are requested as baselines. The [Okada lecture](https://mns.k.u-tokyo.ac.jp/pdf/20230328.pdf#page=16) distinguishes exhaustive enumeration from L1 regularization. The bundled implementation evaluates all `2**p` subsets, including the intercept-only model, for **1–15** features (up to 32,768 models). Above that limit, report the candidate count and stop; do not silently screen or switch algorithms. If the user approves screening, use training data only and report that the search and posterior are conditional on the reduced candidate set.

The likelihood is Gaussian with a fixed observation-noise SD in outcome units, independent zero-mean Gaussian priors on the intercept and included coefficients, and a common independent Bernoulli inclusion prior. These fixed priors are implementation choices, not settings prescribed by the lecture. Set the noise scale from prior knowledge or training-only calibration; document the method and test sensitivity to reasonable scales and inclusion priors. Do not tune on the holdout. If scaling predictors, fit preprocessing on training data and use the same column order and transform on the holdout. Interpret coefficients in the fitted units. If an input scale makes the calculation non-finite, rescale and record the corresponding changes to the prior and noise settings.

Run this cell from a notebook in the project workspace root. Prepare `X_train`, `y_train`, `X_test`, `feature_names` (unique strings in column order), and `noise_sd` first.

```python
from pathlib import Path
import sys

import pandas as pd

assets = Path(".github/skills/co-scientist-ml-regression/assets").resolve(strict=True)
sys.path.insert(0, str(assets))
from exhaustive_sparse import fit_exhaustive, plot_weight_diagram

fit = fit_exhaustive(
    X_train, y_train, noise_sd=noise_sd,
    coefficient_sd=1.0, intercept_sd=10.0, inclusion_prior=0.5,
)
results = Path("results/exhaustive-sparse")
results.mkdir(parents=True, exist_ok=True)
Path("figures").mkdir(exist_ok=True)
pd.DataFrame({
    "subset_id": range(len(fit.posterior)),
    "log_evidence": fit.log_evidence,
    "posterior": fit.posterior,
    "intercept": fit.intercepts,
    **{f"include:{name}": mask for name, mask in zip(feature_names, fit.masks.T)},
    **{f"coef:{name}": coef for name, coef in zip(feature_names, fit.coefficients.T)},
}).sort_values("posterior", ascending=False, kind="stable").to_csv(
    results / "models.csv", index=False,
)
pd.DataFrame({
    "feature": feature_names,
    "inclusion_probability": fit.inclusion_probabilities,
}).to_csv(results / "inclusion.csv", index=False)
bma_prediction = fit.predict(X_test)
pd.DataFrame({"bma_prediction": bma_prediction}).to_csv(results / "predictions.csv", index_label="test_row")
plot_weight_diagram(fit, feature_names).savefig("figures/weight-diagram.png", dpi=160)
```

The diagram ranks models by posterior probability, not CV error. Gray cells are excluded features; the neutral color represents an included coefficient near zero. The largest posterior model and the BMA prediction answer different questions. Inclusion probabilities sum model probabilities over subsets that contain the feature; they are not resampling frequencies, and 0.5 is not a universal selection cutoff. Save held-out predictions/metrics and log the exact priors, preprocessing, subset count, sensitivity results, and artifact/cell references in `lab-notebook.md` and `logs/process-log.jsonl`.

## Deliverables

- `report.md`: concise method, results, interpretation, and file inventory in the user's language.
- `results/`: structured outputs, metrics, model artifacts, or extracted findings.
- `figures/`: English-only charts, diagrams, or panels when visual output is needed.
- `data/`: processed or derived datasets when transformation occurs.

## Quality Gates

- [ ] The selected method matches the scientific question and stated assumptions.
- [ ] Outputs are reproducible, saved to files, and traceable from inputs to conclusions.
- [ ] Missing data, uncertainty, bias, and hard limits are made explicit.
- [ ] `report.md` and `logs/process-log.jsonl` reference the generated artifacts.
- [ ] No essential result remains chat-only.

If any gate fails: identify the specific failing check, fix the issue, and re-validate before proceeding.

## Gotchas

- Data leakage between train/test splits invalidates all metrics. Verify no leakage before reporting results
- Random seeds must be set for numpy, random, and framework-specific RNGs separately (torch, tf)
- Hyperparameter tuning needs held-out test data never seen during tuning. Three-way split is minimum

## Validation Loop

1. Execute analysis and generate outputs
2. Check:
   - Method selection matches the research question and stated assumptions
   - All outputs are saved to files (no chat-only results)
   - Limitations and uncertainty are explicitly stated
   - `logs/process-log.jsonl` is updated with execution trace
3. If any check fails:
   - Identify the failing gate
   - Fix the specific issue
   - Re-run validation
4. Proceed only after all gates pass
