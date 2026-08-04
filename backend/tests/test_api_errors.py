"""API paths that only appear when something is wrong or unusual.

`tests/test_api.py` covers the happy path against a real trained model.
This file covers what happens when the model is missing, when a caller sends
something odd, and the endpoints that exist for the frontend rather than for
prediction.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from src import config
from src.api import service
from src.api.main import app

client = TestClient(app)

VALID = {
    "gender": "F",
    "age": 34,
    "scheduled_at": "2016-05-02T09:15:00",
    "appointment_at": "2016-05-23T00:00:00",
    "neighbourhood": "JARDIM DA PENHA",
}

needs_model = pytest.mark.skipif(
    not config.MODEL_FILE.exists(),
    reason="No trained model. Run `python -m src.models.train` first.",
)


# --------------------------------------------------------------------------
# Behaviour when no model is present
# --------------------------------------------------------------------------
@pytest.fixture
def no_model(monkeypatch):
    """Simulate a deployment where the artifact was never committed."""
    def _raise(*args, **kwargs):
        raise service.ModelNotLoaded("No trained model at models/noshow_pipeline.joblib.")

    monkeypatch.setattr(service, "load_pipeline", _raise)
    yield


def test_health_reports_degraded_rather_than_failing(no_model):
    """The health check must answer even with no model, or the platform
    restart-loops the container instead of showing the real problem."""
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "degraded"
    assert body["model_loaded"] is False
    assert body["model_version"] is None


def test_predict_returns_503_not_500_when_the_model_is_missing(no_model):
    response = client.post("/predict", json=VALID)
    assert response.status_code == 503
    assert "model" in response.json()["detail"].lower()


def test_batch_returns_503_when_the_model_is_missing(no_model):
    response = client.post("/predict/batch", json={"appointments": [VALID]})
    assert response.status_code == 503


def test_model_info_returns_503_when_the_model_is_missing(no_model):
    assert client.get("/model/info").status_code == 503


def test_reference_returns_503_when_the_model_is_missing(no_model):
    assert client.get("/reference").status_code == 503


def test_the_503_message_says_how_to_fix_it(no_model):
    detail = client.post("/predict", json=VALID).json()["detail"]
    assert "train" in detail.lower()


# --------------------------------------------------------------------------
# Meta endpoints
# --------------------------------------------------------------------------
def test_root_points_at_the_docs():
    body = client.get("/").json()
    assert body["docs"] == "/docs"
    assert body["health"] == "/health"


def test_openapi_schema_is_generated():
    schema = client.get("/openapi.json").json()
    assert "/predict" in schema["paths"]
    assert "/predict/batch" in schema["paths"]


@needs_model
def test_reference_supplies_what_the_form_needs():
    body = client.get("/reference").json()
    assert len(body["neighbourhoods"]) > 10
    assert body["neighbourhoods"] == sorted(body["neighbourhoods"])
    assert "decision-support" in body["disclaimer"].lower()


@needs_model
def test_model_info_thresholds_are_ordered_and_in_range():
    body = client.get("/model/info").json()
    assert 0 < body["threshold_medium"] < body["threshold_high"] < 1
    assert 0 < body["base_rate"] < 1
    assert body["training_rows"] > 0


# --------------------------------------------------------------------------
# Input handling at the edges
# --------------------------------------------------------------------------
@needs_model
def test_lowercase_gender_is_accepted():
    assert client.post("/predict", json={**VALID, "gender": "f"}).status_code == 200


@needs_model
def test_a_timezone_aware_timestamp_is_accepted():
    payload = {
        **VALID,
        "scheduled_at": "2016-05-02T09:15:00+03:00",
        "appointment_at": "2016-05-23T00:00:00+03:00",
    }
    assert client.post("/predict", json=payload).status_code == 200


@needs_model
def test_a_same_day_booking_is_valid():
    payload = {
        **VALID,
        "scheduled_at": "2016-05-02T09:15:00",
        "appointment_at": "2016-05-02T14:00:00",
    }
    assert client.post("/predict", json=payload).status_code == 200


@needs_model
def test_an_appointment_more_than_a_year_out_is_rejected():
    payload = {**VALID, "appointment_at": "2018-05-23T00:00:00"}
    response = client.post("/predict", json=payload)
    assert response.status_code == 422
    assert "year" in str(response.json()["detail"]).lower()


@needs_model
def test_an_unseen_neighbourhood_still_scores():
    """Unknown categories become missing, which LightGBM handles."""
    response = client.post("/predict", json={**VALID, "neighbourhood": "ATLANTIS"})
    assert response.status_code == 200
    assert 0 <= response.json()["probability"] <= 1


@needs_model
def test_boundary_ages_are_accepted():
    for age in (0, 120):
        assert client.post("/predict", json={**VALID, "age": age}).status_code == 200


@needs_model
def test_the_maximum_handicap_level_is_accepted():
    assert client.post("/predict", json={**VALID, "handicap": 4}).status_code == 200


@needs_model
def test_an_overlong_reference_is_rejected():
    payload = {**VALID, "appointment_ref": "X" * 200}
    assert client.post("/predict", json=payload).status_code == 422


@needs_model
def test_a_wrongly_typed_field_is_rejected():
    assert client.post("/predict", json={**VALID, "age": "old"}).status_code == 422


@needs_model
def test_unknown_extra_fields_do_not_break_the_request():
    payload = {**VALID, "favourite_colour": "green"}
    assert client.post("/predict", json=payload).status_code == 200


@needs_model
def test_malformed_json_is_rejected_cleanly():
    response = client.post(
        "/predict", content="{not json", headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 422


@needs_model
def test_a_get_on_a_post_endpoint_is_rejected():
    assert client.get("/predict").status_code == 405


def test_an_unknown_path_returns_404():
    assert client.get("/nope").status_code == 404


# --------------------------------------------------------------------------
# Batch behaviour
# --------------------------------------------------------------------------
@needs_model
def test_a_large_batch_is_scored():
    payload = {"appointments": [VALID] * 200}
    body = client.post("/predict/batch", json=payload).json()
    assert body["count"] == 200
    assert body["summary"]["total"] == 200


@needs_model
def test_a_batch_over_the_limit_is_rejected():
    payload = {"appointments": [VALID] * 1001}
    assert client.post("/predict/batch", json=payload).status_code == 422


@needs_model
def test_batch_summary_arithmetic_is_consistent():
    payload = {
        "appointments": [
            VALID,
            {**VALID, "age": 20, "appointment_at": "2016-06-30T00:00:00"},
            {**VALID, "age": 75, "appointment_at": "2016-05-02T09:20:00"},
        ]
    }
    body = client.post("/predict/batch", json=payload).json()
    summary = body["summary"]
    expected = sum(p["probability"] for p in body["predictions"])

    assert summary["high"] + summary["medium"] + summary["low"] == summary["total"]
    assert summary["expected_no_shows"] == pytest.approx(expected, abs=0.05)
    assert summary["mean_risk"] == pytest.approx(expected / 3, abs=0.001)


@needs_model
def test_batch_preserves_input_order():
    payload = {
        "appointments": [
            {**VALID, "appointment_ref": "A"},
            {**VALID, "appointment_ref": "B"},
            {**VALID, "appointment_ref": "C"},
        ]
    }
    refs = [p["appointment_ref"] for p in
            client.post("/predict/batch", json=payload).json()["predictions"]]
    assert refs == ["A", "B", "C"]


# --------------------------------------------------------------------------
# CORS
# --------------------------------------------------------------------------
def test_a_localhost_origin_is_allowed_by_default():
    response = client.options(
        "/predict",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_an_arbitrary_origin_is_refused_by_default():
    response = client.options(
        "/predict",
        headers={
            "Origin": "https://somewhere-else.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert response.status_code == 400


# --------------------------------------------------------------------------
# The ValueError handler
# --------------------------------------------------------------------------
@needs_model
def test_a_value_error_from_deep_in_the_stack_becomes_a_422(monkeypatch):
    """Registered handlers are easy to write and never exercise.

    If a ValueError escapes from pandas or the feature builder, the caller
    should get a 422 naming the problem, not an opaque 500.
    """
    def _explode(*args, **kwargs):
        raise ValueError("neighbourhood contains an unsupported character")

    monkeypatch.setattr(service, "predict", _explode)

    response = client.post("/predict", json=VALID)
    assert response.status_code == 422
    body = response.json()
    assert body["error"] == "invalid_input"
    assert "unsupported character" in body["detail"]


@needs_model
def test_a_value_error_in_a_batch_is_also_handled(monkeypatch):
    def _explode(*args, **kwargs):
        raise ValueError("bad row")

    monkeypatch.setattr(service, "predict", _explode)
    assert client.post("/predict/batch", json={"appointments": [VALID]}).status_code == 422
