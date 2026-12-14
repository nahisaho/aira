"""Exact Bayesian subset regression for small design matrices."""

from collections.abc import Sequence
from dataclasses import dataclass

from matplotlib.figure import Figure
import numpy as np
from numpy.typing import ArrayLike, NDArray
from scipy.linalg import solve_triangular
from scipy.special import softmax

MAX_FEATURES = 15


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
class ExhaustiveFit:
    """Model rows are indexed by bitmask; column j corresponds to bit j."""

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
    design = _finite_real_array(X, "X")
    target = _finite_real_array(y, "y")
    if design.ndim != 2 or not 1 <= design.shape[1] <= MAX_FEATURES:
        raise ValueError(f"X must be a 2D design with 1 to {MAX_FEATURES} features")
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

    masks = (np.arange(1 << p)[:, None] & (1 << np.arange(p))) != 0
    relative_evidence = np.empty(len(masks))
    means = np.zeros((len(masks), p + 1))
    try:
        with np.errstate(over="raise", invalid="raise", divide="raise"):
            # Whiten noise and express coefficients in prior-SD units. Identity
            # rows give the Gaussian penalty even when X is rank deficient.
            design_with_intercept = np.column_stack((np.ones(n), design))
            data = np.column_stack((design_with_intercept * scales, target)) / noise_sd
            augmented = np.vstack((data, np.column_stack((np.eye(p + 1), np.zeros(p + 1)))))
            compressed = np.linalg.qr(augmented, mode="r")
            if not np.isfinite(compressed).all():
                raise FloatingPointError("Non-finite QR factor")
            # The last row contributes the same squared residual to every model.
            common = n * (np.log(2 * np.pi) + 2 * np.log(noise_sd)) + compressed[-1, -1] ** 2
            compressed[-1, -1] = 0
            for model, mask in enumerate(masks):
                selected = np.r_[0, 1 + np.flatnonzero(mask)]
                r = np.linalg.qr(compressed[:, np.r_[selected, p + 1]], mode="r")
                precision_factor = r[:-1, :-1]
                mean = solve_triangular(precision_factor, r[:-1, -1], check_finite=False)
                means[model, selected] = mean * scales[selected]
                relative_evidence[model] = (
                    -np.log(np.abs(precision_factor.diagonal())).sum() - 0.5 * r[-1, -1] ** 2
                )
            log_evidence = relative_evidence - 0.5 * common
            if not np.isfinite(log_evidence).all() or not np.isfinite(means).all():
                raise FloatingPointError("Non-finite subset fit")
    except (FloatingPointError, np.linalg.LinAlgError) as error:
        raise ValueError("Cannot fit at the supplied scales; rescale the data or priors") from error

    counts = masks.sum(axis=1)
    log_prior = counts * np.log(inclusion_prior) + (p - counts) * np.log1p(-inclusion_prior)
    posterior = softmax((relative_evidence - relative_evidence.max()) + log_prior)
    return ExhaustiveFit(masks, log_evidence, posterior, means[:, 0], means[:, 1:])


def plot_weight_diagram(
    fit: ExhaustiveFit, feature_names: Sequence[str], *, limit: int = 20
) -> Figure:
    """Plot top posterior models, with absent features gray and included zeros neutral."""
    from matplotlib import pyplot as plt

    if len(feature_names) != fit.masks.shape[1]:
        raise ValueError("Supply one name per training feature")
    if not isinstance(limit, (int, np.integer)) or not 1 <= limit <= 50:
        raise ValueError("limit must be an integer from 1 to 50")
    order = np.argsort(-fit.posterior, kind="stable")[:limit]
    weights = np.ma.array(fit.coefficients[order].T, mask=~fit.masks[order].T)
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
        xlabel="Subset ID: posterior probability",
        ylabel="Feature",
    )
    fig.colorbar(image, ax=ax, label="Posterior mean coefficient")
    return fig
