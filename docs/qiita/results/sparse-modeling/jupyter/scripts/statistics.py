"""Seed-level descriptive uncertainty and paired, multiplicity-aware comparisons."""

import numpy as np
import pandas as pd
from scipy.stats import norm, shapiro


def bootstrap_mean(values, rng, draws=10000):
    """Return a percentile seed-bootstrap interval for an arithmetic mean."""
    values = np.asarray(values, dtype=float)
    samples = rng.choice(values, (draws, len(values)), replace=True).mean(axis=1)
    return np.quantile(samples, [0.025, 0.975])


def wilson(successes, total):
    """Return a Wilson interval for a binomial success proportion."""
    z = norm.ppf(0.975)
    fraction = successes / total
    denominator = 1 + z * z / total
    center = (fraction + z * z / (2 * total)) / denominator
    half = z * np.sqrt(fraction * (1 - fraction) / total + z * z / (4 * total**2)) / denominator
    return center - half, center + half


def summarize(trials):
    """Summarize RMSE, model size and exact recovery without dropping failures."""
    generator = np.random.default_rng(20261215)
    rows = []
    for (n, method, prior), group in trials.groupby(["n", "method", "prior"], dropna=False):
        low, high = bootstrap_mean(group.rmse, generator)
        row = dict(n=n, method=method, prior=prior, trials=len(group),
                   rmse_mean=group.rmse.mean(), rmse_sd=group.rmse.std(ddof=1),
                   rmse_ci_low=low, rmse_ci_high=high)
        if group.k.notna().all():
            successes = int(group.exact_recovery.sum())
            recovery_low, recovery_high = wilson(successes, len(group))
            k_low, k_high = bootstrap_mean(group.k, generator)
            row.update(
                k_mean=group.k.mean(), k_sd=group.k.std(ddof=1),
                k_ci_low=k_low, k_ci_high=k_high,
                recovery_successes=successes, recovery_rate=successes / len(group),
                recovery_ci_low=recovery_low, recovery_ci_high=recovery_high,
            )
        rows.append(row)
    return pd.DataFrame(rows)


def paired_comparisons(trials):
    """Compare BMA(.5) RMSE to each baseline using seed-paired sign flips."""
    generator = np.random.default_rng(20261216)
    primary = trials[(trials.prior.isna()) | (trials.prior == 0.5)]
    rows = []
    for n, group in primary.groupby("n"):
        wide = group.pivot(index="seed", columns="method", values="rmse")
        for comparator in ("MAP", "Mean", "Ridge", "Lasso", "ElasticNet"):
            delta = (wide.BMA - wide[comparator]).to_numpy()
            interval = bootstrap_mean(delta, generator)
            flips = generator.choice([-1, 1], size=(19999, len(delta)))
            simulated = np.abs((flips * delta).mean(axis=1))
            p = (1 + np.sum(simulated >= abs(delta.mean()))) / 20000
            rows.append(dict(
                n=n, contrast=f"BMA-{comparator}", difference=delta.mean(),
                difference_ci_low=interval[0], difference_ci_high=interval[1],
                paired_dz=delta.mean() / delta.std(ddof=1),
                shapiro_p=shapiro(delta).pvalue, permutation_p=p,
            ))
    result = pd.DataFrame(rows)
    order = np.argsort(result.permutation_p.to_numpy())
    adjusted = np.maximum.accumulate(
        result.permutation_p.to_numpy()[order] * np.arange(len(result), 0, -1))
    result.loc[result.index[order], "holm_p"] = np.minimum(adjusted, 1)
    return result


def sensitivity(trials):
    """Return paired BMA RMSE differences versus the prespecified middle prior."""
    generator = np.random.default_rng(20261217)
    rows = []
    for n, group in trials[trials.method == "BMA"].groupby("n"):
        wide = group.pivot(index="seed", columns="prior", values="rmse")
        for prior in (0.2, 0.8):
            delta = wide[prior] - wide[0.5]
            low, high = bootstrap_mean(delta, generator)
            rows.append(dict(n=n, prior=prior, difference=delta.mean(),
                             difference_sd=delta.std(ddof=1),
                             difference_ci_low=low, difference_ci_high=high))
    return pd.DataFrame(rows)
