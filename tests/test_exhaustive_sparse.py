"""Contract tests for the bundled Co-Scientist exhaustive-search asset."""

import itertools
from pathlib import Path
import sys
import unittest

import matplotlib
import numpy as np
from scipy.special import softmax
from scipy.stats import multivariate_normal

matplotlib.use("Agg")

ASSETS = (
    Path(__file__).resolve().parents[1]
    / "skills/co-scientist/skills/co-scientist-ml-regression/assets"
)
sys.path.insert(0, str(ASSETS))
from exhaustive_sparse import fit_beam_search, fit_exhaustive


class ExhaustiveSparseTests(unittest.TestCase):
    def test_fit_matches_independent_gaussian_oracle(self):
        X = np.array([[0, 1, 2], [1, 2, 1], [2, 2, 0], [-1, 0, 3], [2, 3, 0]])
        y = np.array([1, 2, 3, -1, 4])
        noise, coef_sd, intercept_sd, prior = 0.8, 1.2, 2.0, 0.3
        fit = fit_exhaustive(
            X, y, noise_sd=noise, coefficient_sd=coef_sd,
            intercept_sd=intercept_sd, inclusion_prior=prior,
        )
        self.assertIsNotNone(fit, "A valid design must return exact subset fits")
        self.assertCountEqual(
            list(map(tuple, fit.masks)), list(itertools.product([False, True], repeat=3)),
        )
        holdout = np.array([[0.5, -1, 2], [2, 3, 1]])
        log_weights, predictions = [], []
        for i, mask in enumerate(fit.masks):
            A = np.column_stack((np.ones(len(y)), X[:, mask]))
            variance = np.diag([intercept_sd**2] + [coef_sd**2] * int(mask.sum()))
            covariance = noise**2 * np.eye(len(y)) + A @ variance @ A.T
            evidence = multivariate_normal.logpdf(y, cov=covariance)
            self.assertAlmostEqual(fit.log_evidence[i], evidence)
            mean = variance @ A.T @ np.linalg.solve(covariance, y)
            np.testing.assert_allclose(fit.coefficients[i, mask], mean[1:])
            np.testing.assert_array_equal(fit.coefficients[i, ~mask], 0)
            self.assertAlmostEqual(fit.intercepts[i], mean[0])
            log_weights.append(evidence + mask.sum() * np.log(prior) + (~mask).sum() * np.log1p(-prior))
            predictions.append(holdout[:, mask] @ mean[1:] + mean[0])
        posterior = softmax(log_weights)
        np.testing.assert_allclose(fit.posterior, posterior)
        np.testing.assert_allclose(fit.inclusion_probabilities, posterior @ fit.masks)
        np.testing.assert_allclose(fit.predict(holdout), posterior @ predictions)
        with self.assertRaises(ValueError):
            fit.predict(np.zeros((2, 2)))

    def test_uninformative_features_preserve_prior(self):
        fit = fit_exhaustive(np.zeros((4, 2)), [3, 3, 3, 3], noise_sd=1, inclusion_prior=0.8)
        self.assertIsNotNone(fit, "Uninformative columns must still be enumerated")
        np.testing.assert_allclose(fit.inclusion_probabilities, [0.8, 0.8])
        np.testing.assert_allclose(fit.posterior.sum(), 1)

    def test_rejects_invalid_inputs_before_search(self):
        X, y = np.ones((3, 1)), np.ones(3)
        for x, target, kwargs in [
            (np.ones((3, 16)), y, {}),
            (np.ones((3, 0)), y, {}),
            (np.ones((3, 1)) * np.nan, y, {}),
            (np.ones((3, 1)) * 1j, y, {}),
            (X, [1, 2, np.inf], {}),
            (X, [1, 2], {}),
            (X, y, {"noise_sd": 0}),
            (X, y, {"coefficient_sd": -1}),
            (X, y, {"intercept_sd": np.inf}),
            (X, y, {"inclusion_prior": 1}),
        ]:
            with self.subTest(shape=x.shape, hyperparameters=kwargs):
                with self.assertRaises(ValueError):
                    fit_exhaustive(x, target, **({"noise_sd": 1} | kwargs))

    def test_rejects_unrepresentable_scales(self):
        with self.assertRaisesRegex(ValueError, "rescale"):
            fit_exhaustive([[-1e308], [1e308], [1e308], [-1e308]], [0, 1, 2, 3], noise_sd=1)

        fit = fit_exhaustive([[-1], [1]], [-6, 6], noise_sd=0.1)
        with self.assertRaisesRegex(ValueError, "rescale"):
            fit.predict([[1e308]])

    def test_weight_diagram_orders_and_masks_models(self):
        fit = fit_exhaustive(np.zeros((4, 2)), [3, 3, 3, 3], noise_sd=1, inclusion_prior=0.8)
        self.assertIsNotNone(fit, "The diagram requires fitted subset models")
        from exhaustive_sparse import plot_weight_diagram
        from matplotlib import pyplot as plt

        fig = plot_weight_diagram(fit, ["a", "b"], limit=3)
        try:
            ax = fig.axes[0]
            matrix = ax.images[0].get_array()
            order = np.argsort(-fit.posterior, kind="stable")[:3]
            np.testing.assert_array_equal(np.ma.getmaskarray(matrix), ~fit.masks[order].T)
            np.testing.assert_array_equal(matrix.compressed(), 0)
            self.assertEqual([tick.get_text() for tick in ax.get_yticklabels()], ["a", "b"])
        finally:
            plt.close(fig)

    def test_beam_search_matches_oracle_on_visited_models(self):
        X = np.array([[0, 1, 2], [1, 2, 1], [2, 2, 0], [-1, 0, 3], [2, 3, 0]])
        y = np.array([1, 2, 3, -1, 4])
        noise, coef_sd, intercept_sd, prior = 0.8, 1.2, 2.0, 0.3
        holdout = np.array([[0.5, -1, 2], [2, 3, 1]])

        def oracle(subset):
            A = np.column_stack((np.ones(len(y)), X[:, subset]))
            variance = np.diag([intercept_sd**2] + [coef_sd**2] * len(subset))
            covariance = noise**2 * np.eye(len(y)) + A @ variance @ A.T
            mean = variance @ A.T @ np.linalg.solve(covariance, y)
            return multivariate_normal.logpdf(y, cov=covariance), holdout[:, subset] @ mean[1:] + mean[0]

        singletons = [(i,) for i in range(3)]
        best = max(singletons, key=lambda subset: oracle(subset)[0])
        expected = [(), *singletons, *(s for s in itertools.combinations(range(3), 2) if best[0] in s)]
        fit = fit_beam_search(
            X, y, noise_sd=noise, coefficient_sd=coef_sd, intercept_sd=intercept_sd,
            inclusion_prior=prior, beam_width=1, max_subset_size=2,
        )
        visited = [tuple(np.flatnonzero(mask)) for mask in fit.masks]
        self.assertCountEqual(visited, expected)
        evidence, predictions = map(np.array, zip(*(oracle(s) for s in visited)))
        counts = fit.masks.sum(axis=1)
        weights = softmax(evidence + counts * np.log(prior) + (3 - counts) * np.log1p(-prior))
        np.testing.assert_allclose(fit.log_evidence, evidence)
        np.testing.assert_allclose(fit.posterior, weights)
        np.testing.assert_allclose(fit.inclusion_probabilities, weights @ fit.masks)
        np.testing.assert_allclose(fit.predict(holdout), weights @ predictions)

    def test_beam_search_handles_500_unscreened_features(self):
        X = np.random.default_rng(42).standard_normal((80, 500))
        y = 2 * X[:, -1] - X[:, -3]
        fit = fit_beam_search(
            X, y, noise_sd=0.3, inclusion_prior=2 / 500, beam_width=2, max_subset_size=2,
        )
        sizes = fit.masks.sum(axis=1)
        np.testing.assert_array_equal(fit.masks[sizes == 1].sum(axis=0), np.ones(500))
        self.assertLessEqual(len(fit.masks), 1 + 500 + 2 * 499)
        np.testing.assert_array_equal(np.flatnonzero(fit.masks[fit.posterior.argmax()]), [497, 499])

    def test_beam_search_rejects_invalid_limits(self):
        X = np.ones((3, 1))
        for design, overrides, message in [
            (np.ones((3, 501)), {}, "1 to 500"),
            (X, {"max_subset_size": 0}, "max_subset_size"),
            (X, {"max_subset_size": 6}, "max_subset_size"),
            (X, {"beam_width": 9}, "beam_width"),
            (X, {"beam_width": 1.5}, "beam_width"),
            (X, {"beam_width": True}, "beam_width"),
            (X, {"inclusion_prior": 1}, "inclusion_prior"),
        ]:
            with self.subTest(shape=design.shape, overrides=overrides):
                settings = {"noise_sd": 1, "inclusion_prior": 0.1} | overrides
                with self.assertRaisesRegex(ValueError, message):
                    fit_beam_search(design, np.ones(3), **settings)
