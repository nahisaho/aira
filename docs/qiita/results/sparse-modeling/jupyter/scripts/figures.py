"""English-only publication panels from saved results, without model refitting."""

from pathlib import Path

import matplotlib
matplotlib.use("Agg")
from matplotlib import pyplot as plt
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]


def build_figure():
    """Return RMSE, MAP-size, recovery and BMA-prior panels from frozen tables."""
    summary = pd.read_csv(ROOT / "results/summary.csv")
    distribution = pd.read_csv(ROOT / "results/map_k_distribution.csv")
    fig, axes = plt.subplots(2, 2, figsize=(12, 9), layout="constrained")
    sizes = [30, 50, 700]
    positions = np.arange(3)
    colors = plt.get_cmap("viridis")(np.linspace(0.08, 0.9, 6))
    for offset, (method, color) in enumerate(zip(
            ["MAP", "BMA", "Ridge", "Lasso", "ElasticNet"], colors)):
        selected = summary[(summary.method == method)
                           & (summary.prior.isna() | (summary.prior == 0.5))]
        selected = selected.set_index("n").loc[sizes]
        axes[0, 0].errorbar(
            positions + (offset - 2) * 0.055, selected.rmse_mean,
            yerr=[selected.rmse_mean - selected.rmse_ci_low,
                  selected.rmse_ci_high - selected.rmse_mean],
            fmt="o", capsize=3, label=method, color=color,
        )
    axes[0, 0].set(title="A. Test prediction (mean with bootstrap CI)",
                   ylabel="Test RMSE", xticks=positions, xticklabels=sizes,
                   xlabel="Training sample size")
    axes[0, 0].legend(fontsize=8, ncol=2)
    axes[0, 0].text(0.02, 0.96, "Mean-only baseline omitted for readability;\nall results retained in tables.",
                    transform=axes[0, 0].transAxes, va="top", fontsize=8)
    bottom = np.zeros(3)
    for k, color in zip(range(9), plt.get_cmap("cividis")(np.linspace(0, 1, 9))):
        proportions = distribution[distribution.k == k].set_index("n").loc[sizes].proportion
        axes[0, 1].bar(positions, proportions, bottom=bottom, color=color,
                       label=f"K={k}", edgecolor="white", linewidth=0.4)
        bottom += proportions.to_numpy()
    axes[0, 1].set(title="B. MAP subset size (inclusion prior = 0.5)",
                   ylabel="Fraction of seeds", xticks=positions, xticklabels=sizes,
                   xlabel="Training sample size", ylim=(0, 1))
    axes[0, 1].legend(ncol=3, fontsize=8, loc="upper right")
    for offset, (method, color) in enumerate(zip(["MAP", "Lasso", "ElasticNet"], colors)):
        selected = summary[(summary.method == method)
                           & (summary.prior.isna() | (summary.prior == 0.5))]
        selected = selected.set_index("n").loc[sizes]
        axes[1, 0].errorbar(
            positions + (offset - 1) * 0.08, selected.recovery_rate,
            yerr=[selected.recovery_rate - selected.recovery_ci_low,
                  selected.recovery_ci_high - selected.recovery_rate],
            fmt="o", capsize=3, label=method, color=color,
        )
    axes[1, 0].set(title="C. Exact support recovery (Wilson CI)",
                   ylabel="Success proportion", xticks=positions, xticklabels=sizes,
                   xlabel="Training sample size", ylim=(-0.03, 1.03))
    axes[1, 0].legend(fontsize=8)
    for prior, color in zip([0.2, 0.5, 0.8], colors[[0, 2, 4]]):
        selected = summary[(summary.method == "BMA") & (summary.prior == prior)]
        selected = selected.set_index("n").loc[sizes]
        axes[1, 1].errorbar(positions, selected.rmse_mean, yerr=selected.rmse_sd,
                            marker="o", capsize=3, color=color, label=f"Inclusion prior {prior}")
    axes[1, 1].set(title="D. Prespecified BMA prior sensitivity (mean +/- SD)",
                   ylabel="Test RMSE", xticks=positions, xticklabels=sizes,
                   xlabel="Training sample size")
    axes[1, 1].legend(fontsize=8)
    fig.suptitle("Reduced synthetic experiment: 8 features, 20 independent coefficient draws",
                 fontsize=13)
    return fig
