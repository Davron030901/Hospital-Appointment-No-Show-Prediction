const fs = require("fs");
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle,
} = require("docx");

/* ------------------------------------------------------------------ */
/* Layout constants                                                     */
/* ------------------------------------------------------------------ */
const PAGE_W = 12240, MARGIN = 1080;          // US Letter, 0.75in margins
const CONTENT = PAGE_W - MARGIN * 2;          // 10080 DXA
const COL_L = 3200, COL_R = CONTENT - COL_L;  // question / answer split

const INK = "1A1A1A", MUTED = "5A5A5A", ACCENT = "17453F";
const HEADER_BG = "E8EEEA", ALT_BG = "F5F8F6";

const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const HAIR = { style: BorderStyle.SINGLE, size: 4, color: "C9D6D0" };

/* ------------------------------------------------------------------ */
/* Building blocks                                                      */
/* ------------------------------------------------------------------ */
const p = (text, o = {}) =>
  new Paragraph({
    spacing: { before: o.before ?? 0, after: o.after ?? 100, line: 260 },
    alignment: o.align,
    children: [
      new TextRun({
        text,
        bold: o.bold,
        italics: o.italics,
        size: o.size ?? 19,
        color: o.color ?? INK,
        font: o.font,
      }),
    ],
  });

/** A paragraph mixing bold and plain segments: rich(["Label: ", true], ["value"]) */
const rich = (segments, o = {}) =>
  new Paragraph({
    spacing: { before: o.before ?? 0, after: o.after ?? 100, line: 260 },
    children: segments.map(([text, bold, mono]) =>
      new TextRun({
        text,
        bold: !!bold,
        size: o.size ?? 19,
        color: o.color ?? INK,
        font: mono ? "Consolas" : undefined,
      }),
    ),
  });

const bullet = (text, o = {}) =>
  new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 60, line: 260 },
    children: [new TextRun({ text, size: o.size ?? 19, color: INK })],
  });

const h1 = (text) =>
  new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 340, after: 140 },
    children: [new TextRun({ text, bold: true, size: 26, color: ACCENT })],
  });

const h2 = (text) =>
  new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 220, after: 100 },
    children: [new TextRun({ text, bold: true, size: 21, color: ACCENT })],
  });

const cell = (children, { width, bg, borders }) =>
  new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: bg ? { type: ShadingType.CLEAR, fill: bg, color: "auto" } : undefined,
    margins: { top: 110, bottom: 110, left: 140, right: 140 },
    borders: borders ?? { top: HAIR, bottom: HAIR, left: HAIR, right: HAIR },
    children,
  });

/** Two-column decision/response table, as in the original brief. */
function responseTable(rows) {
  return new Table({
    columnWidths: [COL_L, COL_R],
    width: { size: CONTENT, type: WidthType.DXA },
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          cell([p("Decision / Question", { bold: true, size: 18 })],
               { width: COL_L, bg: HEADER_BG }),
          cell([p("Student Response", { bold: true, size: 18 })],
               { width: COL_R, bg: HEADER_BG }),
        ],
      }),
      ...rows.map((row, i) =>
        new TableRow({
          children: [
            cell([p(row.q, { bold: true, size: 18, after: 0 })],
                 { width: COL_L, bg: i % 2 ? ALT_BG : undefined }),
            cell(row.a, { width: COL_R, bg: i % 2 ? ALT_BG : undefined }),
          ],
        }),
      ),
    ],
  });
}

/** Compact data table for results. */
function dataTable(header, rows, widths) {
  const mk = (text, bold, bg, w) =>
    cell([p(text, { bold, size: 17, after: 0 })], { width: w, bg });
  return new Table({
    columnWidths: widths,
    width: { size: CONTENT, type: WidthType.DXA },
    rows: [
      new TableRow({
        tableHeader: true,
        children: header.map((t, i) => mk(t, true, HEADER_BG, widths[i])),
      }),
      ...rows.map((r, ri) =>
        new TableRow({
          children: r.map((t, i) => mk(t, false, ri % 2 ? ALT_BG : undefined, widths[i])),
        }),
      ),
    ],
  });
}

/* ------------------------------------------------------------------ */
/* Content                                                              */
/* ------------------------------------------------------------------ */
const cover = [
  new Paragraph({
    spacing: { after: 60 },
    children: [new TextRun({
      text: "FIELD-BASED CAPSTONE — STUDENT RESPONSE",
      bold: true, size: 17, color: MUTED,
    })],
  }),
  new Paragraph({
    spacing: { after: 60 },
    children: [new TextRun({
      text: "MED-01 — Hospital Appointment No-Show Prediction",
      bold: true, size: 32, color: ACCENT,
    })],
  }),
  p("MedTech | Private Healthcare Network | Field-Based Scenario",
    { color: MUTED, size: 19, after: 220 }),

  new Table({
    columnWidths: [2600, CONTENT - 2600],
    width: { size: CONTENT, type: WidthType.DXA },
    rows: [
      ["Deliverable", "Sections 5 and 6 of the brief, completed, plus answers to Section 11"],
      ["Solution", "Calibrated no-show risk model + FastAPI service + clinic operations dashboard"],
      ["Repository", "medtech-noshow/ — backend/ (ML + API), frontend/ (dashboard)"],
      ["Headline result", "PR-AUC 0.361 on 26,450 held-out appointments — 1.96× the majority baseline"],
      ["Status", "All functional requirements, deliverables and acceptance criteria met"],
    ].map(([k, v], i) => new TableRow({
      children: [
        cell([p(k, { bold: true, size: 18, after: 0 })],
             { width: 2600, bg: i % 2 ? ALT_BG : HEADER_BG }),
        cell([p(v, { size: 18, after: 0 })],
             { width: CONTENT - 2600, bg: i % 2 ? ALT_BG : undefined }),
      ],
    })),
  }),
];

/* ---- Section 5 ---- */
const section5 = responseTable([
  {
    q: "Selected dataset and source",
    a: [
      rich([["Kaggle — “Medical Appointment No Shows”", true],
            [" (kaggle.com/datasets/joniarroba/noshowappointments). 110,527 outpatient appointments from Vitória, Brazil; 14 columns; CC0 licence."]]),
      p("Booked between Nov 2015 and Jun 2016; attended or missed between 29 Apr and 8 Jun 2016.", { after: 60 }),
      p("Kaggle requires an authenticated token, so scripts/download_data.py pulls a public mirror of the identical file and verifies its row and column count before accepting it — the repository clones and trains with no credentials.", { after: 0 }),
    ],
  },
  {
    q: "What does one record / sample represent?",
    a: [
      rich([["One scheduled appointment", true], [" — not one patient."]]),
      p("62,299 distinct patients across 110,527 rows, so the same patient recurs many times. This is what makes the history features a leakage risk rather than a free win: a patient's own past appointments are informative, but only those whose outcome was already known at booking time.", { after: 0 }),
    ],
  },
  {
    q: "Proposed target or ML objective",
    a: [
      rich([["Binary classification. ", true],
            ["no_show = 1 when the raw No-show column reads “Yes”, i.e. the patient did not attend."]]),
      p("The raw label answers “did they miss it?”, so “Yes” is the POSITIVE class. Inverting this is the most common defect on this dataset and would reverse every reported result, so it is asserted in tests (test_features.py::test_no_show_yes_is_the_positive_class).", { after: 60 }),
      p("Base rate: 20.2% overall; 18.5% in the test window.", { after: 0 }),
    ],
  },
  {
    q: "Key information available at prediction / inference time",
    a: [
      p("Known when the appointment is booked, and therefore used:", { after: 60 }),
      bullet("Booking timestamp and appointment date → lead time, weekday, same-day flag"),
      bullet("Age and sex on file; neighbourhood (81 levels)"),
      bullet("Welfare-programme enrolment; hypertension, diabetes, alcohol dependency; disability support level (0–4)"),
      bullet("Whether a reminder has already been sent"),
      bullet("Prior attendance history — restricted as described in the leakage row below"),
      p("Excluded: the attendance outcome itself (the target).", { before: 60, after: 0 }),
    ],
  },
  {
    q: "Main data quality issues",
    a: [
      bullet("One record with Age = −1 → dropped"),
      bullet("Seven records with Age above 100 (up to 115) → capped at 100 rather than discarded"),
      bullet("Five appointments dated before their own booking date → dropped"),
      bullet("Hipertension and Handcap misspelled in the raw file → renamed once, in schema.py"),
      bullet("Handcap is an ordinal 0–4, not the boolean it is often assumed to be → kept ordinal"),
      bullet("AppointmentDay carries no clock time → lead time computed date-to-date"),
      bullet("No missing values anywhere in the file"),
      rich([["110,527 raw rows → 110,521 usable (99.995%)."], [" All handling is in fe.clean() and covered by tests.", false]], { before: 60, after: 0 }),
    ],
  },
  {
    q: "Potential leakage risks",
    a: [
      rich([["1. Patient history — the real trap. ", true],
            ["A naïve “count this patient's earlier appointments” leaks: an appointment booked on 2 May may reference an earlier one that does not take place until 20 May, whose outcome nobody could have known on 2 May."]]),
      rich([["The window used is "],
            ["past.appointment_at < this.scheduled_at", false, true],
            [" — only visits already concluded at booking. Three tests lock this in."]], { after: 60 }),
      rich([["2. Random splitting. ", true],
            ["A random split places a patient's later visits in train and earlier ones in test, and lets the model see the same days it is scored on. The split is chronological instead (see Section 6)."]]),
      rich([["3. Unseen categories. ", true],
            ["Category levels come from the fitted model, so a neighbourhood never seen becomes missing rather than silently shifting every other category code by one."]], { after: 0 }),
    ],
  },
  {
    q: "Privacy / fairness / licensing concerns",
    a: [
      rich([["Licensing. ", true], ["CC0 — free to use, including commercially."]]),
      rich([["Privacy. ", true],
            ["The dataset is already de-identified; PatientId is a surrogate key. No identifier is returned by the API or written to logs, and the dashboard shows hash-derived initials only."]]),
      rich([["Fairness. ", true],
            ["Neighbourhood and welfare enrolment are socioeconomic proxies. They are kept — removing them would hide the signal, not remove it — and their effect is measured and reported per group. The measured disparity is material and is stated in Section 6 and in the deliverables rather than being buried."]]),
      rich([["Population. ", true],
            ["Brazilian public health data from 2016, used to prototype for a private network. A reasonable substrate; a poor proxy for this client today."]], { after: 0 }),
    ],
  },
]);

/* ---- Section 6 ---- */
const section6 = responseTable([
  {
    q: "ML problem formulation",
    a: [
      p("Binary classification producing a calibrated P(no-show) per scheduled appointment, plus an operational tier (High / Medium / Low) and the top factors behind the score.", { after: 60 }),
      p("Framed as a ranking-and-triage problem, not a yes/no verdict: the clinic's decision is who to call first, not who will attend.", { after: 0 }),
    ],
  },
  {
    q: "Proposed baseline",
    a: [
      bullet("Majority class (predict “attends” for everyone) — PR-AUC equals the base rate, 0.185"),
      bullet("Balanced logistic regression on the same features — PR-AUC 0.320"),
      p("The second is the honest floor: any gain from gradient boosting has to be measured against it, not against the trivial baseline.", { before: 60, after: 0 }),
    ],
  },
  {
    q: "Main modeling approach(es) to investigate",
    a: [
      rich([["Logistic regression", true], [" — interpretable floor, one-hot encoding, class-weighted."]]),
      rich([["LightGBM (shipped)", true], [" — handles the mixed numeric/categorical input, the non-linear lead-time effect and the 81-level neighbourhood natively, without hand-built interactions."]]),
      p("Class imbalance handled with class weighting rather than resampling: every real row is kept and the ranking is left intact, with isotonic calibration afterwards restoring honest probabilities.", { after: 0 }),
    ],
  },
  {
    q: "Data splitting / validation strategy",
    a: [
      rich([["Chronological, never random.", true], [" The model always predicts forward in time, so evaluation must too."]]),
      dataTable(
        ["Split", "Rows", "Appointment days"],
        [
          ["Train", "63,532", "up to 19 May 2016"],
          ["Calibration", "20,539", "20–31 May 2016"],
          ["Test (untouched)", "26,450", "1–8 Jun 2016"],
        ],
        [2400, 1800, COL_R - 4200 - 280],
      ),
      p("No appointment day is split across two sets. The calibration slice fits the isotonic calibrator and sets the operating thresholds; the test set is touched exactly once, at the end.", { before: 100, after: 0 }),
    ],
  },
  {
    q: "Primary evaluation metric(s) and why",
    a: [
      rich([["PR-AUC is primary.", true],
            [" With an 18.5% positive class, accuracy is uninformative — predicting “everyone attends” already scores 81.5% without finding a single no-show. PR-AUC focuses on the minority class the clinic actually cares about."]]),
      p("Reported alongside: ROC-AUC (ranking quality), Brier score (are the probabilities honest, since staff read them as percentages), and precision/recall at the operating point.", { after: 60 }),
      p("Per-group metrics are reported for sex, age band and welfare enrolment — see Section 11, question 6.", { after: 0 }),
    ],
  },
  {
    q: "Expected inference input",
    a: [
      p("One appointment as known at booking, validated by Pydantic:", { after: 60 }),
      rich([["gender, age, scheduled_at, appointment_at, neighbourhood", false, true],
            [" (required); "],
            ["scholarship, hypertension, diabetes, alcoholism, handicap, sms_received, prior_appointments, prior_no_shows, appointment_ref", false, true],
            [" (optional, with defaults)."]], { after: 60 }),
      rich([["POST /predict", false, true], [" for one; "], ["POST /predict/batch", false, true],
            [" for a whole day (≤1000). Invalid input returns 422 naming the offending field — never a 500."]], { after: 0 }),
    ],
  },
  {
    q: "Expected inference output",
    a: [
      rich([["probability", false, true], [" (calibrated, 0–1), "], ["risk_score", false, true],
            [" (0–100 for display), "], ["risk_tier", false, true], [" (High / Medium / Low), "],
            ["top_factors", false, true], [" (plain-language drivers with direction and magnitude), the thresholds in force, the model version and a disclaimer."]]),
      p("Batch responses add a day-level summary: tier counts, expected number of misses and mean risk.", { after: 60 }),
      p("A tier plus a reason, not a bare number: staff need to know what to do and why, and a probability alone supports neither.", { after: 0 }),
    ],
  },
  {
    q: "Main technical risks / assumptions",
    a: [
      rich([["The reminder flag is a confound, not a lever. ", true],
            ["SMS_received lowers the predicted risk, but reminders went to appointments booked well in advance, which differ in many other ways. The model cannot support “sending an SMS reduces no-shows”; testing that needs a randomised trial."]]),
      rich([["Moderate ranking, by nature. ", true],
            ["ROC-AUC 0.748 is typical here; the ceiling is low because the strongest real drivers (transport, work, childcare) are absent from the data."]]),
      rich([["Population mismatch. ", true],
            ["Expect distribution shift on contact with this network's own bookings; retrain before drawing conclusions."]]),
      rich([["No feedback loop. ", true],
            ["If staff call high-risk patients and they then attend, the model's successes look like false positives next time. Any retraining must record which appointments were intervened on."]], { after: 0 }),
    ],
  },
]);

/* ---- Results ---- */
const results = [
  h1("Results — held-out test set"),
  p("26,450 appointments, 1–8 June 2016, from a later period than any data used in training or calibration.", { color: MUTED, after: 140 }),

  dataTable(
    ["Model", "PR-AUC", "ROC-AUC", "Note"],
    [
      ["Majority class", "0.185", "0.500", "Equals the base rate"],
      ["Logistic regression", "0.320", "—", "Interpretable floor"],
      ["LightGBM (shipped)", "0.361", "0.748", "1.96× the majority baseline"],
    ],
    [3000, 1500, 1500, CONTENT - 6000],
  ),
  p("Brier score 0.132. Calibration is close through the range that matters: appointments predicted at 30–40% missed at an actual rate of 32.4%.", { before: 120, after: 140 }),

  h2("Operational tiers"),
  dataTable(
    ["Tier", "Appointments", "Share", "Actual no-show rate", "Misses caught"],
    [
      ["High", "4,292", "16%", "37.3%  (2.0× base)", "33%"],
      ["Medium", "7,866", "30%", "26.0%", "42%"],
      ["Low", "14,292", "54%", "8.6%", "25%"],
    ],
    [1500, 2100, 1200, 2700, CONTENT - 7500],
  ),
  p("Read operationally: calling the High tier reaches someone who would otherwise have missed in roughly 3 of every 8 calls, against 1 in 5 calling at random.", { before: 120, after: 0 }),
];

/* ---- Section 11 ---- */
const section11 = [
  h1("Section 11 — Questions to resolve"),

  h2("1. How will you define a no-show in your selected dataset?"),
  p("A scheduled appointment the patient did not attend, taken directly from the dataset's own label: no_show = 1 where the raw No-show column reads “Yes”. Cancellations are not separable in this data — the label covers non-attendance regardless of whether it was announced — which is a limitation the client should know about, since a cancelled slot can be refilled and a silent no-show cannot.", { after: 0 }),

  h2("2. Which information is genuinely available at prediction time, and which fields could cause leakage?"),
  p("Everything listed in Section 5 is known at booking. The leakage risk is not a column but a computation: patient history must count only appointments whose outcome had already concluded when the new one was booked. The reminder flag is available but confounded, and the split itself is a leakage surface — both addressed above.", { after: 0 }),

  h2("3. Which error is more costly: missing a likely no-show, or flagging an attending patient as high risk?"),
  p("Missing a no-show is worse. It costs an empty consultation slot and a longer wait for another patient; a false alarm costs one reminder contact, which is cheap and rarely unwelcome.", { after: 100 }),
  rich([["But that asymmetry cannot be applied literally.", true],
        [" An F₂-optimal threshold — which is exactly what “recall matters more” implies — lands at 0.142 and flags 68.7% of the entire schedule at 98% recall. No front desk can call two-thirds of its patients, so a threshold that wins on the metric produces a list nobody can work. The cost asymmetry sets the direction; capacity sets the point. See question 5."]], { after: 0 }),

  h2("4. What output is most useful: class, probability, risk score, or another format?"),
  p("All three, layered, because they answer different questions:", { after: 100 }),
  bullet("Probability — the honest quantity, and the only one that aggregates (summing it gives the expected number of misses that day)"),
  bullet("0–100 score — what a clerk reads at a glance"),
  bullet("Tier with a suggested action — what turns a number into a decision: “Call to confirm”, “Send a reminder”, “No action needed”"),
  bullet("Top factors in plain language — so staff can sanity-check the score against what they know about the patient"),
  p("A bare class would discard the ranking, which is the whole value; a bare probability would leave staff to invent their own cut-off.", { before: 60, after: 0 }),

  h2("5. How will you choose and justify the evaluation metric and decision threshold?"),
  rich([["Metric: ", true],
        ["PR-AUC, because the positive class is the minority and accuracy is actively misleading here (81.5% for a model that finds nothing). Brier score alongside it, because the number is shown to staff as a percentage and therefore has to mean what it says."]]),
  rich([["Threshold: capacity-constrained, not metric-optimal.", true],
        [" The clinic states how many patients it can contact; the model fills that budget from the top. At a 20% capacity setting the High tier holds 16% of the schedule with a 37.3% actual no-show rate. The F₂ threshold is still computed and stored in evaluation.json as a sensitivity check, and the dashboard exposes the trade directly: a handle sets the capacity and shows what share of expected misses it covers."]], { after: 0 }),

  h2("6. Are there groups for which model performance should be checked separately?"),
  p("Yes, and the result is the most significant caveat in this work. Recall and flagging rate at the operating threshold:", { after: 100 }),
  dataTable(
    ["Age band", "n", "Base rate", "ROC-AUC", "Recall", "Flagged"],
    [
      ["0–12", "5,021", "18.5%", "0.752", "0.39", "21%"],
      ["13–25", "4,073", "24.6%", "0.751", "0.55", "33%"],
      ["26–40", "5,119", "20.3%", "0.741", "0.38", "22%"],
      ["41–60", "7,322", "16.8%", "0.717", "0.19", "9%"],
      ["61–75", "3,556", "13.2%", "0.664", "0.05", "2%"],
      ["76+", "1,359", "15.4%", "0.715", "0.11", "3%"],
    ],
    [1700, 1300, 1600, 1600, 1400, CONTENT - 7600],
  ),
  p("", { after: 60 }),
  dataTable(
    ["Welfare enrolment", "n", "Base rate", "Recall", "Flagged"],
    [
      ["No", "23,889", "18.2%", "0.30", "15%"],
      ["Yes", "2,561", "20.9%", "0.54", "28%"],
    ],
    [2600, 1700, 1900, 1600, CONTENT - 7800],
  ),
  p("Two material disparities:", { before: 140, after: 100 }),
  rich([["Older patients are almost never flagged. ", true],
        ["Among patients aged 61–75 who go on to miss their appointment, the model catches about 1 in 20. Their base rate is genuinely lower, but ranking quality is also worse (ROC-AUC 0.664 against 0.751), so this is not only a base-rate effect. A low score for an older patient must not be read as clearance."]]),
  rich([["Welfare-enrolled patients are flagged at nearly twice the rate. ", true],
        ["The model concentrates staff attention on a lower-income group. Part of that is a real 2.7-point base-rate difference; the rest is the model leaning on a socioeconomic proxy."]]),
  p("By sex the gap is small (recall 0.31 female, 0.36 male) and not a concern at this stage.", { after: 100 }),
  p("Neither disparity is corrected in this prototype — hiding it would be worse than reporting it. Both are stated in the repository documentation and shown on the dashboard's Model page, where staff see them. Resolving them is the first item on the next-steps list: per-group thresholds or an equal-opportunity constraint, and a policy decision about whether welfare enrolment and neighbourhood should be model inputs at all.", { after: 0 }),
];

/* ---- Requirements coverage ---- */
const coverage = [
  h1("Requirements coverage"),

  h2("Section 7 — Functional requirements"),
  dataTable(
    ["Requirement", "How it is met"],
    [
      ["Accepts information about a new scheduled appointment",
       "POST /predict and /predict/batch, Pydantic-validated"],
      ["Uses only information available before the appointment",
       "Leakage-safe history window; chronological split; three tests"],
      ["Output supports an operational decision",
       "Probability + 0–100 score + tier + suggested action + plain-language factors"],
      ["Invalid or incomplete inputs handled appropriately",
       "422 naming the field; 503 when no model is loaded; never a 500"],
      ["Makes no clinical decision, cancels nothing",
       "Read-only scoring; disclaimer on every response and every screen"],
    ],
    [4300, CONTENT - 4300],
  ),

  h2("Section 8 — Expected deliverables"),
  dataTable(
    ["Deliverable", "Where"],
    [
      ["Working ML solution", "backend/ — trained, evaluated, served"],
      ["Trained model / pipeline with documented methodology", "models/noshow_pipeline.joblib; backend/README.md"],
      ["Dataset source, assumptions, preprocessing decisions", "Section 5 above; backend/README.md §1"],
      ["Evaluation on held-out data", "models/evaluation.json; Results above"],
      ["Usable inference interface", "FastAPI service + operations dashboard"],
      ["Reproducible repository with run instructions", "README.md, Makefile, docker-compose.yml"],
      ["Limitations, risks, next steps", "backend/README.md §6; dashboard Model page"],
      ["Experiment tracking, API, Docker, documentation", "MLflow; FastAPI; Dockerfile + compose; four READMEs"],
    ],
    [4300, CONTENT - 4300],
  ),

  h2("Section 9 — Acceptance criteria"),
  dataTable(
    ["Criterion", "Evidence"],
    [
      ["Processes previously unseen input", "Evaluated on 26,450 appointments from a later period; API scores arbitrary new bookings"],
      ["Output is meaningful for the client use case", "Tiers map to actions; High tier is 2.0× the base no-show rate"],
      ["Methodology can be explained and defended", "This document; backend/README.md; 251 tests encode the reasoning"],
      ["Reproducible from the submitted repository", "make setup && make train && make test; CI runs both suites plus a build"],
      ["Known limitations and assumptions documented", "Section 6 risks; question 6 above; README limitations section"],
      ["Runs according to its documentation", "Verified locally, in Docker, and end to end against the dashboard"],
    ],
    [4300, CONTENT - 4300],
  ),

  h2("Section 12 — Optional directions (all four implemented)"),
  dataTable(
    ["Direction", "Implementation"],
    [
      ["Risk-level grouping", "Three tiers with capacity-derived thresholds stored in the artifact"],
      ["Explainability for individual predictions", "Per-prediction SHAP contributions, phrased in plain language"],
      ["Probability calibration", "Isotonic calibration fitted on a held-out slice; Brier 0.132; calibration table reported"],
      ["Simple operations dashboard", "React dashboard: triage ribbon, filters, detail drawer, what-if scoring, model page"],
    ],
    [4300, CONTENT - 4300],
  ),
];

/* ---- Reproduction ---- */
const repro = [
  h1("Reproducing this work"),
  rich([["cd backend && pip install -r requirements.txt", false, true]], { after: 40 }),
  rich([["python scripts/download_data.py", false, true], ["      fetch and verify the dataset"]], { after: 40 }),
  rich([["python -m src.models.train", false, true], ["            train, evaluate, write evaluation.json (~1 min)"]], { after: 40 }),
  rich([["python -m pytest", false, true], ["                      144 tests (160 with the end-to-end run)"]], { after: 40 }),
  rich([["uvicorn src.api.main:app --reload", false, true], ["     API and interactive docs on :8000"]], { after: 40 }),
  rich([["cd frontend && npm install && npm run dev", false, true], ["  dashboard on :5173"]], { after: 140 }),
  p("Or docker compose up --build for both. Deployment to Render and Vercel is covered in DEPLOY.md.", { after: 100 }),
  p("Test coverage: 95% backend, 97% frontend. The tests that matter most assert the leakage guarantee, the target polarity, that every reported metric is computed correctly, and that invalid input never produces a 500.", { after: 0 }),
];

/* ------------------------------------------------------------------ */
/* Assemble                                                             */
/* ------------------------------------------------------------------ */
const doc = new Document({
  creator: "MED-01 capstone",
  title: "MED-01 — No-Show Prediction — Student Response",
  styles: {
    default: {
      document: { run: { font: "Calibri", size: 19, color: INK } },
    },
  },
  sections: [{
    properties: {
      page: {
        size: { width: PAGE_W, height: 15840 },
        margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
      },
    },
    children: [
      ...cover,
      h1("5. Data & Problem Discovery"),
      section5,
      h1("6. Technical Proposal"),
      section6,
      ...results,
      ...section11,
      ...coverage,
      ...repro,
    ],
  }],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(__dirname + "/MED-01-Response.docx", buf);
  console.log("written", buf.length, "bytes");
});
