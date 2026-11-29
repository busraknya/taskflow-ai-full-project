from typing import Dict, List, Optional

import numpy as np
import sklearn
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

# Required simple baseline: a few features with a linear model.
BASELINE_LR_FEATURES = [
    "hours_to_deadline",
    "status_todo",
    "status_in_progress",
    "status_in_review",
    "priority",
    "assignee_open_tasks",
]

EPSILON = 1e-6


class BaseRateModel:
    """Predicts the training positive rate for every task."""

    name = "base_rate"

    def fit(self, X, y, sample_weight):
        self.rate_ = float(np.average(y, weights=sample_weight))
        return self

    def raw(self, X):
        return np.full(len(X), self.rate_)


class BaselineLogisticRegression:
    name = "baseline_logistic_regression"

    def __init__(self, feature_names: List[str]):
        self.columns = [feature_names.index(f) for f in BASELINE_LR_FEATURES]

    def fit(self, X, y, sample_weight):
        self.model_ = make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000))
        self.model_.fit(X[:, self.columns], y, logisticregression__sample_weight=sample_weight)
        return self

    def raw(self, X):
        return self.model_.predict_proba(X[:, self.columns])[:, 1]


class GradientBoostingCandidate:
    """Primary candidate; shallow trees and large leaves for small data."""

    name = "hist_gradient_boosting"

    def __init__(self, seed: int):
        self.seed = seed

    def fit(self, X, y, sample_weight):
        self.model_ = HistGradientBoostingClassifier(
            max_depth=3,
            learning_rate=0.05,
            max_iter=200,
            min_samples_leaf=20,
            l2_regularization=1.0,
            early_stopping=False,
            random_state=self.seed,
        )
        self.model_.fit(X, y, sample_weight=sample_weight)
        return self

    def raw(self, X):
        return self.model_.predict_proba(X)[:, 1]


class PlattCalibrator:
    """Sigmoid calibration fitted on held-out data (robust on small sets)."""

    def fit(self, raw, y, sample_weight):
        self.model_ = LogisticRegression(C=1e4, max_iter=1000)
        self.model_.fit(_logit(raw).reshape(-1, 1), y, sample_weight=sample_weight)
        return self

    def transform(self, raw):
        return self.model_.predict_proba(_logit(raw).reshape(-1, 1))[:, 1]


def _logit(p):
    p = np.clip(np.asarray(p, dtype=float), EPSILON, 1 - EPSILON)
    return np.log(p / (1 - p))


class ModelBundle:
    """
    What the ML service loads: a fitted estimator plus calibration, the
    feature contract it was trained on, the owning workspace and the
    thresholds chosen on held-out data. See main.validate_model.
    """

    def __init__(
        self,
        estimator,
        calibrator: Optional[PlattCalibrator],
        feature_names: List[str],
        feature_spec_version: str,
        model_version: str,
        workspace_id: str,
        thresholds: Dict[str, float],
        calibrated: bool,
        reference: Optional[Dict[str, float]] = None,
    ):
        self.estimator = estimator
        self.calibrator = calibrator
        self.feature_names = list(feature_names)
        self.feature_spec_version = feature_spec_version
        self.model_version = model_version
        self.workspace_id = workspace_id
        self.thresholds = dict(thresholds)
        self.calibrated = bool(calibrated)
        # Median of each feature on the training rows: the "typical task"
        # used to explain predictions (see explain_rows). None for bundles
        # trained before explanations existed; they return no factors.
        self.reference = dict(reference) if reference else None
        self.sklearn_version = sklearn.__version__

    def predict_proba(self, X):
        raw = self.estimator.raw(np.asarray(X, dtype=float))
        p = self.calibrator.transform(raw) if self.calibrator else raw
        return np.column_stack([1 - p, p])


# A factor is reported only if moving it to its typical value lowers the
# predicted probability by at least this much (absolute).
MIN_FACTOR_EFFECT = 0.01
MAX_FACTORS = 3


def explain_rows(bundle, X, probabilities):
    """
    Local, model-agnostic explanation of each prediction: every feature is
    set, one at a time, to its typical (training median) value and the drop
    in predicted probability is measured. The features whose real value
    raises the risk most are returned, strongest first. The numbers come
    from the model itself; nothing is invented.
    """
    reference = getattr(bundle, "reference", None)
    X = np.asarray(X, dtype=float)
    if not reference or len(X) == 0:
        return [[] for _ in range(len(X))]
    names = bundle.feature_names
    ref = np.array([reference[name] for name in names], dtype=float)
    n_rows, n_features = X.shape
    # One batch: for each row, n_features copies with a single feature reset.
    perturbed = np.repeat(X, n_features, axis=0)
    idx = np.arange(n_rows * n_features)
    perturbed[idx, np.tile(np.arange(n_features), n_rows)] = np.tile(ref, n_rows)
    p_reset = np.asarray(bundle.predict_proba(perturbed))[:, -1].reshape(n_rows, n_features)
    effects = np.asarray(probabilities, dtype=float).reshape(-1, 1) - p_reset
    explanations = []
    for i in range(n_rows):
        order = np.argsort(-effects[i])
        factors = []
        for j in order[:MAX_FACTORS]:
            if effects[i, j] < MIN_FACTOR_EFFECT or X[i, j] == ref[j]:
                break
            factors.append(
                {
                    "feature": names[j],
                    "value": float(X[i, j]),
                    "typical": float(ref[j]),
                    "effect": round(float(effects[i, j]), 4),
                }
            )
        explanations.append(factors)
    return explanations
