"""Tests for `src.models.pipeline` and `src.api.service`.

The pipeline object is the contract between training and serving: if it can
be saved, reloaded and still produce identical predictions, the API cannot
drift from what was evaluated.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from src import config
from src.api import service
from src.api.schemas import AppointmentIn
from src.features import engineering as fe
from src.models.pipeline import NoShowPipeline, _readable_value

pytestmark = pytest.mark.skipif(
    not config.MODEL_FILE.exists(),
    reason="No trained model. Run `python -m src.models.train` first.",
)


@pytest.fixture(scope="module")
def pipeline():
    service.load_pipeline.cache_clear()
    return service.load_pipeline()


def _appointment(**overrides):
    payload = {
        "gender": "F",
        "age": 34,
        "scheduled_at": "2016-05-02T09:15:00",
        "appointment_at": "2016-05-23T00:00:00",
        "neighbourhood": "JARDIM DA PENHA",
    }
    payload.update(overrides)
    return AppointmentIn(**payload)


# --------------------------------------------------------------------------
# Loading
# --------------------------------------------------------------------------
def test_a_missing_artifact_raises_a_named_error(tmp_path):
    service.load_pipeline.cache_clear()
    with pytest.raises(service.ModelNotLoaded, match="train"):
        service.load_pipeline(str(tmp_path / "absent.joblib"))
    service.load_pipeline.cache_clear()


def test_the_artifact_carries_everything_serving_needs(pipeline):
    assert pipeline.model is not None
    assert pipeline.calibrator is not None
    assert pipeline.categories
    assert 0 < pipeline.base_rate < 1
    assert pipeline.threshold_medium < pipeline.threshold_high
    assert pipeline.training_rows > 0


def test_the_artifact_survives_a_save_and_reload(pipeline, tmp_path):
    """A prediction must be identical after a round trip through disk."""
    import joblib

    frame = service.to_frame([_appointment()])
    before = pipeline.predict_proba(frame)

    path = tmp_path / "roundtrip.joblib"
    joblib.dump(pipeline, path)
    reloaded = joblib.load(path)

    np.testing.assert_allclose(before, reloaded.predict_proba(frame))


# --------------------------------------------------------------------------
# Probabilities and tiers
# --------------------------------------------------------------------------
def test_probabilities_stay_inside_zero_and_one(pipeline):
    frame = service.to_frame([
        _appointment(age=1),
        _appointment(age=118),
        _appointment(appointment_at="2016-05-02T10:00:00"),
        _appointment(prior_appointments=100, prior_no_shows=100),
    ])
    probabilities = pipeline.predict_proba(frame)
    assert probabilities.min() >= 0.0
    assert probabilities.max() <= 1.0


def test_tiers_follow_the_stored_thresholds(pipeline):
    assert pipeline.risk_tier(pipeline.threshold_high) == config.TIER_HIGH
    assert pipeline.risk_tier(pipeline.threshold_high + 0.01) == config.TIER_HIGH
    assert pipeline.risk_tier(pipeline.threshold_medium) == config.TIER_MEDIUM
    assert pipeline.risk_tier(pipeline.threshold_medium - 0.001) == config.TIER_LOW
    assert pipeline.risk_tier(0.0) == config.TIER_LOW
    assert pipeline.risk_tier(1.0) == config.TIER_HIGH


def test_an_uncalibrated_pipeline_returns_the_raw_score(pipeline):
    """The `calibrator is None` branch has to work for ablation runs."""
    bare = NoShowPipeline(
        model=pipeline.model,
        calibrator=None,
        categories=pipeline.categories,
        base_rate=pipeline.base_rate,
        threshold_high=pipeline.threshold_high,
        threshold_medium=pipeline.threshold_medium,
    )
    frame = service.to_frame([_appointment()])
    raw = bare.predict_proba(frame)
    assert 0.0 <= raw[0] <= 1.0
    # Calibration should actually change something.
    assert raw[0] != pytest.approx(pipeline.predict_proba(frame)[0], abs=1e-9)


def test_a_long_wait_scores_above_a_same_day_slot(pipeline):
    frame = service.to_frame([
        _appointment(appointment_at="2016-05-02T10:00:00"),
        _appointment(appointment_at="2016-06-20T00:00:00"),
    ])
    same_day, far_off = pipeline.predict_proba(frame)
    assert far_off > same_day


def test_a_poor_attendance_record_scores_above_a_clean_one(pipeline):
    frame = service.to_frame([
        _appointment(prior_appointments=10, prior_no_shows=0),
        _appointment(prior_appointments=10, prior_no_shows=9),
    ])
    clean, poor = pipeline.predict_proba(frame)
    assert poor > clean


# --------------------------------------------------------------------------
# Explanations
# --------------------------------------------------------------------------
def test_every_appointment_gets_its_own_explanation(pipeline):
    frame = service.to_frame([_appointment(), _appointment(age=70)])
    explanations = pipeline.explain(frame)
    assert len(explanations) == 2


def test_an_explanation_is_capped_and_ordered_by_strength(pipeline):
    factors = pipeline.explain(service.to_frame([_appointment()]), top_k=3)[0]
    assert len(factors) == 3
    magnitudes = [abs(f["contribution"]) for f in factors]
    assert magnitudes == sorted(magnitudes, reverse=True)


def test_factors_are_labelled_in_plain_language(pipeline):
    for factor in pipeline.explain(service.to_frame([_appointment()]))[0]:
        assert "_" not in factor["label"]
        assert factor["direction"] in {"increases", "decreases"}
        assert factor["value"]


def test_explanations_are_consistent_with_the_score(pipeline):
    """A far-future booking should surface lead time as a raising factor."""
    frame = service.to_frame([_appointment(appointment_at="2016-06-25T00:00:00")])
    factors = pipeline.explain(frame)[0]
    lead = next((f for f in factors if f["feature"] == "lead_days"), None)
    assert lead is not None
    assert lead["direction"] == "increases"


def test_info_reports_what_the_dashboard_shows(pipeline):
    info = pipeline.info()
    assert info["name"] == config.MODEL_NAME
    assert info["version"]
    assert info["trained_at"]
    assert set(info["metrics"]) >= {"pr_auc", "roc_auc", "precision", "recall"}


# --------------------------------------------------------------------------
# Value formatting
# --------------------------------------------------------------------------
@pytest.mark.parametrize(
    "name, value, expected",
    [
        ("lead_days", 0, "same day"),
        ("lead_days", 21, "21 days ahead"),
        ("prior_no_show_rate", 0.4, "40% missed"),
        ("sms_received", 1, "yes"),
        ("sms_received", 0, "no"),
        ("is_new_patient", 1, "yes"),
        ("is_female", 1, "female"),
        ("is_female", 0, "male"),
        ("age", 34, "34"),
        ("neighbourhood", "CENTRO", "CENTRO"),
    ],
)
def test_values_are_formatted_the_way_a_clerk_would_say_them(name, value, expected):
    assert _readable_value(name, value) == expected


def test_a_missing_value_is_described_not_shown_as_nan():
    assert _readable_value("neighbourhood", np.nan) == "not recorded"


def test_a_float_feature_is_rounded_for_display():
    assert _readable_value("some_ratio", 0.123456) == "0.12"


# --------------------------------------------------------------------------
# The service layer
# --------------------------------------------------------------------------
def test_the_api_payload_maps_onto_the_model_frame():
    frame = service.to_frame([_appointment(scholarship=True, handicap=2)])
    assert frame["gender"].iloc[0] == "F"
    assert frame["scholarship"].iloc[0] == 1
    assert frame["handicap"].iloc[0] == 2
    assert isinstance(frame["scheduled_at"].iloc[0], pd.Timestamp)


def test_predictions_carry_the_reference_they_arrived_with(pipeline):
    results = service.predict(
        [_appointment(appointment_ref="APT-9"), _appointment()], pipeline
    )
    assert results[0].appointment_ref == "APT-9"
    assert results[1].appointment_ref is None


def test_the_display_score_matches_the_probability(pipeline):
    result = service.predict([_appointment()], pipeline)[0]
    assert result.risk_score == round(result.probability * 100)


def test_the_summary_counts_every_tier(pipeline):
    results = service.predict([_appointment()] * 5, pipeline)
    summary = service.summarise(results)
    assert summary["high"] + summary["medium"] + summary["low"] == 5
    assert summary["total"] == 5


def test_an_empty_summary_does_not_divide_by_zero():
    assert service.summarise([])["mean_risk"] == 0.0


# --------------------------------------------------------------------------
# Raw file validation
# --------------------------------------------------------------------------
def test_a_truncated_csv_is_rejected_with_the_missing_columns_named(tmp_path):
    path = tmp_path / "broken.csv"
    path.write_text("PatientId,AppointmentID,Gender\n1,2,F\n")
    with pytest.raises(ValueError, match="missing expected columns"):
        fe.load_raw(path)


def test_the_error_lists_which_columns_are_absent(tmp_path):
    path = tmp_path / "broken.csv"
    path.write_text("PatientId,AppointmentID\n1,2\n")
    with pytest.raises(ValueError, match="No-show"):
        fe.load_raw(path)
