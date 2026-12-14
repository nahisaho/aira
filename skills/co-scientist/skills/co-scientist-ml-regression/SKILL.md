---
name: co-scientist-ml-regression
description: |
  ML regression and sparse modeling skill. Linear/nonlinear regression, Lasso, Elastic Net, exact Bayesian subset search through 15 features, bounded beam search through 500 features, model averaging, cross-validation, and regression diagnostics.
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
- Exhaustive or bounded Bayesian subset regression and posterior inclusion probabilities.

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

The [Okada lecture](https://mns.k.u-tokyo.ac.jp/pdf/20230328.pdf#page=16) distinguishes subset search from L1 regularization. Use subset search in place of Lasso/Elastic Net fitting unless they are requested as baselines. Choose and report the search mode before fitting:

- **Exact (1–15 features):** `fit_exhaustive` evaluates all `2**p` subsets, including the intercept-only model. If the request requires exact search and `p > 15`, report the total candidate count and stop; never switch methods or screen features silently.
- **Bounded beam search (up to 500 features):** Use `fit_beam_search` when an approximation is acceptable. It fits the empty model and every singleton, then expands only the best `beam_width` models at each size by one feature. It scores each distinct visited subset with the same marginal likelihood as exact search. Defaults are width 8 and maximum subset size 4 (allowed ranges 1–8 and 1–5). No input features are screened, but pruning can miss strong combinations, especially with dependent features. This is not exhaustive enumeration, AES-K, or a full-posterior estimate. Above 500 features, stop and report the limit.

The likelihood is Gaussian with a fixed observation-noise SD in outcome units, independent zero-mean Gaussian priors on the intercept and included coefficients, and a common independent Bernoulli inclusion prior. These fixed priors are implementation choices, not settings prescribed by the lecture. Set the noise scale from prior knowledge or training-only calibration; document the method and test sensitivity to reasonable scales and inclusion priors. Do not tune on the holdout. If scaling predictors, fit preprocessing on training data and use the same column order and transform on the holdout. Interpret coefficients in the fitted units. If an input scale makes the calculation non-finite, rescale and record the corresponding changes to the prior and noise settings.

Run this cell from a notebook in the project workspace root. Prepare `X_train`, `y_train`, `X_test`, `feature_names` (unique strings in column order), `noise_sd`, and `inclusion_prior` first. For a wide sparse problem, justify the prior expected subset size `p * inclusion_prior` rather than copying the small-design default of 0.5.

```python
import json
from pathlib import Path
import sys

import pandas as pd

assets = Path(".github/skills/co-scientist-ml-regression/assets").resolve(strict=True)
sys.path.insert(0, str(assets))
from exhaustive_sparse import fit_beam_search, fit_exhaustive, plot_weight_diagram

search_mode = "exact"  # Set to "beam" explicitly for an accepted approximation.
settings = dict(noise_sd=noise_sd, coefficient_sd=1.0,
                intercept_sd=10.0, inclusion_prior=inclusion_prior)
if search_mode == "exact":
    fit = fit_exhaustive(X_train, y_train, **settings)
    weight_name = "posterior"
    inclusion_name = "inclusion_probability"
    model_fields = {
        **{f"include:{name}": mask for name, mask in zip(feature_names, fit.masks.T)},
        **{f"coef:{name}": coef for name, coef in zip(feature_names, fit.coefficients.T)},
    }
elif search_mode == "beam":
    fit = fit_beam_search(X_train, y_train, **settings, beam_width=8, max_subset_size=4)
    settings.update(beam_width=int(fit.beam_width), max_subset_size=int(fit.max_subset_size))
    weight_name = "visited_model_weight"
    inclusion_name = "visited_model_inclusion_probability"
    model_fields = {"included_coefficients": [
        json.dumps({feature_names[j]: float(coefs[j]) for j in mask.nonzero()[0]})
        for mask, coefs in zip(fit.masks, fit.coefficients)
    ]}
else:
    raise ValueError(f"Unknown search mode: {search_mode}")

results = Path("results/exhaustive-sparse" if search_mode == "exact" else "results/beam-sparse")
results.mkdir(parents=True, exist_ok=True)
Path("figures").mkdir(exist_ok=True)
(results / "search.json").write_text(json.dumps({
    "mode": search_mode, "features": fit.masks.shape[1], "evaluated_models": len(fit.masks),
    "total_subsets": str(1 << fit.masks.shape[1]), "settings": settings,
}, indent=2), encoding="utf-8")
pd.DataFrame({
    "subset_id": range(len(fit.posterior)),
    "log_evidence": fit.log_evidence,
    weight_name: fit.posterior,
    "intercept": fit.intercepts,
    **model_fields,
}).sort_values(weight_name, ascending=False, kind="stable").to_csv(
    results / "models.csv", index=False,
)
pd.DataFrame({
    "feature": feature_names,
    inclusion_name: fit.inclusion_probabilities,
}).to_csv(results / "inclusion.csv", index=False)
prediction_name = "bma_prediction" if search_mode == "exact" else "visited_model_prediction"
pd.DataFrame({prediction_name: fit.predict(X_test)}).to_csv(results / "predictions.csv", index_label="test_row")
figure_name = "weight-diagram" if search_mode == "exact" else "beam-weight-diagram"
plot_weight_diagram(fit, feature_names).savefig(f"figures/{figure_name}.png", dpi=160)
```

The diagram ranks models by posterior weight, not CV error. Gray cells are excluded features; the neutral color represents an included coefficient near zero. The beam diagram shows only features present in the displayed models. In beam mode the weights, inclusion probabilities, and averaged predictions are conditional on the visited candidate set; call the top subset the best **visited** model, not the global MAP. The omitted posterior mass is unknown. Inclusion probabilities are not resampling frequencies, and 0.5 is not a universal selection cutoff. Save held-out predictions/metrics and log the priors, preprocessing, mode, search limits, evaluated and total subset counts, sensitivity results, and artifact/cell references in `lab-notebook.md` and `logs/process-log.jsonl`.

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
