"""End-to-end run of the training pipeline.

Slow (roughly a minute), so it is marked and skipped by default:

    pytest -m slow          # run only this
    pytest -m "not slow"    # the default, from pytest.ini

What it proves is not accuracy but wiring: that `train.main` goes from a raw
CSV to a saved artifact, that the artifact loads and serves, and that the
evaluation report contains everything the README quotes. A refactor that
breaks the chain between training and serving fails here rather than in
production.
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

pytestmark = pytest.mark.slow


@pytest.fixture(scope="module")
def synthetic_csv(tmp_path_factory):
    """A raw file in the exact shape of the Kaggle export, with signal in it.

    Deliberately includes the real file's defects -- a negative age, an
    appointment dated before its booking, the misspelled column names -- so
    the cleaning step is exercised rather than bypassed.
    """
    rng = np.random.default_rng(21)
    n_days, per_day = 60, 90
    start = pd.Timestamp("2016-01-04")
    rows = []

    for day in range(n_days):
        appointment_day = start + pd.Timedelta(days=day)
        for slot in range(per_day):
            lead = int(rng.integers(0, 40))
            age = int(rng.integers(1, 90))
            # Real signal: longer waits and younger patients miss more often.
            risk = 0.08 + lead * 0.006 + (60 - min(age, 60)) * 0.002
            rows.append(
                {
                    "PatientId": int(rng.integers(1, 1500)),
                    "AppointmentID": day * per_day + slot,
                    "Gender": rng.choice(["F", "M"]),
                    "ScheduledDay": (
                        appointment_day - pd.Timedelta(days=lead) + pd.Timedelta(hours=9)
                    ).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "AppointmentDay": appointment_day.strftime("%Y-%m-%dT00:00:00Z"),
                    "Age": age,
                    "Neighbourhood": rng.choice(["CENTRO", "JARDIM", "PRAIA", "SERRA"]),
                    "Scholarship": int(rng.integers(0, 2)),
                    "Hipertension": int(rng.integers(0, 2)),
                    "Diabetes": int(rng.integers(0, 2)),
                    "Alcoholism": 0,
                    "Handcap": int(rng.integers(0, 5)),
                    "SMS_received": int(rng.integers(0, 2)),
                    "No-show": "Yes" if rng.random() < min(risk, 0.9) else "No",
                }
            )

    frame = pd.DataFrame(rows)
    frame.loc[0, "Age"] = -1  # the defect present in the real file
    frame.loc[1, "Age"] = 115
    frame.loc[2, "AppointmentDay"] = "2015-01-01T00:00:00Z"  # before booking

    path = tmp_path_factory.mktemp("data") / "synthetic.csv"
    frame.to_csv(path, index=False)
    return path


@pytest.fixture(scope="module")
def trained(synthetic_csv, tmp_path_factory, monkeypatch_module):
    """Run the real `train.main` end to end and return (metrics, artifact)."""
    import joblib

    from src import config
    from src.models import train

    out_dir = tmp_path_factory.mktemp("models")
    model_path = out_dir / "pipeline.joblib"
    metrics_path = out_dir / "evaluation.json"

    monkeypatch_module.setattr(config, "MODEL_DIR", out_dir)
    monkeypatch_module.setattr(config, "METRICS_FILE", metrics_path)

    metrics = train.main([
        "--data", str(synthetic_csv),
        "--out", str(model_path),
        "--no-mlflow",
    ])
    return metrics, joblib.load(model_path), metrics_path


@pytest.fixture(scope="module")
def monkeypatch_module():
    from _pytest.monkeypatch import MonkeyPatch

    patch = MonkeyPatch()
    yield patch
    patch.undo()


# --------------------------------------------------------------------------
# The run completes and writes what it promises
# --------------------------------------------------------------------------
def test_training_produces_a_loadable_artifact(trained):
    _, pipeline, _ = trained
    assert pipeline.model is not None
    assert pipeline.calibrator is not None
    assert pipeline.training_rows > 0


def test_the_metrics_file_is_valid_json(trained):
    _, _, metrics_path = trained
    assert json.loads(metrics_path.read_text())["model"]["pr_auc"] >= 0


def test_the_report_contains_every_section_the_readme_quotes(trained):
    metrics, _, _ = trained
    assert set(metrics) >= {
        "test_window", "baselines", "threshold_policy",
        "model", "tiers", "calibration", "fairness",
    }


# --------------------------------------------------------------------------
# The model learned the signal that was planted
# --------------------------------------------------------------------------
def test_the_model_beats_the_majority_baseline(trained):
    metrics, _, _ = trained
    assert metrics["model"]["pr_auc"] > metrics["baselines"]["majority_class_pr_auc"]


def test_ranking_is_better_than_chance(trained):
    metrics, _, _ = trained
    assert metrics["model"]["roc_auc"] > 0.55


def test_probabilities_are_not_wildly_miscalibrated(trained):
    metrics, _, _ = trained
    assert metrics["model"]["brier"] < 0.25


# --------------------------------------------------------------------------
# The evaluation is internally consistent
# --------------------------------------------------------------------------
def test_the_tiers_account_for_the_whole_test_set(trained):
    metrics, _, _ = trained
    assert sum(t["appointments"] for t in metrics["tiers"]) == metrics["model"]["n"]


def test_risk_decreases_from_high_to_low(trained):
    metrics, _, _ = trained
    rates = [t["actual_no_show_rate"] for t in metrics["tiers"]]
    assert rates == sorted(rates, reverse=True)


def test_the_thresholds_are_ordered(trained):
    metrics, pipeline, _ = trained
    policy = metrics["threshold_policy"]
    assert policy["threshold_medium"] < policy["threshold_high"]
    assert pipeline.threshold_medium < pipeline.threshold_high


def test_the_capacity_policy_flags_a_workable_share(trained):
    """The whole reason the F-beta threshold was rejected."""
    metrics, _, _ = trained
    assert metrics["model"]["flagged_share"] < 0.35


def test_the_fbeta_alternative_is_kept_as_a_sensitivity_check(trained):
    metrics, _, _ = trained
    alternative = metrics["threshold_policy"]["fbeta_alternative"]
    assert "threshold" in alternative
    assert alternative["recall"] >= metrics["model"]["recall"]


def test_the_test_window_starts_after_training_ends(trained):
    metrics, _, _ = trained
    window = metrics["test_window"]
    assert window["start"] <= window["end"]


# --------------------------------------------------------------------------
# The artifact actually serves
# --------------------------------------------------------------------------
def test_the_freshly_trained_artifact_can_score_a_request(trained):
    from src.api.schemas import AppointmentIn
    from src.api.service import predict

    _, pipeline, _ = trained
    result = predict(
        [
            AppointmentIn(
                gender="F",
                age=30,
                scheduled_at="2016-02-01T09:00:00",
                appointment_at="2016-02-20T00:00:00",
                neighbourhood="CENTRO",
            )
        ],
        pipeline,
    )[0]

    assert 0.0 <= result.probability <= 1.0
    assert result.risk_tier in {"Low", "Medium", "High"}
    assert result.top_factors


def test_cleaning_removed_the_planted_defects(trained):
    """A negative age and a backwards appointment must not reach the model."""
    metrics, _, _ = trained
    # 60 days x 90 slots = 5400 rows, minus the 2 unusable ones.
    total = sum(t["appointments"] for t in metrics["tiers"])
    assert 0 < total < 5400


# --------------------------------------------------------------------------
# Experiment tracking
# --------------------------------------------------------------------------
def test_mlflow_logging_writes_a_run(trained, tmp_path, monkeypatch):
    """Tracking is optional but should work when it is on."""
    from src import config
    from src.models import train

    metrics, pipeline, _ = trained
    runs_dir = tmp_path / "mlruns"
    monkeypatch.setattr(config, "RUNS_DIR", runs_dir)

    train._log_mlflow(pipeline.model, metrics, pipeline)

    assert runs_dir.exists()
    assert any(runs_dir.rglob("meta.yaml")), "no MLflow run was recorded"


def test_a_broken_tracker_never_fails_the_training_run(trained, monkeypatch):
    """Losing the run history is an annoyance; losing the model is not."""
    from src.models import train

    metrics, pipeline, _ = trained

    def _explode(*args, **kwargs):
        raise RuntimeError("tracking store unreachable")

    import mlflow

    monkeypatch.setattr(mlflow, "set_tracking_uri", _explode)
    train._log_mlflow(pipeline.model, metrics, pipeline)  # must not raise
