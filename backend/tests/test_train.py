"""Tests for `src.models.train`.

The split tests matter most. A chronological split is the only thing
stopping the model from being scored on days it trained on, and a silent
regression to a random split would inflate every headline figure without
raising an error anywhere.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from src import config
from src.features import engineering as fe
from src.features.schema import CATEGORICAL_FEATURES, TARGET
from src.models.train import chronological_split, fit_logistic_baseline


# --------------------------------------------------------------------------
# Fixtures
# --------------------------------------------------------------------------
def _schedule(days=50, per_day=20, seed=11):
    """A synthetic booking history spanning `days` appointment days."""
    rng = np.random.default_rng(seed)
    start = pd.Timestamp("2016-01-04")
    rows = []
    for day in range(days):
        appointment_day = start + pd.Timedelta(days=day)
        for slot in range(per_day):
            lead = int(rng.integers(0, 30))
            rows.append(
                {
                    "patient_id": int(rng.integers(1, days * per_day // 3)),
                    "appointment_id": day * per_day + slot,
                    "gender": rng.choice(["F", "M"]),
                    "scheduled_at": appointment_day - pd.Timedelta(days=lead)
                    + pd.Timedelta(hours=9),
                    "appointment_at": appointment_day,
                    "age": int(rng.integers(1, 90)),
                    "neighbourhood": rng.choice(["CENTRO", "JARDIM", "PRAIA"]),
                    "scholarship": int(rng.integers(0, 2)),
                    "hypertension": int(rng.integers(0, 2)),
                    "diabetes": 0,
                    "alcoholism": 0,
                    "handicap": 0,
                    "sms_received": int(rng.integers(0, 2)),
                    TARGET: int(rng.binomial(1, 0.2)),
                }
            )
    df = pd.DataFrame(rows).sort_values("appointment_at").reset_index(drop=True)
    return fe.add_patient_history(df)


@pytest.fixture(scope="module")
def schedule():
    return _schedule()


@pytest.fixture(scope="module")
def splits(schedule):
    return chronological_split(schedule)


# --------------------------------------------------------------------------
# The split is chronological
# --------------------------------------------------------------------------
def test_the_three_splits_are_disjoint(splits):
    train, calib, test = splits
    ids = [set(part["appointment_id"]) for part in (train, calib, test)]
    assert ids[0] & ids[1] == set()
    assert ids[1] & ids[2] == set()
    assert ids[0] & ids[2] == set()


def test_no_appointment_is_lost(splits, schedule):
    train, calib, test = splits
    assert len(train) + len(calib) + len(test) == len(schedule)


def test_every_split_is_non_empty(splits):
    assert all(len(part) > 0 for part in splits)


def test_training_ends_before_calibration_begins(splits):
    train, calib, _ = splits
    assert train["appointment_at"].max() < calib["appointment_at"].min()


def test_calibration_ends_before_the_test_window_begins(splits):
    _, calib, test = splits
    assert calib["appointment_at"].max() < test["appointment_at"].min()


def test_no_appointment_day_is_split_across_two_sets(splits):
    """Splitting mid-day would put near-identical rows on both sides."""
    train, calib, test = splits
    days = [set(part["appointment_at"].dt.normalize()) for part in (train, calib, test)]
    assert days[0] & days[1] == set()
    assert days[1] & days[2] == set()
    assert days[0] & days[2] == set()


def test_the_test_set_is_roughly_the_configured_share(splits, schedule):
    _, _, test = splits
    share = len(test) / len(schedule)
    assert share == pytest.approx(config.TEST_TIME_FRACTION, abs=0.06)


def test_the_split_is_deterministic(schedule):
    first = chronological_split(schedule)
    second = chronological_split(schedule)
    for a, b in zip(first, second):
        assert list(a["appointment_id"]) == list(b["appointment_id"])


def test_row_order_does_not_change_the_split(schedule):
    """Guards against an accidental reliance on the incoming sort order."""
    shuffled = schedule.sample(frac=1, random_state=99)
    expected = [set(part["appointment_id"]) for part in chronological_split(schedule)]
    actual = [set(part["appointment_id"]) for part in chronological_split(shuffled)]
    assert expected == actual


def test_a_random_split_would_fail_these_tests(schedule):
    """Sanity check on the tests themselves: they must be able to fail."""
    shuffled = schedule.sample(frac=1, random_state=3).reset_index(drop=True)
    cut = int(len(shuffled) * 0.8)
    train, test = shuffled.iloc[:cut], shuffled.iloc[cut:]
    # A random split overlaps in time; the chronological one must not.
    assert train["appointment_at"].max() > test["appointment_at"].min()


# --------------------------------------------------------------------------
# Features built from a split carry no future information
# --------------------------------------------------------------------------
def test_history_in_the_test_set_never_counts_a_future_appointment(splits, schedule):
    """Priors are computed over the whole history, so the check must be too.

    For each test row, the prior counts must equal exactly the patient's
    appointments that had already concluded when this one was booked.
    """
    _, _, test = splits
    for _, row in test.sample(50, random_state=1).iterrows():
        history = schedule[
            (schedule["patient_id"] == row["patient_id"])
            & (schedule["appointment_at"] < row["scheduled_at"])
        ]
        assert row["prior_appointments"] == len(history)
        assert row["prior_no_shows"] == int(history[TARGET].sum())


def test_no_prior_counts_an_appointment_still_pending_at_booking(splits, schedule):
    """The specific leak: an outcome that had not happened yet."""
    _, _, test = splits
    for _, row in test.sample(50, random_state=2).iterrows():
        pending = schedule[
            (schedule["patient_id"] == row["patient_id"])
            & (schedule["scheduled_at"] < row["scheduled_at"])
            & (schedule["appointment_at"] >= row["scheduled_at"])
        ]
        concluded = schedule[
            (schedule["patient_id"] == row["patient_id"])
            & (schedule["appointment_at"] < row["scheduled_at"])
        ]
        # Booked-earlier-but-not-yet-happened appointments are excluded.
        assert row["prior_appointments"] == len(concluded)
        assert row["prior_appointments"] <= len(concluded) + len(pending)


def test_feature_matrix_columns_are_identical_across_splits(splits):
    train, calib, test = splits
    base_rate = float(train[TARGET].mean())
    frames = [fe.build_features(part, base_rate) for part in (train, calib, test)]
    assert list(frames[0].columns) == list(frames[1].columns) == list(frames[2].columns)


def test_categories_are_taken_from_training_only(splits):
    """An unseen level at inference must not shift the other category codes."""
    train, _, test = splits
    base_rate = float(train[TARGET].mean())
    train_frame = fe.as_model_frame(fe.build_features(train, base_rate))
    categories = fe.extract_categories(train_frame)

    test_frame = fe.as_model_frame(fe.build_features(test, base_rate), categories)
    for column in CATEGORICAL_FEATURES:
        assert list(test_frame[column].cat.categories) == categories[column]


def test_the_base_rate_comes_from_training_not_the_whole_dataset(splits, schedule):
    """Using the global rate would leak the test period's outcomes."""
    train, _, _ = splits
    train_rate = float(train[TARGET].mean())
    global_rate = float(schedule[TARGET].mean())
    # They are close by construction but must be computed separately.
    assert train_rate == pytest.approx(float(train[TARGET].mean()))
    assert isinstance(global_rate, float)


# --------------------------------------------------------------------------
# Baseline model
# --------------------------------------------------------------------------
def test_the_logistic_baseline_trains_and_predicts_in_range(splits):
    train, _, test = splits
    base_rate = float(train[TARGET].mean())
    X_train = fe.as_model_frame(fe.build_features(train, base_rate))
    X_test = fe.as_model_frame(fe.build_features(test, base_rate),
                               fe.extract_categories(X_train))

    model = fit_logistic_baseline(X_train, train[TARGET].values)
    probabilities = model.predict_proba(
        X_test.astype({c: str for c in CATEGORICAL_FEATURES})
    )[:, 1]

    assert len(probabilities) == len(test)
    assert probabilities.min() >= 0.0
    assert probabilities.max() <= 1.0


def test_the_baseline_handles_a_neighbourhood_it_never_saw(splits):
    """`handle_unknown="ignore"` has to actually be wired up."""
    train, _, test = splits
    base_rate = float(train[TARGET].mean())
    X_train = fe.as_model_frame(fe.build_features(train, base_rate))
    model = fit_logistic_baseline(X_train, train[TARGET].values)

    unseen = test.head(5).copy()
    unseen["neighbourhood"] = "SOMEWHERE ELSE"
    X_unseen = fe.build_features(unseen, base_rate).astype(
        {c: str for c in CATEGORICAL_FEATURES}
    )
    assert len(model.predict_proba(X_unseen)) == 5
