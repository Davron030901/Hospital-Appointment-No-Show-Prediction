"""API tests.

These run against the real trained artifact, so they double as a check that
the saved model is loadable and self-consistent. If no model has been
trained yet the whole module is skipped with an actionable message.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from src import config
from src.api.main import app

pytestmark = pytest.mark.skipif(
    not config.MODEL_FILE.exists(),
    reason="No trained model. Run `python -m src.models.train` first.",
)

client = TestClient(app)


VALID = {
    "appointment_ref": "APT-1",
    "gender": "F",
    "age": 34,
    "scheduled_at": "2016-05-02T09:15:00",
    "appointment_at": "2016-05-23T00:00:00",
    "neighbourhood": "JARDIM DA PENHA",
    "scholarship": False,
    "hypertension": False,
    "diabetes": False,
    "alcoholism": False,
    "handicap": 0,
    "sms_received": False,
    "prior_appointments": 4,
    "prior_no_shows": 2,
}


# --------------------------------------------------------------------------
# Meta
# --------------------------------------------------------------------------
def test_health_reports_a_loaded_model():
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["model_loaded"] is True


def test_model_info_exposes_version_and_metrics():
    body = client.get("/model/info").json()
    assert body["version"]
    assert body["trained_at"]
    assert "pr_auc" in body["metrics"]
    assert 0 < body["threshold_medium"] < body["threshold_high"] < 1


def test_reference_lists_neighbourhoods():
    body = client.get("/reference").json()
    assert len(body["neighbourhoods"]) > 10
    assert body["tiers"] == ["High", "Medium", "Low"]


# --------------------------------------------------------------------------
# Happy path
# --------------------------------------------------------------------------
def test_predict_returns_a_usable_risk():
    body = client.post("/predict", json=VALID).json()
    assert 0.0 <= body["probability"] <= 1.0
    assert body["risk_score"] == round(body["probability"] * 100)
    assert body["risk_tier"] in {"Low", "Medium", "High"}
    assert body["appointment_ref"] == "APT-1"


def test_prediction_carries_the_disclaimer():
    body = client.post("/predict", json=VALID).json()
    assert "decision-support" in body["disclaimer"].lower()


def test_top_factors_are_human_readable():
    factors = client.post("/predict", json=VALID).json()["top_factors"]
    assert 1 <= len(factors) <= 4
    for factor in factors:
        assert factor["label"] != factor["feature"]  # plain language, not a column name
        assert factor["direction"] in {"increases", "decreases"}


def test_tier_matches_the_returned_thresholds():
    body = client.post("/predict", json=VALID).json()
    p, hi, med = body["probability"], body["threshold_high"], body["threshold_medium"]
    expected = "High" if p >= hi else "Medium" if p >= med else "Low"
    assert body["risk_tier"] == expected


def test_optional_fields_may_be_omitted():
    minimal = {
        "gender": "M",
        "age": 50,
        "scheduled_at": "2016-05-02T09:15:00",
        "appointment_at": "2016-05-10T00:00:00",
        "neighbourhood": "CENTRO",
    }
    assert client.post("/predict", json=minimal).status_code == 200


def test_a_long_wait_scores_higher_than_a_same_day_slot():
    """Sanity check on the strongest known signal in this dataset."""
    same_day = {**VALID, "appointment_at": "2016-05-02T00:00:00"}
    far_off = {**VALID, "appointment_at": "2016-06-20T00:00:00"}
    p_same = client.post("/predict", json=same_day).json()["probability"]
    p_far = client.post("/predict", json=far_off).json()["probability"]
    assert p_far > p_same


# --------------------------------------------------------------------------
# Invalid input -> 4xx, never 500
# --------------------------------------------------------------------------
@pytest.mark.parametrize(
    "field, value",
    [
        ("age", -5),
        ("age", 500),
        ("gender", "unknown"),
        ("handicap", 9),
        ("prior_appointments", -1),
        ("scheduled_at", "not-a-date"),
        ("neighbourhood", ""),
    ],
)
def test_out_of_range_values_are_rejected(field, value):
    response = client.post("/predict", json={**VALID, field: value})
    assert response.status_code == 422


def test_appointment_before_booking_is_rejected():
    payload = {**VALID, "scheduled_at": "2016-05-25T09:00:00",
               "appointment_at": "2016-05-20T00:00:00"}
    assert client.post("/predict", json=payload).status_code == 422


def test_more_misses_than_appointments_is_rejected():
    payload = {**VALID, "prior_appointments": 1, "prior_no_shows": 5}
    assert client.post("/predict", json=payload).status_code == 422


def test_missing_required_field_is_rejected():
    payload = {k: v for k, v in VALID.items() if k != "age"}
    assert client.post("/predict", json=payload).status_code == 422


def test_empty_body_is_rejected():
    assert client.post("/predict", json={}).status_code == 422


# --------------------------------------------------------------------------
# Batch
# --------------------------------------------------------------------------
def test_batch_scores_every_appointment_and_summarises():
    payload = {"appointments": [VALID, {**VALID, "appointment_ref": "APT-2", "age": 70}]}
    body = client.post("/predict/batch", json=payload).json()
    assert body["count"] == 2
    assert len(body["predictions"]) == 2
    summary = body["summary"]
    assert summary["high"] + summary["medium"] + summary["low"] == 2
    assert summary["total"] == 2


def test_batch_rejects_an_empty_list():
    assert client.post("/predict/batch", json={"appointments": []}).status_code == 422


def test_one_bad_row_rejects_the_whole_batch():
    payload = {"appointments": [VALID, {**VALID, "age": -3}]}
    assert client.post("/predict/batch", json=payload).status_code == 422


def test_batch_matches_single_prediction():
    single = client.post("/predict", json=VALID).json()["probability"]
    batch = client.post("/predict/batch", json={"appointments": [VALID]}).json()
    assert batch["predictions"][0]["probability"] == single
