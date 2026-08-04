import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { MODE, checkAppointment, fetchNeighbourhoods } from "../api/client";
import { RiskScore } from "../components/RiskBadge";
import { ErrorState } from "../components/States";
import { factorWeight, phraseFactor, tierOf } from "../lib/risk";

const today = new Date();
const inTwoWeeks = new Date(today.getTime() + 14 * 86_400_000);
const iso = (date) => date.toISOString().slice(0, 10);

const BLANK = {
  age: 35,
  gender: "F",
  scheduledAt: iso(today),
  appointmentAt: iso(inTwoWeeks),
  neighbourhood: "",
  priorAppointments: 0,
  priorNoShows: 0,
  smsReceived: false,
  scholarship: false,
  hypertension: false,
  diabetes: false,
  alcoholism: false,
  handicap: 0,
};

/**
 * Score a single hypothetical appointment.
 *
 * Used two ways in practice: checking a specific booking that a clerk is
 * unsure about, and getting a feel for which factors move the number.
 */
export function CheckPage() {
  const [form, setForm] = useState(BLANK);
  const [neighbourhoods, setNeighbourhoods] = useState([]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [issues, setIssues] = useState({});

  useEffect(() => {
    fetchNeighbourhoods()
      .then((values) => {
        setNeighbourhoods(values);
        setForm((prev) => ({ ...prev, neighbourhood: prev.neighbourhood || values[0] }));
      })
      .catch(() => setNeighbourhoods([]));
  }, []);

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));

  /** Same rules as the API's validators, so problems surface before the trip. */
  const validate = () => {
    const found = {};
    if (form.age < 0 || form.age > 120) found.age = "Enter an age between 0 and 120.";
    if (new Date(form.appointmentAt) < new Date(form.scheduledAt))
      found.appointmentAt = "The appointment can't be before it was booked.";
    if (Number(form.priorNoShows) > Number(form.priorAppointments))
      found.priorNoShows = "Missed visits can't exceed total past visits.";
    if (!form.neighbourhood) found.neighbourhood = "Choose a neighbourhood.";
    setIssues(found);
    return Object.keys(found).length === 0;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!validate()) return;
    setBusy(true);
    setError(null);
    try {
      setResult(
        await checkAppointment({
          ...form,
          scheduledAt: `${form.scheduledAt}T09:00:00`,
          appointmentAt: `${form.appointmentAt}T09:00:00`,
        }),
      );
    } catch (caught) {
      setError(caught);
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="mb-5">
        <p className="eyebrow">Check</p>
        <h1 className="mt-1 text-2xl sm:text-[26px]">Score one appointment</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-soft">
          Enter the details of a booking to see its estimated no-show risk before
          it is added to the day&rsquo;s call list.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-5">
        <form onSubmit={submit} className="rounded-card border border-rule bg-surface p-4 sm:p-5 lg:col-span-3">
          <Fieldset legend="Appointment">
            <Grid>
              <Field label="Booked on" error={issues.scheduledAt}>
                <input
                  type="date"
                  value={form.scheduledAt}
                  onChange={(e) => set({ scheduledAt: e.target.value })}
                  className={input}
                />
              </Field>
              <Field label="Appointment date" error={issues.appointmentAt}>
                <input
                  type="date"
                  value={form.appointmentAt}
                  onChange={(e) => set({ appointmentAt: e.target.value })}
                  className={input}
                />
              </Field>
              <Field label="Neighbourhood" error={issues.neighbourhood}>
                <select
                  value={form.neighbourhood}
                  onChange={(e) => set({ neighbourhood: e.target.value })}
                  className={input}
                >
                  {neighbourhoods.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="flex items-end">
                <Toggle
                  checked={form.smsReceived}
                  onChange={(v) => set({ smsReceived: v })}
                  label="Reminder already sent"
                />
              </div>
            </Grid>
          </Fieldset>

          <Fieldset legend="Patient">
            <Grid>
              <Field label="Age" error={issues.age}>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={form.age}
                  onChange={(e) => set({ age: Number(e.target.value) })}
                  className={`${input} tabular`}
                />
              </Field>
              <Field label="Sex on file">
                <select
                  value={form.gender}
                  onChange={(e) => set({ gender: e.target.value })}
                  className={input}
                >
                  <option value="F">Female</option>
                  <option value="M">Male</option>
                </select>
              </Field>
              <Field label="Past appointments">
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={form.priorAppointments}
                  onChange={(e) => set({ priorAppointments: Number(e.target.value) })}
                  className={`${input} tabular`}
                />
              </Field>
              <Field label="Of those, missed" error={issues.priorNoShows}>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={form.priorNoShows}
                  onChange={(e) => set({ priorNoShows: Number(e.target.value) })}
                  className={`${input} tabular`}
                />
              </Field>
            </Grid>
          </Fieldset>

          <Fieldset legend="On file">
            <div className="grid gap-2 sm:grid-cols-2">
              {[
                ["scholarship", "Welfare programme"],
                ["hypertension", "Hypertension"],
                ["diabetes", "Diabetes"],
                ["alcoholism", "Alcohol dependency"],
              ].map(([key, label]) => (
                <Toggle
                  key={key}
                  checked={form[key]}
                  onChange={(v) => set({ [key]: v })}
                  label={label}
                />
              ))}
            </div>
          </Fieldset>

          <div className="mt-5 flex flex-wrap gap-2 border-t border-rule-soft pt-4">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-11 items-center gap-2 rounded-md bg-theatre px-4 text-sm font-medium text-paper hover:bg-theatre-deep disabled:opacity-60"
            >
              {busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
              {busy ? "Scoring" : "Score this appointment"}
            </button>
            <button
              type="button"
              onClick={() => {
                setForm(BLANK);
                setResult(null);
                setIssues({});
              }}
              className="min-h-11 rounded-md border border-rule px-4 text-sm font-medium hover:bg-surface-sunk"
            >
              Reset
            </button>
          </div>
        </form>

        <div className="lg:col-span-2">
          <ResultPanel result={result} error={error} onRetry={() => setError(null)} />
        </div>
      </div>
    </>
  );
}

const input =
  "w-full rounded-md border border-rule bg-surface px-2.5 py-2 text-sm";

function ResultPanel({ result, error, onRetry }) {
  if (error) return <ErrorState error={error} onRetry={onRetry} />;

  if (!result) {
    return (
      <div className="rounded-card border border-dashed border-rule bg-surface/60 px-5 py-12 text-center">
        <p className="text-sm font-medium">No score yet</p>
        <p className="mx-auto mt-1 max-w-xs text-sm text-ink-soft">
          Fill in the appointment and select{" "}
          <span className="font-medium">Score this appointment</span> to see the
          estimate and what drives it.
        </p>
      </div>
    );
  }

  const t = tierOf(result.riskTier);

  return (
    <div className="animate-fade-up space-y-4">
      <div className={`rounded-card border ${t.border}/25 ${t.bg} p-5`}>
        <p className="eyebrow">Estimated risk</p>
        <div className="mt-2">
          <RiskScore score={result.riskScore} tier={result.riskTier} />
        </div>
        <p className="mt-1 text-sm text-ink-soft">{t.blurb}</p>
        <p className="mt-3 border-t border-ink/8 pt-3 text-sm font-medium">
          Suggested: {t.action}
        </p>
      </div>

      <div className="rounded-card border border-rule bg-surface p-5">
        <h2 className="text-sm font-semibold">What drives this score</h2>
        <ul className="mt-3 space-y-2.5">
          {result.topFactors.map((factor) => {
            const raises = factor.direction === "increases";
            return (
              <li key={factor.feature}>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm">{phraseFactor(factor)}</p>
                  <span
                    className={`shrink-0 text-[11px] font-medium ${
                      raises ? "text-risk-high" : "text-risk-low"
                    }`}
                  >
                    {raises ? "raises" : "lowers"}
                  </span>
                </div>
                <div className="mt-1.5 h-1 w-full rounded-full bg-surface-sunk">
                  <div
                    className={`h-full rounded-full ${raises ? "bg-risk-high" : "bg-risk-low"}`}
                    style={{ width: `${factorWeight(factor, result.topFactors) * 100}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>

        {result.approximate ? (
          <p className="mt-4 rounded-md bg-surface-sunk px-3 py-2 text-xs text-ink-soft">
            Demo mode: this estimate comes from a simplified stand-in, not the
            trained model. Point <code className="tabular">VITE_API_BASE_URL</code>{" "}
            at the risk service for real scores.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Fieldset({ legend, children }) {
  return (
    <fieldset className="mt-4 first:mt-0">
      <legend className="eyebrow mb-2">{legend}</legend>
      {children}
    </fieldset>
  );
}

const Grid = ({ children }) => <div className="grid gap-3 sm:grid-cols-2">{children}</div>;

function Field({ label, error, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-risk-high">{error}</span> : null}
    </label>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md border border-rule px-3 text-sm hover:bg-surface-sunk">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 accent-[#17453f]"
      />
      {label}
    </label>
  );
}
