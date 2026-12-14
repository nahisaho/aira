"""Training-only pipelines using the unchanged synchronized exhaustive asset."""

from pathlib import Path
import sys

import numpy as np
from sklearn.base import BaseEstimator, RegressorMixin
from sklearn.dummy import DummyRegressor
from sklearn.linear_model import ElasticNet, Lasso, Ridge
from sklearn.model_selection import GridSearchCV
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from scripts.design import (
    L1_RATIOS, NOISE_SD, RIDGE_ALPHAS, SPARSE_ALPHAS,
)

ASSET = (Path(__file__).resolve().parents[1]
         / ".github/skills/co-scientist-ml-regression/assets/exhaustive_sparse.py")
sys.path.insert(0, str(ASSET.parent))
from exhaustive_sparse import fit_exhaustive  # noqa: E402


class ExhaustiveRegressor(RegressorMixin, BaseEstimator):
    """Fit all subsets; predict MAP and BMA means in a single test call."""

    def __init__(self, inclusion_prior=0.5):
        self.inclusion_prior = inclusion_prior

    def fit(self, X, y):
        """Fit on already training-standardized predictors; do not scale y."""
        self.fit_ = fit_exhaustive(
            X, y, noise_sd=NOISE_SD, coefficient_sd=1,
            intercept_sd=10, inclusion_prior=self.inclusion_prior,
        )
        self.map_id_ = int(np.argmax(self.fit_.posterior))
        return self

    def predict(self, X):
        """Return columns [MAP posterior-mean prediction, BMA prediction]."""
        fit = self.fit_
        map_prediction = X @ fit.coefficients[self.map_id_] + fit.intercepts[self.map_id_]
        return np.column_stack((map_prediction, fit.predict(X)))


def pipeline(model):
    """Place feature standardization inside every estimator pipeline."""
    return Pipeline([("scale", StandardScaler()), ("model", model)])


def searches(folds):
    """Create fixed-grid searches with identical precomputed training folds."""
    configurations = {
        "Mean": (DummyRegressor(strategy="mean"), None),
        "Ridge": (Ridge(), {"model__alpha": RIDGE_ALPHAS}),
        "Lasso": (Lasso(max_iter=100000, tol=1e-8, selection="cyclic"),
                  {"model__alpha": SPARSE_ALPHAS}),
        "ElasticNet": (
            ElasticNet(max_iter=100000, tol=1e-8, selection="cyclic"),
            {"model__alpha": SPARSE_ALPHAS, "model__l1_ratio": L1_RATIOS},
        ),
    }
    for name, (model, grid) in configurations.items():
        estimator = pipeline(model)
        if grid is not None:
            estimator = GridSearchCV(
                estimator, grid, cv=folds, scoring="neg_mean_squared_error",
                refit=True, n_jobs=1, error_score="raise", return_train_score=False,
            )
        yield name, estimator
