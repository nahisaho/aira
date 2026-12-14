"""Run the prespecified experiment through OS Python, never installing packages."""

import contextlib
from datetime import datetime
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import sys
import time
import warnings

import numpy as np
import pandas as pd
from sklearn.model_selection import KFold
from threadpoolctl import threadpool_limits, threadpool_info

from scripts.design import (
    FEATURES, PRIORS, SAMPLE_SIZES, SEEDS, THRESHOLD, digest, make_data,
)
from scripts.models import ASSET, ExhaustiveRegressor, pipeline, searches
from scripts.statistics import paired_comparisons, sensitivity, summarize

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "results"


def log(event, **details):
    """Append a timestamped computational event without confidential data."""
    with (ROOT / "logs/process-log.jsonl").open("a") as stream:
        stream.write(json.dumps(dict(time=datetime.now().astimezone().isoformat(),
                                     event=event, **details), ensure_ascii=False) + "\n")


@contextlib.contextmanager
def capture_warnings(records, **context):
    """Record every estimator warning, including warnings preceding an exception."""
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            yield
        finally:
            for warning in caught:
                records.append(dict(context, category=warning.category.__name__,
                                    message=str(warning.message),
                                    filename=Path(warning.filename).name,
                                    lineno=warning.lineno))


def save_csv(rows, name):
    """Write a generated table once, refusing to overwrite an existing artifact."""
    frame = rows if isinstance(rows, pd.DataFrame) else pd.DataFrame(rows)
    frame.to_csv(OUT / name, index=False, mode="x")
    log("file_written", path=f"results/{name}", rows=len(frame))


def main():
    """Fit shared-data methods, save trials and uncertainty, and record provenance."""
    OUT.mkdir(exist_ok=True)
    if (OUT / "trials.csv").exists():
        raise FileExistsError("results/trials.csv exists; refusing to overwrite a completed run")
    started = time.monotonic()
    log("experiment_started", command="/usr/bin/python3 -m scripts.run_experiment")
    environment = {
        "execution_surface": "AIRA CLI; /usr/bin/python3; not Jupyter kernel computation",
        "python": sys.executable, "python_version": sys.version,
        "platform": platform.platform(),
        "packages": {name: importlib.metadata.version(name) for name in
                     ["numpy", "scipy", "scikit-learn", "pandas", "matplotlib", "threadpoolctl"]},
        "asset_path": str(ASSET.relative_to(ROOT)),
        "asset_sha256": hashlib.sha256(ASSET.read_bytes()).hexdigest(),
        "threads": 1, "thread_libraries": threadpool_info(),
        "random_stream": "PCG64(SeedSequence([seed,role,n])); role=0 coefficients(n=0),1 train,2 test,3 CV",
        "seeds": list(SEEDS), "sample_sizes": list(SAMPLE_SIZES),
        "features": FEATURES, "test_size": 1000, "noise_variance": 0.1,
        "coefficient_sd": 1, "intercept_sd": 10, "inclusion_priors": list(PRIORS),
        "preprocessing": "StandardScaler in every Pipeline, fit only within training folds; y unscaled",
        "selection": "abs(standardized coefficient)>1e-8; MAP by posterior subset, not coefficient threshold",
        "uncertainty": "seed bootstrap 10000, seed=20261215; Wilson recovery; paired bootstrap and sign-flip, seed=20261216; Holm across 15 tests",
    }
    (OUT / "environment.json").write_text(json.dumps(environment, indent=2), encoding="utf-8")
    trials, subsets, inclusions, coefficients, grid_rows, manifests, warning_rows = ([] for _ in range(7))
    true_mask = np.arange(FEATURES) < 2
    with threadpool_limits(limits=1):
        for seed in SEEDS:
            for n in SAMPLE_SIZES:
                beta, x, y, xt, yt = make_data(seed, n)
                cv_seed = int(np.random.SeedSequence([seed, 3, n]).generate_state(1)[0])
                folds = list(KFold(5, shuffle=True, random_state=cv_seed).split(x))
                manifests.append(dict(
                    seed=seed, n=n, beta=beta.tolist(), min_abs_beta=float(abs(beta[:2]).min()),
                    train_hash=digest(x, y), test_hash=digest(xt, yt), cv_seed=cv_seed,
                    cv_validation_indices=[valid.tolist() for _, valid in folds],
                ))
                for prior in PRIORS:
                    fitted = pipeline(ExhaustiveRegressor(prior))
                    with capture_warnings(warning_rows, seed=seed, n=n, method="Exhaustive", prior=prior):
                        fitted.fit(x, y)
                        prediction = fitted.predict(xt)
                    model = fitted.named_steps["model"]
                    fit = model.fit_
                    map_id = model.map_id_
                    for column, method in enumerate(("MAP", "BMA")):
                        trials.append(dict(
                            seed=seed, n=n, method=method, prior=prior,
                            rmse=float(np.sqrt(np.mean((yt - prediction[:, column])**2))),
                            k=int(fit.masks[map_id].sum()) if method == "MAP" else None,
                            exact_recovery=bool(np.array_equal(fit.masks[map_id], true_mask)) if method == "MAP" else None,
                            selected_mask=map_id if method == "MAP" else None,
                            map_posterior=fit.posterior[map_id],
                            expected_k=float(fit.inclusion_probabilities.sum()),
                            min_abs_beta=float(abs(beta[:2]).min()),
                        ))
                    for feature, pip in enumerate(fit.inclusion_probabilities):
                        inclusions.append(dict(seed=seed, n=n, prior=prior, feature=feature,
                                               is_true=bool(true_mask[feature]), pip=pip))
                    for subset_id, mask in enumerate(fit.masks):
                        subsets.append(dict(
                            seed=seed, n=n, prior=prior, subset_id=subset_id, k=int(mask.sum()),
                            log_evidence=fit.log_evidence[subset_id],
                            posterior=fit.posterior[subset_id], intercept=fit.intercepts[subset_id],
                            **{f"coef_std_{j}": fit.coefficients[subset_id, j] for j in range(FEATURES)},
                        ))
                for method, estimator in searches(folds):
                    with capture_warnings(warning_rows, seed=seed, n=n, method=method, prior=None):
                        estimator.fit(x, y)
                        predicted = estimator.predict(xt)
                    best = estimator.best_estimator_ if method != "Mean" else estimator
                    model = best.named_steps["model"]
                    coef = np.zeros(FEATURES) if method == "Mean" else model.coef_
                    chosen = abs(coef) > THRESHOLD
                    trials.append(dict(
                        seed=seed, n=n, method=method, prior=None,
                        rmse=float(np.sqrt(np.mean((yt - predicted)**2))), k=int(chosen.sum()),
                        exact_recovery=bool(np.array_equal(chosen, true_mask)),
                        selected_mask=int(np.sum((1 << np.arange(FEATURES)) * chosen)),
                        best_params=json.dumps(estimator.best_params_) if method != "Mean" else "{}",
                        cv_mse=-estimator.best_score_ if method != "Mean" else None,
                        min_abs_beta=float(abs(beta[:2]).min()),
                    ))
                    scale = best.named_steps["scale"]
                    for j in range(FEATURES):
                        coefficients.append(dict(
                            seed=seed, n=n, method=method, feature=j,
                            coef_standardized=coef[j], coef_original=coef[j] / scale.scale_[j],
                            scale_mean=scale.mean_[j], scale_sd=scale.scale_[j],
                            selected=bool(chosen[j]),
                        ))
                    if method != "Mean":
                        cv = estimator.cv_results_
                        for index, parameters in enumerate(cv["params"]):
                            grid_rows.append(dict(
                                seed=seed, n=n, method=method, params=json.dumps(parameters),
                                mean_cv_mse=-cv["mean_test_score"][index],
                                sd_cv_mse=cv["std_test_score"][index],
                                rank=int(cv["rank_test_score"][index]),
                                **{f"fold_{k}_mse": -cv[f"split{k}_test_score"][index] for k in range(5)},
                            ))
                log("trial_completed", seed=seed, n=n)
            print(f"seed={seed} complete", flush=True)
    frame = pd.DataFrame(trials)
    save_csv(frame, "trials.csv")
    save_csv(subsets, "subsets.csv")
    save_csv(inclusions, "inclusion_probabilities.csv")
    save_csv(coefficients, "baseline_coefficients.csv")
    save_csv(grid_rows, "cv_grid.csv")
    save_csv(summarize(frame), "summary.csv")
    save_csv(paired_comparisons(frame), "paired_comparisons.csv")
    save_csv(sensitivity(frame), "bma_sensitivity.csv")
    map_primary = frame[(frame.method == "MAP") & (frame.prior == 0.5)]
    distribution = []
    for n, group in map_primary.groupby("n"):
        for k in range(FEATURES + 1):
            count = int((group.k == k).sum())
            distribution.append(dict(n=n, k=k, count=count, proportion=count / len(group)))
    save_csv(distribution, "map_k_distribution.csv")
    pip_frame = pd.DataFrame(inclusions)
    pip_summary = pip_frame.groupby(["n", "prior", "feature", "is_true"]).pip.agg(["mean", "std"]).reset_index()
    save_csv(pip_summary, "inclusion_summary.csv")
    with (OUT / "data_manifest.json").open("x") as stream:
        json.dump(manifests, stream, indent=2)
    with (OUT / "warnings.json").open("x") as stream:
        json.dump(warning_rows, stream, indent=2)
    elapsed = time.monotonic() - started
    log("experiment_completed", seconds=elapsed, trial_rows=len(frame), warnings=len(warning_rows))
    print(frame[(frame.prior == 0.5) | frame.prior.isna()].groupby(["n", "method"]).rmse.agg(["mean", "std"]).to_string())
    print(f"warnings={len(warning_rows)} elapsed_seconds={elapsed}")


if __name__ == "__main__":
    main()
