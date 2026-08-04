# No-Show Risk — backend

Estimates how likely a scheduled outpatient appointment is to become a
no-show, so clinic operations staff can spend their reminder time where it
changes an outcome.

Everything below is measured on appointments the model never saw during
training, drawn from a **later period** than the ones it learned from.

---

## Quick start

```bash
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

python scripts/download_data.py     # fetch the dataset (~11 MB)
python -m src.models.train          # train + evaluate, ~1 min
python -m pytest                    # 144 tests (~6s)
uvicorn src.api.main:app --reload   # http://localhost:8000/docs
```

With Docker, from the repository root:

```bash
docker compose up --build           # API on http://localhost:8000
```

The image bakes the trained artifact in, so train once before building.

---

## 1. Data & problem discovery

### Dataset

Kaggle, **Medical Appointment No Shows** —
`kaggle.com/datasets/joniarroba/noshowappointments`. 110,527 outpatient
appointments from Vitória, Brazil, booked between Nov 2015 and Jun 2016 and
attended (or not) between 29 Apr and 8 Jun 2016. 14 columns, CC0 licensed.

`scripts/download_data.py` pulls a public mirror of the identical file, since
Kaggle itself needs an authenticated token; the script verifies the row and
column count before accepting the download.

### What one record represents

One **scheduled appointment** — not one patient. The same patient appears
many times (62,299 distinct patients across 110,527 rows), which is what
makes the leakage question below non-trivial.

### Target

`no_show = 1` when the raw `No-show` column reads `"Yes"`, i.e. **the patient
did not attend**. The raw label answers "did they miss it?", so `"Yes"` is
the positive class. Inverting this is the single most common bug on this
dataset and is pinned down by
`tests/test_features.py::test_no_show_yes_is_the_positive_class`.

Base rate: **20.2%** overall, 18.5% in the test window.

### What is genuinely known at prediction time

| Available at booking | Used | Note |
|---|---|---|
| Booking and appointment dates | ✅ | Lead time is the strongest single signal |
| Age, sex | ✅ | |
| Neighbourhood | ✅ | 81 levels; also a socioeconomic proxy — see Fairness |
| Welfare enrolment (`Scholarship`) | ✅ | Socioeconomic proxy |
| Chronic conditions, disability level | ✅ | On file before the visit |
| Reminder sent (`SMS_received`) | ⚠️ | Knowable, but confounded — see Limitations |
| Prior attendance history | ✅ | Only where the outcome was already known |
| Attendance outcome | ❌ | This is the target |

### Leakage risks and how each is closed

**Patient history is the real trap.** A naive "count this patient's earlier
appointments" leaks: an appointment booked on 2 May may refer to an earlier
appointment that does not *happen* until 20 May, whose outcome nobody could
have known on 2 May.

The history window used here is therefore
`past.appointment_at < this.scheduled_at` — only visits that had already
concluded when the booking was made. Three tests lock this in.

The rate is smoothed towards the population base rate (`α = 2`), so a patient
with one missed visit reads as elevated risk rather than a 100% certainty.

**Chronological splitting** closes the second leak — see §2.

**Unseen categories.** At inference, category levels come from the fitted
model, so a neighbourhood the model never saw becomes missing rather than
silently shifting every other category code by one.

### Data quality issues found

| Issue | Rows | Handling |
|---|---|---|
| `Age = -1` | 1 | Dropped |
| `Age > 100` (up to 115) | 7 | Capped at 100 |
| Appointment date before booking date | 5 | Dropped |
| `Hipertension`, `Handcap` misspelled | all | Renamed once, in `schema.py` |
| `Handcap` is 0–4, not boolean | all | Kept ordinal |
| `AppointmentDay` has no clock time | all | Lead time computed date-to-date |
| Missing values | 0 | — |

110,527 raw rows → **110,521** usable.

### Privacy, fairness, licensing

- The dataset is CC0 and already de-identified; `PatientId` is a surrogate key.
- No identifier is returned by the API or written to logs. The demo export
  replaces patient IDs with hash-derived initials.
- `Neighbourhood` and `Scholarship` are socioeconomic proxies. They are kept
  (dropping them would not remove the signal, only hide it) and their effect
  is **measured and reported** — see Fairness, where the disparity is large.
- The data comes from a Brazilian public health system in 2016. It is a
  reasonable prototyping substrate and a poor proxy for a private network
  today.

---

## 2. Technical proposal

**Formulation.** Binary classification; output is a calibrated
`P(no-show)` per scheduled appointment, plus an operational tier.

**Baselines.** A majority-class predictor (PR-AUC = base rate) and a
balanced logistic regression on the same features.

**Models compared.** Logistic regression (interpretable floor) and LightGBM
(handles the mixed numeric/categorical input, the non-linear lead-time
effect and the 81-level neighbourhood natively).

**Validation — chronological, not random.**
The model always predicts forward in time, so evaluation must too. Days are
split into train → calibration → test:

| Split | Rows | Appointment days |
|---|---|---|
| Train | 63,532 | up to 19 May 2016 |
| Calibration | 20,539 | 20–31 May 2016 |
| **Test (untouched)** | **26,450** | **1–8 Jun 2016** |

A random split would place a patient's later visits in train and earlier ones
in test, and would let the model see the same days it is scored on. Both
inflate results.

The calibration slice fits the isotonic calibrator **and** sets the operating
thresholds. The test set is touched exactly once, at the end.

**Metrics.** PR-AUC is primary: with an ~18.5% positive class, accuracy is
uninformative — predicting "everyone attends" already scores 81.5% without
finding a single no-show. Reported alongside: ROC-AUC (ranking), Brier score
(are the probabilities honest?), and precision/recall at the operating point.

**Which error costs more.** Missing a no-show wastes a consultation slot;
a false alarm costs one reminder contact. Recall is worth more — but see the
threshold discussion below, where taking that literally fails.

**Inference contract.** Input: one appointment as known at booking. Output:
probability, 0–100 score, tier, top factors, thresholds, disclaimer.

---

## 3. Results

Held-out test set, 26,450 appointments, 1–8 June 2016.

| | PR-AUC | ROC-AUC |
|---|---|---|
| Majority class | 0.185 | 0.500 |
| Logistic regression | 0.320 | — |
| **LightGBM (shipped)** | **0.361** | **0.748** |

PR-AUC is **1.96×** the majority baseline. Brier score 0.132.

### Probability calibration

A predicted 30% has to mean 30%, because staff read it as a percentage.

| Predicted | Actual | n |
|---|---|---|
| 0–10% | 0.4% | 7,562 |
| 10–20% | 17.1% | 5,443 |
| 20–30% | 23.9% | 6,497 |
| 30–40% | 32.4% | 6,325 |

Close through the range that matters. It drifts optimistic above 40%, where
few appointments land.

### The threshold: why capacity, not F-beta

Recall is worth more than precision here, and a pure F₂-optimal threshold
says so — but taken literally it lands at 0.142 and flags **68.7% of the
entire schedule**. No front desk can call two-thirds of its patients, so a
threshold that "wins" on the metric produces a list nobody can work.

The shipped policy is **capacity-constrained**: the clinic states how much of
the schedule it can proactively contact, and the model fills that budget from
the top. The F₂ threshold is still computed and stored in
`models/evaluation.json` as a sensitivity check.

Tiers at the shipped 20% capacity setting:

| Tier | Appointments | Share | Actual no-show rate | Share of all misses caught |
|---|---|---|---|---|
| **High** | 4,292 | 16% | **37.3%** (2.0× base) | 33% |
| Medium | 7,866 | 30% | 26.0% | 42% |
| Low | 14,292 | 54% | 8.6% | 25% |

Read operationally: calling the High tier means roughly **3 in 8 of those
calls reach someone who would otherwise have missed**, against 1 in 5 if the
desk called at random. The dashboard's capacity handle exposes this trade
directly.

### Fairness — the significant finding

Recall and flagging rate at the operating threshold, by group:

| Age band | n | Base rate | ROC-AUC | Recall | Flagged |
|---|---|---|---|---|---|
| 0–12 | 5,021 | 18.5% | 0.752 | 0.39 | 21% |
| 13–25 | 4,073 | 24.6% | 0.751 | **0.55** | 33% |
| 26–40 | 5,119 | 20.3% | 0.741 | 0.38 | 22% |
| 41–60 | 7,322 | 16.8% | 0.717 | 0.19 | 9% |
| 61–75 | 3,556 | 13.2% | 0.664 | **0.05** | 2% |
| 76+ | 1,359 | 15.4% | 0.715 | 0.11 | 3% |

| Welfare enrolment | n | Base rate | Recall | Flagged |
|---|---|---|---|---|
| No | 23,889 | 18.2% | 0.30 | 15% |
| Yes | 2,561 | 20.9% | **0.54** | 28% |

Two disparities, both material:

1. **Older patients are almost never flagged.** Among patients aged 61–75 who
   go on to miss their appointment, the model catches about 1 in 20. Their
   base rate is genuinely lower, but ranking quality is also worse
   (ROC-AUC 0.66 vs 0.75), so this is not only a base-rate effect. A low
   score for an older patient should not be read as clearance.
2. **Welfare-enrolled patients are flagged at nearly twice the rate.** The
   model concentrates staff attention on a lower-income group. Some of that
   is a real 2.7-point base-rate difference; the rest is the model leaning on
   a socioeconomic proxy.

Neither is corrected in this prototype — hiding it would be worse than
reporting it. Recommended before any real use: per-group thresholds or an
equal-opportunity constraint, and a policy decision about whether
`Scholarship` and `Neighbourhood` should be model inputs at all. Both
findings are surfaced in the dashboard's Model page rather than buried here.

---

## 3a. Tests

```bash
python -m pytest                # 144 tests, ~6s
python -m pytest -m ""          # 160, including the end-to-end training run
python -m pytest --cov=src      # coverage: 95%
```

Four things carry most of the weight:

- **Leakage.** Patient history may only count appointments whose outcome had
  already concluded when the new booking was made, and the split must be
  chronological. `test_train.py` also asserts that a random split *would*
  fail those checks, so the tests can be trusted to fail.
- **Target polarity.** `"Yes"` in the raw file means the patient missed the
  appointment. Inverting it silently reverses every result.
- **The evaluation module.** Every figure in this README comes from
  `evaluate.py`, so each metric is checked against a hand-worked example, and
  a random-score model is asserted to show no lift.
- **Invalid input never returns 500.** Out-of-range values, backwards dates,
  malformed JSON and a missing model artifact all produce a 4xx or 503 with a
  message naming the problem.

`test_train_e2e.py` runs the real `train.main` on a synthetic file that
includes the raw data's defects, then serves a prediction from the resulting
artifact — so a break anywhere between raw CSV and served response fails
here rather than in production.

## 4. API

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness, whether a model is loaded |
| GET | `/model/info` | Version, training date, headline metrics |
| GET | `/reference` | Neighbourhood list, tier names, disclaimer |
| POST | `/predict` | Score one appointment |
| POST | `/predict/batch` | Score a whole day (≤1000) |

Interactive docs at `/docs`.

CORS in development accepts any `localhost` / `127.0.0.1` port, since Vite
picks the port and a browser treats those two hostnames as different origins.
For deployment set an explicit list:

```bash
export CORS_ALLOW_ORIGINS="https://clinic.example.org"
```

```bash
curl -X POST localhost:8000/predict -H 'Content-Type: application/json' -d '{
  "appointment_ref": "APT-10432",
  "gender": "F", "age": 34,
  "scheduled_at": "2016-05-02T09:15:00",
  "appointment_at": "2016-05-23T00:00:00",
  "neighbourhood": "JARDIM DA PENHA",
  "prior_appointments": 4, "prior_no_shows": 2
}'
```

```json
{
  "probability": 0.3125,
  "risk_score": 31,
  "risk_tier": "Medium",
  "top_factors": [
    { "label": "Days between booking and appointment",
      "value": "21 days ahead", "direction": "increases", "contribution": 0.92 }
  ],
  "disclaimer": "Decision-support estimate only. ..."
}
```

Invalid input returns **422** with the offending field named — never a 500.
Rejected: age outside 0–120, an appointment dated before its booking, more
missed visits than total visits, unparseable dates, empty neighbourhood.

---

## 5. Layout

```
backend/
├── src/
│   ├── config.py                 paths, split ratios, capacity policy
│   ├── features/
│   │   ├── schema.py             raw→canonical names, plain-language labels
│   │   └── engineering.py        cleaning, leakage-safe history, features
│   ├── models/
│   │   ├── pipeline.py           the single serialised artifact
│   │   ├── train.py              train → calibrate → evaluate → save
│   │   └── evaluate.py           metrics, thresholds, fairness, calibration
│   └── api/
│       ├── schemas.py            Pydantic contract + validators
│       ├── service.py            model loading and prediction
│       └── main.py               FastAPI app
├── scripts/
│   ├── download_data.py
│   └── export_demo_schedule.py   scored fixtures for the dashboard
├── tests/                        39 tests
├── models/                       artifact + evaluation.json
└── mlruns/                       MLflow run history
```

`NoShowPipeline` holds preprocessing, categorical levels, booster, calibrator
and thresholds in **one** object. Nothing at inference re-derives any of
them, so the API cannot drift from what was evaluated.

Experiment tracking: MLflow file store in `mlruns/` — no server to run, and
the run history ships with the repo. `mlflow ui --backend-store-uri ./mlruns`
to browse.

---

## 6. Limitations, risks and next steps

**The reminder flag is a confound, not a lever.** `SMS_received` lowers the
predicted risk, but reminders in this dataset were sent to appointments
booked well in advance — the same appointments that differ in many other
ways. The model cannot support "sending an SMS reduces no-shows". Testing
that claim needs a randomised trial, not this data.

**Ranking is moderate, not strong.** ROC-AUC 0.748 is typical for this
dataset; the ceiling is low because the strongest real drivers (transport,
work, childcare, whether the patient still needs the appointment) are absent.
The tool ranks a call list well; it does not know who will attend.

**Population mismatch.** 2016 Brazilian public health data, used to prototype
for a private network. Expect a distribution shift on first contact with real
bookings; retrain before drawing conclusions.

**Only six weeks of appointment days.** No seasonality is captured, and the
test window is eight days. Metrics carry real sampling uncertainty.

**Coverage is uneven across groups** — see Fairness above.

**No feedback loop.** If staff call High-risk patients and those patients
then attend, the model's own successes look like false positives in the next
training round. Any retraining needs to record which appointments were
intervened on.

Next steps, in order: validate on the client's own historical bookings;
resolve the fairness disparity before staff time is allocated by the score;
add per-group threshold tuning; add drift monitoring on the input
distribution; and design the intervention log needed for honest retraining.

---

## What this system does not do

It scores appointments. It does not cancel, reschedule, deprioritise or deny
care, it makes no clinical judgement, and it writes nothing back to any
scheduling system. Every response carries that disclaimer, and the dashboard
shows it on every screen.
