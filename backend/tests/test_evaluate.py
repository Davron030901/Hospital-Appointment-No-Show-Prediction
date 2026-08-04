"""Tests for `src.models.evaluate`.

This module produces every number quoted in the README, so an error here is
an error in the reported results rather than in the served predictions.
Each metric is checked against a case whose answer is known by hand.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from src import config
from src.models import evaluate as ev


# --------------------------------------------------------------------------
# Threshold selection
# --------------------------------------------------------------------------
def test_perfect_separation_gives_a_threshold_between_the_groups():
    y = np.array([0, 0, 0, 1, 1, 1])
    p = np.array([0.1, 0.2, 0.3, 0.7, 0.8, 0.9])
    threshold = ev.pick_threshold(y, p, beta=2.0)
    assert 0.3 < threshold <= 0.7


def test_higher_beta_never_raises_the_threshold():
    """Weighting recall more heavily should flag at least as many, not fewer."""
    rng = np.random.default_rng(0)
    y = rng.binomial(1, 0.2, 800)
    p = np.clip(y * 0.35 + rng.normal(0.3, 0.2, 800), 0, 1)

    t_precision = ev.pick_threshold(y, p, beta=0.5)
    t_recall = ev.pick_threshold(y, p, beta=4.0)
    assert t_recall <= t_precision


def test_threshold_is_a_plain_float_not_a_numpy_scalar():
    """It gets serialised into the model artifact and into JSON."""
    y = np.array([0, 1, 0, 1])
    p = np.array([0.1, 0.9, 0.2, 0.8])
    assert type(ev.pick_threshold(y, p, beta=2.0)) is float


# --------------------------------------------------------------------------
# Confusion matrix at a threshold
# --------------------------------------------------------------------------
def test_counts_match_a_hand_worked_example():
    y = np.array([1, 1, 0, 0])
    p = np.array([0.9, 0.2, 0.8, 0.1])
    scored = ev.score_at_threshold(y, p, threshold=0.5)

    assert scored["true_positives"] == 1   # 0.9 -> really missed
    assert scored["false_positives"] == 1  # 0.8 -> attended anyway
    assert scored["false_negatives"] == 1  # 0.2 -> missed but not flagged
    assert scored["true_negatives"] == 1
    assert scored["precision"] == 0.5
    assert scored["recall"] == 0.5
    assert scored["flagged_share"] == 0.5


def test_a_threshold_nothing_reaches_gives_zero_not_a_crash():
    y = np.array([0, 1, 0, 1])
    p = np.array([0.1, 0.2, 0.3, 0.4])
    scored = ev.score_at_threshold(y, p, threshold=0.99)
    assert scored["precision"] == 0.0  # zero_division guard
    assert scored["recall"] == 0.0
    assert scored["flagged_share"] == 0.0


def test_threshold_is_inclusive():
    """A probability exactly on the cut is flagged, matching the API's tiers."""
    y = np.array([1, 0])
    p = np.array([0.5, 0.4])
    assert ev.score_at_threshold(y, p, threshold=0.5)["true_positives"] == 1


# --------------------------------------------------------------------------
# Headline metrics
# --------------------------------------------------------------------------
def test_random_scores_give_a_pr_auc_near_the_base_rate():
    """The guard against a silently broken model: no lift over the baseline."""
    rng = np.random.default_rng(1)
    y = rng.binomial(1, 0.2, 4000)
    p = rng.uniform(0, 1, 4000)
    metrics = ev.headline_metrics(y, p, threshold=0.5)

    assert metrics["pr_auc"] == pytest.approx(0.2, abs=0.03)
    assert metrics["roc_auc"] == pytest.approx(0.5, abs=0.03)
    assert metrics["pr_auc_lift_over_baseline"] == pytest.approx(1.0, abs=0.15)


def test_a_perfect_ranker_scores_one():
    y = np.array([0] * 50 + [1] * 50)
    p = np.array([0.1] * 50 + [0.9] * 50)
    metrics = ev.headline_metrics(y, p, threshold=0.5)
    assert metrics["pr_auc"] == 1.0
    assert metrics["roc_auc"] == 1.0


def test_lift_is_measured_against_the_base_rate():
    y = np.array([0] * 90 + [1] * 10)
    p = np.concatenate([np.full(90, 0.05), np.full(10, 0.95)])
    metrics = ev.headline_metrics(y, p, threshold=0.5)
    assert metrics["base_rate"] == 0.1
    assert metrics["pr_auc_lift_over_baseline"] == pytest.approx(10.0, rel=0.01)


def test_brier_rewards_honest_probabilities_over_confident_ones():
    y = np.array([1, 1, 0, 0])
    honest = np.array([0.7, 0.7, 0.3, 0.3])
    overconfident = np.array([1.0, 1.0, 0.0, 1.0])
    assert (
        ev.headline_metrics(y, honest, 0.5)["brier"]
        < ev.headline_metrics(y, overconfident, 0.5)["brier"]
    )


def test_accuracy_note_states_the_majority_baseline():
    """Accuracy is reported only with the caveat that makes it meaningful."""
    y = np.array([0] * 80 + [1] * 20)
    p = np.random.default_rng(2).uniform(0, 1, 100)
    note = ev.headline_metrics(y, p, 0.5)["accuracy_note"]
    assert "80.0%" in note


# --------------------------------------------------------------------------
# Operational tiers
# --------------------------------------------------------------------------
def _tier_fixture():
    y = np.array([1, 1, 1, 0, 1, 0, 0, 0, 0, 0])
    p = np.array([0.9, 0.8, 0.7, 0.6, 0.4, 0.35, 0.2, 0.1, 0.05, 0.02])
    return y, p


def test_tiers_partition_every_appointment_exactly_once():
    y, p = _tier_fixture()
    rows = ev.tier_breakdown(y, p, t_med=0.3, t_high=0.65)
    assert sum(r["appointments"] for r in rows) == len(y)
    assert sum(r["share_of_all"] for r in rows) == pytest.approx(1.0)


def test_risk_falls_monotonically_from_high_to_low():
    """If High is not riskier than Low the tiers are meaningless."""
    y, p = _tier_fixture()
    rows = {r["tier"]: r for r in ev.tier_breakdown(y, p, t_med=0.3, t_high=0.65)}
    assert (
        rows[config.TIER_HIGH]["actual_no_show_rate"]
        > rows[config.TIER_MEDIUM]["actual_no_show_rate"]
        > rows[config.TIER_LOW]["actual_no_show_rate"]
    )


def test_captured_shares_account_for_all_the_misses():
    y, p = _tier_fixture()
    rows = ev.tier_breakdown(y, p, t_med=0.3, t_high=0.65)
    assert sum(r["captured_share_of_no_shows"] for r in rows) == pytest.approx(1.0)


def test_an_empty_tier_is_omitted_rather_than_reported_as_zero():
    y = np.array([1, 0, 1, 0])
    p = np.array([0.9, 0.85, 0.95, 0.8])  # nothing below the medium cut
    tiers = {r["tier"] for r in ev.tier_breakdown(y, p, t_med=0.5, t_high=0.7)}
    assert config.TIER_LOW not in tiers


def test_no_misses_at_all_does_not_divide_by_zero():
    y = np.zeros(6, dtype=int)
    p = np.linspace(0.1, 0.9, 6)
    rows = ev.tier_breakdown(y, p, t_med=0.3, t_high=0.7)
    assert all(r["captured_share_of_no_shows"] == 0.0 for r in rows)


# --------------------------------------------------------------------------
# Calibration
# --------------------------------------------------------------------------
def test_a_calibrated_model_lands_near_the_diagonal():
    rng = np.random.default_rng(3)
    p = rng.uniform(0, 1, 6000)
    y = rng.binomial(1, p)  # outcomes drawn at exactly the stated probability
    for row in ev.calibration_table(y, p):
        assert row["actual"] == pytest.approx(row["mean_predicted"], abs=0.06)


def test_an_overconfident_model_shows_the_gap():
    rng = np.random.default_rng(4)
    p = rng.uniform(0.5, 1.0, 3000)
    y = rng.binomial(1, p * 0.4)  # far fewer misses than promised
    rows = ev.calibration_table(y, p)
    assert all(row["actual"] < row["mean_predicted"] for row in rows)


def test_thin_buckets_are_dropped_rather_than_reported_as_noise():
    y = np.concatenate([np.zeros(500, dtype=int), np.ones(3, dtype=int)])
    p = np.concatenate([np.full(500, 0.05), np.full(3, 0.95)])
    buckets = [row["bucket"] for row in ev.calibration_table(y, p)]
    assert "90%-100%" not in buckets  # only 3 samples


# --------------------------------------------------------------------------
# Fairness slices
# --------------------------------------------------------------------------
def _fairness_frame(n=1200, seed=5):
    rng = np.random.default_rng(seed)
    meta = pd.DataFrame(
        {
            "gender": rng.choice(["F", "M"], n),
            "age": rng.integers(1, 95, n),
            "scholarship": rng.integers(0, 2, n),
        }
    )
    y = rng.binomial(1, 0.25, n)
    p = np.clip(y * 0.3 + rng.uniform(0, 0.6, n), 0, 1)
    return y, p, meta


def test_every_configured_slice_is_reported():
    y, p, meta = _fairness_frame()
    slices = ev.fairness_slices(y, p, meta, threshold=0.4)
    assert set(slices) == {"gender", "age_band", "scholarship"}


def test_group_sizes_sum_to_the_population():
    y, p, meta = _fairness_frame()
    slices = ev.fairness_slices(y, p, meta, threshold=0.4)
    assert sum(row["n"] for row in slices["gender"]) == len(y)


def test_scholarship_is_reported_in_words_not_as_zero_and_one():
    y, p, meta = _fairness_frame()
    groups = {row["group"] for row in ev.fairness_slices(y, p, meta, 0.4)["scholarship"]}
    assert groups == {"yes", "no"}


def test_tiny_groups_are_skipped_rather_than_given_unstable_metrics():
    y, p, meta = _fairness_frame(n=400)
    meta.loc[:1, "gender"] = "X"  # a two-person group
    groups = {row["group"] for row in ev.fairness_slices(y, p, meta, 0.4)["gender"]}
    assert "X" not in groups


def test_a_single_class_group_is_skipped_since_auc_is_undefined():
    n = 300
    meta = pd.DataFrame({"gender": ["F"] * n, "age": [30] * n, "scholarship": [0] * n})
    y = np.zeros(n, dtype=int)  # nobody misses -> ROC-AUC undefined
    p = np.random.default_rng(6).uniform(0, 1, n)
    assert ev.fairness_slices(y, p, meta, 0.4)["gender"] == []


def test_a_disparity_in_the_data_shows_up_in_the_slice():
    """The README reports an age disparity; this proves the code can see one."""
    n = 2000
    rng = np.random.default_rng(7)
    age = np.concatenate([rng.integers(15, 25, n // 2), rng.integers(65, 75, n // 2)])
    young = age < 30
    y = rng.binomial(1, np.where(young, 0.3, 0.3))
    # The score only tracks the outcome for younger patients.
    p = np.where(young, y * 0.5 + rng.uniform(0, 0.4, n), rng.uniform(0, 0.5, n))
    meta = pd.DataFrame({"gender": ["F"] * n, "age": age, "scholarship": [0] * n})

    slices = ev.fairness_slices(y, np.clip(p, 0, 1), meta, 0.45)
    rows = {r["group"]: r for r in slices["age_band"]}
    assert rows["13-25"]["recall"] > rows["61-75"]["recall"]
