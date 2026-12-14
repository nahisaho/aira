"""Exact and beam-search Bayesian subset regression with fixed priors."""

from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass

from matplotlib.figure import Figure
import numpy as np
from numpy.typing import ArrayLike, NDArray
from scipy.linalg import solve_triangular
from scipy.special import softmax

MAX_FEATURES = 15
MAX_BEAM_FEATURES = 500


def _finite_real_array(values: ArrayLike, name: str) -> NDArray[np.float64]:
    array = np.asarray(values)
    if np.iscomplexobj(array):
        raise ValueError(f"{name} must contain only finite real numbers")
    try:
        array = array.astype(np.float64, copy=False)
    except (TypeError, ValueError, OverflowError) as error:
        raise ValueError(f"{name} must contain only finite real numbers") from error
    if not np.isfinite(array).all():
        raise ValueError(f"{name} must contain only finite real numbers")
    return array


@dataclass(frozen=True)
class _SubsetFit:
    """Fits and normalized weights over the models represented by masks."""

    masks: NDArray[np.bool_]
    log_evidence: NDArray[np.float64]
    posterior: NDArray[np.float64]
    intercepts: NDArray[np.float64]
    coefficients: NDArray[np.float64]

    @property
    def inclusion_probabilities(self) -> NDArray[np.float64]:
        return self.posterior @ self.masks

    def predict(self, X: ArrayLike) -> NDArray[np.float64]:
        """Return the BMA predictive mean in the supplied feature order and units."""
        design = _finite_real_array(X, "X")
        if design.ndim != 2 or design.shape[1] != self.masks.shape[1]:
            raise ValueError("Prediction X must have the same columns as training X")
        with np.errstate(over="ignore", invalid="ignore"):
            prediction = design @ (self.posterior @ self.coefficients) + self.posterior @ self.intercepts
        if not np.isfinite(prediction).all():
            raise ValueError("Cannot predict at the supplied scales; rescale the data or priors")
        return prediction


@dataclass(frozen=True)
class ExhaustiveFit(_SubsetFit):
    """Model rows are indexed by bitmask; column j corresponds to bit j."""


@dataclass(frozen=True)
class BeamSearchFit(_SubsetFit):
    """Posterior weights, inclusion and predictions are conditional on visited models."""

    beam_width: int
    max_subset_size: int


@contextmanager
def _checked_scales() -> Iterator[None]:
    try:
        with np.errstate(over="raise", invalid="raise", divide="raise"):
            yield
    except (FloatingPointError, np.linalg.LinAlgError) as error:
        raise ValueError("Cannot fit at the supplied scales; rescale the data or priors") from error


def _prepare(X, y, noise_sd, coefficient_sd, intercept_sd, inclusion_prior, max_features):
    design = _finite_real_array(X, "X")
    target = _finite_real_array(y, "y")
    if design.ndim != 2 or not 1 <= design.shape[1] <= max_features:
        raise ValueError(f"X must be a 2D design with 1 to {max_features} features")
    n, p = design.shape
    if n == 0 or target.shape != (n,):
        raise ValueError("y must be a nonempty 1D response matching the rows of X")
    settings = _finite_real_array(
        [noise_sd, coefficient_sd, intercept_sd, inclusion_prior], "Prior and noise settings"
    )
    if settings.shape != (4,) or (settings[:3] <= 0).any() or not 0 < settings[3] < 1:
        raise ValueError("Standard deviations must be positive and 0 < inclusion_prior < 1")
    noise_sd, coefficient_sd, intercept_sd, inclusion_prior = settings
    scales = np.r_[intercept_sd, np.full(p, coefficient_sd)]
    # Identity rows give the Gaussian penalty even when X is rank deficient.
    design_with_intercept = np.column_stack((np.ones(n), design))
    data = np.column_stack((design_with_intercept * scales, target)) / noise_sd
    augmented = np.vstack((data, np.column_stack((np.eye(p + 1), np.zeros(p + 1)))))
    compressed = np.linalg.qr(augmented, mode="r")
    if not np.isfinite(compressed).all():
        raise FloatingPointError("Non-finite QR factor")
    # The last row contributes the same squared residual to every model.
    common = n * (np.log(2 * np.pi) + 2 * np.log(noise_sd)) + compressed[-1, -1] ** 2
    compressed[-1, -1] = 0
    return compressed, scales, common, inclusion_prior


def _fit_subset(compressed, scales, selected):
    r = np.linalg.qr(compressed[:, [*selected, len(scales)]], mode="r")
    precision_factor = r[:-1, :-1]
    mean = solve_triangular(precision_factor, r[:-1, -1], check_finite=False) * scales[selected]
    score = -np.log(np.abs(precision_factor.diagonal())).sum() - 0.5 * r[-1, -1] ** 2
    return score, mean


def _model_weights(relative_evidence, common, means, masks, inclusion_prior):
    log_evidence = relative_evidence - 0.5 * common
    if not np.isfinite(log_evidence).all() or not np.isfinite(means).all():
        raise FloatingPointError("Non-finite subset fit")
    counts = masks.sum(axis=1)
    log_prior = counts * np.log(inclusion_prior) + (masks.shape[1] - counts) * np.log1p(-inclusion_prior)
    posterior = softmax((relative_evidence - relative_evidence.max()) + log_prior)
    return log_evidence, posterior


def fit_exhaustive(
    X: ArrayLike,
    y: ArrayLike,
    *,
    noise_sd: float,
    coefficient_sd: float = 1.0,
    intercept_sd: float = 10.0,
    inclusion_prior: float = 0.5,
) -> ExhaustiveFit:
    """Fit every subset with an intercept and fixed Gaussian observation noise.

    Intercept and included coefficients have independent zero-mean Gaussian
    priors; each feature has the same independent Bernoulli inclusion prior.
    Fits use the input scale without implicit preprocessing or tuning.
    """
    with _checked_scales():
        compressed, scales, common, prior = _prepare(
            X, y, noise_sd, coefficient_sd, intercept_sd, inclusion_prior, MAX_FEATURES,
        )
        p = len(scales) - 1
        masks = (np.arange(1 << p)[:, None] & (1 << np.arange(p))) != 0
        relative_evidence = np.empty(len(masks))
        means = np.zeros((len(masks), p + 1))
        for model, mask in enumerate(masks):
            selected = np.r_[0, 1 + np.flatnonzero(mask)]
            relative_evidence[model], means[model, selected] = _fit_subset(compressed, scales, selected)
        log_evidence, posterior = _model_weights(relative_evidence, common, means, masks, prior)
    return ExhaustiveFit(masks, log_evidence, posterior, means[:, 0], means[:, 1:])


def fit_beam_search(
    X: ArrayLike,
    y: ArrayLike,
    *,
    noise_sd: float,
    inclusion_prior: float,
    coefficient_sd: float = 1.0,
    intercept_sd: float = 10.0,
    beam_width: int = 8,
    max_subset_size: int = 4,
) -> BeamSearchFit:
    """Fit visited subsets of up to 500 features, without feature screening.

    All singletons are scored. At each subsequent size, expand only the
    highest-evidence parents, resolving ties by feature order. Weights are
    normalized over visited subsets, not the full model space.
    """
    for name, value, limit in (("beam_width", beam_width, 8), ("max_subset_size", max_subset_size, 5)):
        if isinstance(value, (bool, np.bool_)) or not isinstance(value, (int, np.integer)) or not 1 <= value <= limit:
            raise ValueError(f"{name} must be an integer from 1 to {limit}")

    with _checked_scales():
        compressed, scales, common, prior = _prepare(
            X, y, noise_sd, coefficient_sd, intercept_sd, inclusion_prior, MAX_BEAM_FEATURES,
        )
        p = len(scales) - 1
        depth = min(max_subset_size, p)
        level: list[tuple[int, ...]] = [()]
        visited = []
        for size in range(depth + 1):
            scored = []
            for subset in level:
                # The intercept is column zero in the compressed design.
                selected = [0, *(j + 1 for j in subset)]
                score, mean = _fit_subset(compressed, scales, selected)
                scored.append((score, subset))
                visited.append((subset, selected, score, mean))
            if size < depth:
                parents = sorted(scored, key=lambda row: (-row[0], row[1]))[:beam_width]
                level = sorted({
                    tuple(sorted((*subset, j)))
                    for _, subset in parents for j in range(p) if j not in subset
                })

        masks = np.zeros((len(visited), p), dtype=bool)
        relative_evidence = np.empty(len(visited))
        means = np.zeros((len(visited), p + 1))
        for row, (subset, selected, score, mean) in enumerate(visited):
            masks[row, list(subset)] = True
            relative_evidence[row] = score
            means[row, selected] = mean
        log_evidence, posterior = _model_weights(relative_evidence, common, means, masks, prior)
    return BeamSearchFit(masks, log_evidence, posterior, means[:, 0], means[:, 1:], beam_width, depth)


def plot_weight_diagram(
    fit: ExhaustiveFit | BeamSearchFit, feature_names: Sequence[str], *, limit: int = 20
) -> Figure:
    """Plot top posterior models, with absent features gray and included zeros neutral."""
    from matplotlib import pyplot as plt

    if len(feature_names) != fit.masks.shape[1]:
        raise ValueError("Supply one name per training feature")
    if not isinstance(limit, (int, np.integer)) or not 1 <= limit <= 50:
        raise ValueError("limit must be an integer from 1 to 50")
    order = np.argsort(-fit.posterior, kind="stable")[:limit]
    weights = np.ma.array(fit.coefficients[order].T, mask=~fit.masks[order].T)
    conditional = isinstance(fit, BeamSearchFit)
    if conditional:
        shown = fit.masks[order].any(axis=0)
        feature_names = [name for name, display in zip(feature_names, shown) if display]
        weights = weights[shown] if feature_names else np.ma.masked_all((1, len(order)))
        feature_names = feature_names or ["Intercept-only model"]
    bound = float(np.max(np.abs(fit.coefficients[order]))) or 1.0
    fig, ax = plt.subplots(
        figsize=(max(6, 0.55 * len(order)), max(3.5, 0.38 * len(feature_names) + 2)),
        layout="constrained",
    )
    image = ax.imshow(
        weights, cmap=plt.get_cmap("RdBu_r").with_extremes(bad="#bdbdbd"),
        vmin=-bound, vmax=bound, aspect="auto", interpolation="nearest",
    )
    ax.set_xticks(
        np.arange(len(order)),
        [f"{i}: {fit.posterior[i]:.2%}" for i in order],
        rotation=45, ha="right",
    )
    ax.set_yticks(np.arange(len(feature_names)), feature_names)
    ax.set(
        title="Weight Diagram (gray = excluded)",
        xlabel="Subset ID: visited-model weight" if conditional else "Subset ID: posterior probability",
        ylabel="Feature",
    )
    fig.colorbar(image, ax=ax, label="Posterior mean coefficient")
    return fig
