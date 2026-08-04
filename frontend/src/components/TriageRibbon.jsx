import { useId, useMemo } from "react";
import { Phone } from "lucide-react";

import { TIER_HEX, tierOf } from "../lib/risk";
import { pluralise } from "../lib/format";

/**
 * The triage ribbon.
 *
 * Every appointment in the current view becomes one slice, ordered by risk,
 * tallest and darkest on the left. That shape is the whole judgement call in
 * one glance: how steeply risk falls off, and therefore how far down the list
 * it is worth working.
 *
 * The handle sets how many patients the desk can actually contact today. The
 * model's operating threshold is chosen the same way -- by capacity, not by a
 * fixed cut-off -- so this control is the model's real decision, exposed.
 */
export function TriageRibbon({ appointments, capacity, onCapacityChange }) {
  const gradientId = useId();

  const ranked = useMemo(
    () => [...appointments].sort((a, b) => b.probability - a.probability),
    [appointments],
  );

  const total = ranked.length;
  const expectedMisses = useMemo(
    () => ranked.reduce((sum, a) => sum + a.probability, 0),
    [ranked],
  );
  const covered = useMemo(
    () => ranked.slice(0, capacity).reduce((sum, a) => sum + a.probability, 0),
    [ranked, capacity],
  );

  if (total === 0) return null;

  const coverage = expectedMisses > 0 ? covered / expectedMisses : 0;
  const cutPercent = total > 0 ? (capacity / total) * 100 : 0;
  const maxScore = Math.max(...ranked.map((a) => a.riskScore), 1);

  return (
    <section
      aria-labelledby={`${gradientId}-title`}
      className="rounded-card border border-rule bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <p className="eyebrow">Today&rsquo;s call list</p>
          <h2 id={`${gradientId}-title`} className="mt-1 text-lg">
            Work down from the left
          </h2>
        </div>

        {/* The readout: what this capacity actually buys you. */}
        <p className="max-w-md text-sm text-ink-soft">
          Contacting the top{" "}
          <span className="tabular font-medium text-ink">{capacity}</span> of{" "}
          <span className="tabular">{total}</span> covers{" "}
          <span className="tabular font-medium text-ink">
            {Math.round(coverage * 100)}%
          </span>{" "}
          of the{" "}
          <span className="tabular font-medium text-ink">
            {Math.round(expectedMisses)}
          </span>{" "}
          appointments expected to be missed.
        </p>
      </div>

      {/* ---------------------------------------------------------------- */}
      {/* The ribbon                                                        */}
      {/* ---------------------------------------------------------------- */}
      <div className="mt-4">
        <div
          className="relative flex h-24 items-end gap-px overflow-hidden rounded-sm bg-surface-sunk/60 px-px sm:h-28"
          role="img"
          aria-label={`Risk profile of ${total} appointments, highest first. ${pluralise(
            capacity,
            "appointment is",
            "appointments are",
          )} inside the contact capacity.`}
        >
          {ranked.map((appointment, index) => {
            const inCallList = index < capacity;
            const height = 14 + (appointment.riskScore / maxScore) * 86;
            return (
              <span
                key={appointment.id}
                className="animate-rise min-w-px flex-1 rounded-t-[1px]"
                style={{
                  height: `${height}%`,
                  backgroundColor: TIER_HEX[appointment.riskTier],
                  opacity: inCallList ? 1 : 0.28,
                  animationDelay: `${Math.min(index * 3, 420)}ms`,
                }}
                title={`${appointment.patientInitials} · ${appointment.riskScore}% · ${appointment.riskTier}`}
              />
            );
          })}

          {/* The capacity cut line sits on top of the band. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-px bg-ink"
            style={{ left: `${cutPercent}%` }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 -translate-x-1/2 rounded-sm bg-ink px-1.5 py-0.5 text-[10px] font-medium text-paper"
            style={{ left: `${cutPercent}%` }}
          >
            cut
          </span>
        </div>

        {/* ---------------------------------------------------------------- */}
        {/* The handle                                                        */}
        {/* ---------------------------------------------------------------- */}
        <label className="mt-3 block">
          <span className="flex items-center gap-2 text-sm font-medium">
            <Phone size={14} aria-hidden="true" className="text-theatre" />
            How many patients can you contact today?
            <span className="tabular ml-auto text-base font-medium">{capacity}</span>
          </span>
          <input
            type="range"
            className="capacity-range mt-1"
            min={0}
            max={total}
            step={1}
            value={capacity}
            onChange={(event) => onCapacityChange(Number(event.target.value))}
            aria-describedby={`${gradientId}-help`}
          />
          <span id={`${gradientId}-help`} className="sr-only">
            Sets how many of the highest-risk appointments appear in the call list.
          </span>
        </label>

        <TierLegend ranked={ranked} />
      </div>
    </section>
  );
}

function TierLegend({ ranked }) {
  const counts = ranked.reduce((acc, a) => {
    acc[a.riskTier] = (acc[a.riskTier] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-rule-soft pt-3">
      {["High", "Medium", "Low"].map((tier) => {
        const t = tierOf(tier);
        return (
          <li key={tier} className="flex items-center gap-2 text-xs text-ink-soft">
            <span aria-hidden="true" className={`text-[9px] ${t.text}`}>
              {t.glyph}
            </span>
            <span className="font-medium text-ink">{t.label}</span>
            <span className="tabular">{counts[tier] ?? 0}</span>
            <span className="hidden text-ink-faint sm:inline">— {t.action}</span>
          </li>
        );
      })}
    </ul>
  );
}
