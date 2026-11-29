import numpy as np

from training.models import ModelBundle, explain_rows

NAMES = ["hours_to_deadline", "assignee_open_tasks", "priority"]


class LinearRisk:
    """Fake estimator: risk rises with open tasks, falls with time left."""

    def raw(self, X):
        z = -0.05 * X[:, 0] + 0.4 * X[:, 1] - 2.0
        return 1 / (1 + np.exp(-z))


def bundle(reference=None):
    return ModelBundle(
        estimator=LinearRisk(),
        calibrator=None,
        feature_names=NAMES,
        feature_spec_version="tf-risk-v1",
        model_version="test",
        workspace_id="ws",
        thresholds={"medium": 0.3, "high": 0.6},
        calibrated=False,
        reference=reference,
    )


def test_names_the_features_that_raise_the_risk_strongest_first():
    b = bundle({"hours_to_deadline": 72.0, "assignee_open_tasks": 3.0, "priority": 1.0})
    X = np.array([[10.0, 14.0, 1.0]])
    p = b.predict_proba(X)[:, 1]
    [factors] = explain_rows(b, X, p)
    assert [f["feature"] for f in factors] == ["assignee_open_tasks", "hours_to_deadline"]
    assert factors[0]["value"] == 14.0 and factors[0]["typical"] == 3.0
    assert factors[0]["effect"] > factors[1]["effect"] > 0
    # Priority equals its typical value, so it is never a reason.
    assert "priority" not in [f["feature"] for f in factors]


def test_a_typical_task_has_no_factors():
    ref = {"hours_to_deadline": 72.0, "assignee_open_tasks": 3.0, "priority": 1.0}
    b = bundle(ref)
    X = np.array([[72.0, 3.0, 1.0]])
    assert explain_rows(b, X, b.predict_proba(X)[:, 1]) == [[]]


def test_models_without_reference_values_explain_nothing():
    b = bundle(None)
    X = np.array([[10.0, 14.0, 1.0], [5.0, 20.0, 3.0]])
    assert explain_rows(b, X, b.predict_proba(X)[:, 1]) == [[], []]
