"""Reproducible, independently streamed synthetic regression design."""

import hashlib
import numpy as np

FEATURES = 8
SAMPLE_SIZES = (700, 50, 30)
SEEDS = tuple(range(20))
TEST_SIZE = 1000
NOISE_SD = np.sqrt(0.1)
PRIORS = (0.2, 0.5, 0.8)
RIDGE_ALPHAS = np.logspace(-4, 4, 17)
SPARSE_ALPHAS = np.logspace(-4, 1, 21)
L1_RATIOS = (0.1, 0.5, 0.9)
THRESHOLD = 1e-8


def rng(seed, role, n=0):
    """Return a PCG64 stream keyed by seed, purpose, and sample size."""
    return np.random.default_rng(np.random.SeedSequence([seed, role, n]))


def make_data(seed, n):
    """Generate shared coefficients and mutually independent train/test arrays."""
    beta = np.zeros(FEATURES)
    beta[:2] = rng(seed, 0).standard_normal(2)
    train = rng(seed, 1, n)
    test = rng(seed, 2, n)
    x_train = train.standard_normal((n, FEATURES))
    y_train = x_train @ beta + train.normal(0, NOISE_SD, n)
    x_test = test.standard_normal((TEST_SIZE, FEATURES))
    y_test = x_test @ beta + test.normal(0, NOISE_SD, TEST_SIZE)
    return beta, x_train, y_train, x_test, y_test


def digest(*arrays):
    """Hash ordered float arrays, with shape and dtype, without exporting data."""
    result = hashlib.sha256()
    for array in arrays:
        result.update(str((array.shape, array.dtype.str)).encode())
        result.update(np.ascontiguousarray(array).tobytes())
    return result.hexdigest()
