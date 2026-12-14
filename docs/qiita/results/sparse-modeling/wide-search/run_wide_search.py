"""Reproduce the 200- and 500-feature sensitivity experiment in Jupyter."""

import json
from time import perf_counter
import warnings

import numpy as np
import pandas as pd
from scipy.special import softmax
from scipy.stats import binomtest
from sklearn.dummy import DummyRegressor
from sklearn.linear_model import ElasticNet, Lasso, Ridge
from sklearn.model_selection import GridSearchCV, KFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

from exhaustive_sparse import fit_beam_search, fit_exhaustive

SEEDS = range(20)
SIZES = (30, 50, 700)
FEATURES = (200, 500)
TEST_SIZE = 1000
NOISE_SD = np.sqrt(0.1)
WIDTH = 8
DEPTH = 4
PRIOR_SIZES = (1, 2, 4)


def rng(seed, role, n=0):
    """Keep coefficient, training, holdout and cross-validation streams separate."""
    return np.random.default_rng(np.random.SeedSequence([seed, role, n]))


def make_data(seed, n, p):
    """Generate the two-signal data and independent samples in the two splits."""
    beta = np.zeros(p)
    beta[:2] = rng(seed, 0).standard_normal(2)
    train, test = rng(seed, 1, n), rng(seed, 2, n)
    x_train = train.standard_normal((n, p))
    y_train = x_train @ beta + train.normal(0, NOISE_SD, n)
    x_test = test.standard_normal((TEST_SIZE, p))
    y_test = x_test @ beta + test.normal(0, NOISE_SD, TEST_SIZE)
    return x_train, y_train, x_test, y_test


def rmse(predict, y):
    return float(np.sqrt(np.mean((predict - y) ** 2)))


def verify_exact(previous):
    """Cross-check the legacy 8-feature experiment and visited scores."""
    max_rmse_delta = max_score_delta = 0.0
    with threadpool_limits(limits=1):
        for row in previous.itertuples(index=False):
            x, y, test, test_y = make_data(row.seed, row.n, 8)
            scale = StandardScaler().fit(x)
            x, test = scale.transform(x), scale.transform(test)
            fit = fit_exhaustive(x, y, noise_sd=NOISE_SD, inclusion_prior=0.5)
            best = int(fit.posterior.argmax())
            assert best == row.selected_mask
            prediction = test @ fit.coefficients[best] + fit.intercepts[best]
            max_rmse_delta = max(max_rmse_delta, abs(rmse(prediction, test_y) - row.rmse))
            beam = fit_beam_search(x, y, noise_sd=NOISE_SD, inclusion_prior=0.5,
                                   beam_width=WIDTH, max_subset_size=DEPTH)
            ids = beam.masks @ (1 << np.arange(8))
            max_score_delta = max(max_score_delta, float(np.max(abs(beam.log_evidence - fit.log_evidence[ids]))))
    assert max_rmse_delta < 1e-12 and max_score_delta < 1e-12
    return {"exact_trials": len(previous), "max_rmse_delta": max_rmse_delta,
            "max_visited_evidence_delta": max_score_delta}


def summarize(frame):
    """Summarize seed-level RMSE and exact recovery with descriptive intervals."""
    seed_rng = np.random.default_rng(20261215)
    rows = []
    for (p, n, method, prior), group in frame.groupby(["p", "n", "method", "prior_size"], dropna=False):
        means = seed_rng.choice(group.rmse, (10000, len(group)), replace=True).mean(axis=1)
        low, high = np.quantile(means, [0.025, 0.975])
        row = dict(p=p, n=n, method=method, prior_size=prior, trials=len(group),
                   rmse=group.rmse.mean(), rmse_sd=group.rmse.std(),
                   rmse_ci_low=low, rmse_ci_high=high)
        if method == "Beam":
            row.update(median_visited=group.visited.median(), median_seconds=group.search_seconds.median())
        if group.exact.notna().all():
            successes = int(group.exact.eq(True).sum())
            interval = binomtest(successes, len(group)).proportion_ci(method="wilson")
            row.update(exact=successes, exact_ci_low=interval.low, exact_ci_high=interval.high)
        rows.append(row)
    return pd.DataFrame(rows)


def run(output):
    """Fit the bounded search and training-only baselines, then save the aggregate data."""
    output.mkdir(exist_ok=True)
    if (output / "trials.csv").exists():
        raise FileExistsError("Choose a fresh output directory to avoid overwriting the trials")
    trials, warning_rows = [], []
    with threadpool_limits(limits=1):
        for seed in SEEDS:
            for n in SIZES:
                wide_x, y, wide_test, test_y = make_data(seed, n, max(FEATURES))
                for p in FEATURES:
                    x, test = wide_x[:, :p], wide_test[:, :p]
                    scale = StandardScaler().fit(x)
                    x_scaled, test_scaled = scale.transform(x), scale.transform(test)
                    start = perf_counter()
                    fit = fit_beam_search(x_scaled, y, noise_sd=NOISE_SD, inclusion_prior=2 / p,
                                          beam_width=WIDTH, max_subset_size=DEPTH)
                    elapsed = perf_counter() - start
                    sizes = fit.masks.sum(axis=1)
                    assert np.count_nonzero(sizes == 0) == 1
                    assert (fit.masks[sizes == 1].sum(axis=0) == 1).all()
                    assert len(fit.masks) <= 1 + p + WIDTH * sum(p - j for j in range(1, DEPTH))
                    base = {"p": p, "n": n, "seed": seed}
                    best_evidence_by_k = [fit.log_evidence[sizes == k].max() for k in range(DEPTH + 1)]
                    relative = fit.log_evidence - fit.log_evidence.max()
                    for expected in PRIOR_SIZES:
                        prior = expected / p
                        weights = softmax(relative + sizes * np.log(prior / (1 - prior)))
                        if expected == 2:
                            np.testing.assert_allclose(weights, fit.posterior, atol=1e-12, rtol=1e-10)
                            np.testing.assert_allclose(
                                test_scaled @ (weights @ fit.coefficients) + weights @ fit.intercepts,
                                fit.predict(test_scaled), atol=1e-12, rtol=1e-10,
                            )
                        best = int(weights.argmax())
                        selected = np.flatnonzero(fit.masks[best])
                        top = test_scaled @ fit.coefficients[best] + fit.intercepts[best]
                        average = test_scaled @ (weights @ fit.coefficients) + weights @ fit.intercepts
                        trials.append(dict(
                            base, method="Beam", prior_size=expected, rmse=rmse(average, test_y),
                            top_rmse=rmse(top, test_y), k=len(selected), exact=tuple(selected) == (0, 1),
                            selected=" ".join(map(str, selected)),
                            best_evidence_k=int(np.argmax(best_evidence_by_k)),
                            **{f"best_log_evidence_k{k}": score for k, score in enumerate(best_evidence_by_k)},
                            visited=len(fit.masks), search_seconds=elapsed,
                        ))
                    alphas = np.logspace(-2.5, 0.5, 13)
                    folds = KFold(5, shuffle=True, random_state=int(rng(seed, 3, n).integers(2**32 - 1)))
                    for name, model, grid in (
                        ("Mean", DummyRegressor(), None),
                        ("Ridge", Ridge(), {"ridge__alpha": np.logspace(-4, 4, 17)}),
                        ("LASSO", Lasso(max_iter=20000, tol=1e-5), {"lasso__alpha": alphas}),
                        ("Elastic Net", ElasticNet(max_iter=20000, tol=1e-5),
                         {"elasticnet__alpha": alphas, "elasticnet__l1_ratio": (0.1, 0.5, 0.9)}),
                    ):
                        pipeline = make_pipeline(StandardScaler(), model)
                        estimator = (pipeline if grid is None else GridSearchCV(
                            pipeline, grid, cv=folds, scoring="neg_mean_squared_error",
                            n_jobs=1, error_score="raise",
                        ))
                        with warnings.catch_warnings(record=True) as caught:
                            warnings.simplefilter("always")
                            estimator.fit(x, y)
                        warning_rows.extend(dict(base, method=name, category=w.category.__name__,
                                                 message=str(w.message)) for w in caught)
                        result = dict(base, method=name, rmse=rmse(estimator.predict(test), test_y))
                        if grid is not None:
                            result["params"] = json.dumps(estimator.best_params_, sort_keys=True)
                        if name in {"LASSO", "Elastic Net"}:
                            selected = np.flatnonzero(abs(estimator.best_estimator_[-1].coef_) > 1e-8)
                            result.update(k=len(selected), exact=tuple(selected) == (0, 1),
                                          selected=" ".join(map(str, selected)))
                        trials.append(result)
            print(f"seed={seed} complete", flush=True)

    frame = pd.DataFrame(trials)
    frame.to_csv(output / "trials.csv", index=False)
    (output / "warnings.json").write_text(json.dumps(warning_rows, indent=2), encoding="utf-8")
    summary = summarize(frame)
    summary.to_csv(output / "summary.csv", index=False)
    return frame, summary, len(warning_rows)
