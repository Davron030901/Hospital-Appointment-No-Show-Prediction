import { useEffect, useState } from "react";

import { MODE, fetchModelInfo } from "../api/client";
import { ErrorState, InlineSkeleton } from "../components/States";
import { tierOf } from "../lib/risk";

/**
 * What the model is and where it falls short.
 *
 * Staff are being asked to spend their time on this ranking, so the page
 * states plainly how often it is right -- and, just as plainly, who it tends
 * to miss.
 */
export function ModelPage() {
  const [state, setState] = useState({ status: "loading", info: null, error: null });

  const load = () => {
    setState({ status: "loading", info: null, error: null });
    fetchModelInfo()
      .then((info) => setState({ status: "ready", info, error: null }))
      .catch((error) => setState({ status: "error", info: null, error }));
  };

  useEffect(load, []);

  const metrics = state.info?.metrics ?? {};

  return (
    <>
      <header className="mb-5">
        <p className="eyebrow">Model</p>
        <h1 className="mt-1 text-2xl sm:text-[26px]">How the ranking performs</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-soft">
          Measured on appointments the model never saw during training, taken
          from a later period than the ones it learned from.
        </p>
      </header>

      {state.status === "error" ? (
        <ErrorState error={state.error} onRetry={load} />
      ) : (
        <div className="space-y-4">
          <section className="rounded-card border border-rule bg-surface p-4 sm:p-5">
            <h2 className="text-sm font-semibold">Version</h2>
            <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              <Row label="Model">
                {state.status === "loading" ? <InlineSkeleton /> : state.info.name}
              </Row>
              <Row label="Version" mono>
                {state.status === "loading" ? <InlineSkeleton /> : state.info.version}
              </Row>
              <Row label="Trained" mono>
                {state.status === "loading" ? (
                  <InlineSkeleton className="h-5 w-40" />
                ) : (
                  new Date(state.info.trained_at).toLocaleString()
                )}
              </Row>
              <Row label="Data source">Public outpatient appointment records</Row>
            </dl>
          </section>

          <section className="rounded-card border border-rule bg-surface p-4 sm:p-5">
            <h2 className="text-sm font-semibold">Accuracy</h2>
            {MODE === "demo" ? (
              <p className="mt-2 text-sm text-ink-soft">
                Figures appear here when the dashboard is connected to the risk
                service. The bundled demo uses saved scores, so it has no live
                metrics to report.
              </p>
            ) : (
              <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Metric
                  label="PR-AUC"
                  value={metrics.pr_auc}
                  hint="Ranking quality on a rare outcome. Higher is better."
                />
                <Metric
                  label="ROC-AUC"
                  value={metrics.roc_auc}
                  hint="Chance a missed appointment outranks an attended one."
                />
                <Metric
                  label="Precision"
                  value={metrics.precision}
                  hint="Of those flagged High, how many really miss."
                />
                <Metric
                  label="Recall"
                  value={metrics.recall}
                  hint="Of all missed appointments, how many were flagged."
                />
              </dl>
            )}
          </section>

          <section className="rounded-card border border-rule bg-surface p-4 sm:p-5">
            <h2 className="text-sm font-semibold">What the tiers mean</h2>
            <ul className="mt-3 divide-y divide-rule-soft border-t border-rule-soft">
              {["High", "Medium", "Low"].map((tier) => {
                const t = tierOf(tier);
                return (
                  <li key={tier} className="flex gap-3 py-3">
                    <span aria-hidden="true" className={`mt-1 text-[10px] ${t.text}`}>
                      {t.glyph}
                    </span>
                    <div>
                      <p className="text-sm font-medium">
                        {t.label} — {t.action}
                      </p>
                      <p className="text-sm text-ink-soft">{t.blurb}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-xs text-ink-soft">
              The cut-off between tiers is set by how many patients the desk can
              realistically contact, not by a fixed percentage. Move the handle on
              the schedule to see the trade.
            </p>
          </section>

          <section className="rounded-card border border-rule bg-surface p-4 sm:p-5">
            <h2 className="text-sm font-semibold">Where it falls short</h2>
            <ul className="mt-3 space-y-2.5 text-sm text-ink-soft">
              <li>
                <span className="font-medium text-ink">
                  It flags far fewer older patients.
                </span>{" "}
                On the test set the model caught about half of the missed
                appointments among patients aged 13&ndash;25, but only a small
                fraction among those over 60. Older patients who are likely to miss
                will often sit in the Low tier, so do not treat a low score as
                clearance.
              </li>
              <li>
                <span className="font-medium text-ink">It predicts, it doesn&rsquo;t explain.</span>{" "}
                &ldquo;Reminder already sent&rdquo; lowers the score because reminders
                went to patients who were already likely to attend &mdash; not
                because sending one makes attendance more likely.
              </li>
              <li>
                <span className="font-medium text-ink">
                  It learned from another network.
                </span>{" "}
                The training data comes from a different health system and time
                period, so expect the numbers to shift once it sees this
                network&rsquo;s own bookings.
              </li>
              <li>
                <span className="font-medium text-ink">It never decides anything.</span>{" "}
                No appointment is cancelled, moved or deprioritised by this tool.
                It orders a call list; staff make every call.
              </li>
            </ul>
          </section>
        </div>
      )}
    </>
  );
}

function Row({ label, children, mono = false }) {
  return (
    <div className="flex justify-between gap-4 border-b border-rule-soft pb-2">
      <dt className="text-ink-soft">{label}</dt>
      <dd className={mono ? "tabular" : ""}>{children}</dd>
    </div>
  );
}

function Metric({ label, value, hint }) {
  return (
    <div className="rounded-md border border-rule-soft p-3">
      <p className="eyebrow">{label}</p>
      <p className="tabular mt-1 text-2xl font-medium">
        {value == null ? "—" : value.toFixed(3)}
      </p>
      <p className="mt-1 text-xs text-ink-faint">{hint}</p>
    </div>
  );
}
