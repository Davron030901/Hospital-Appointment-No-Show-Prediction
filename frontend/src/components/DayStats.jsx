import { useMemo } from "react";

import { TIER_HEX } from "../lib/risk";
import { dayKey, formatDay } from "../lib/format";

/**
 * The overview strip: four numbers a supervisor asks for at handover.
 *
 * Deliberately not a row of gradient stat cards -- the figures sit on plain
 * rules so the ribbon above stays the one thing that draws the eye.
 */
export function DayStats({ appointments }) {
  const stats = useMemo(() => {
    const total = appointments.length;
    const expected = appointments.reduce((sum, a) => sum + a.probability, 0);
    const flagged = appointments.filter((a) => a.riskTier !== "Low").length;
    const contacted = appointments.filter((a) => a.contactStatus !== "none").length;
    return { total, expected, flagged, contacted };
  }, [appointments]);

  const items = [
    { label: "Appointments", value: stats.total, hint: "in the current view" },
    {
      label: "Expected misses",
      value: Math.round(stats.expected),
      hint: stats.total ? `${Math.round((stats.expected / stats.total) * 100)}% of the view` : "—",
    },
    {
      // The business problem in the client's own terms: unused doctor
      // capacity. Assumes 20-minute slots.
      label: "Clinic time at risk",
      value: `${Math.round((stats.expected * 20) / 60)}h`,
      hint: "of doctor time likely to go unused",
    },
    {
      label: "Contacted",
      value: stats.contacted,
      hint: `${Math.max(stats.flagged - stats.contacted, 0)} flagged still to do`,
    },
  ];

  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-rule bg-rule sm:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="bg-surface px-4 py-3.5">
          <dt className="eyebrow">{item.label}</dt>
          <dd className="tabular mt-1 text-2xl font-medium">{item.value}</dd>
          <dd className="mt-0.5 text-xs text-ink-faint">{item.hint}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Expected misses per day, drawn as a stacked bar in the tier colours.
 *
 * Hand-drawn SVG rather than a charting library: the shape is simple, and
 * keeping it in-house means it inherits the palette exactly and adds no
 * dependency to a prototype.
 */
export function TrendChart({ appointments }) {
  const days = useMemo(() => {
    const buckets = new Map();
    for (const appointment of appointments) {
      const key = dayKey(appointment.appointmentAt);
      if (!buckets.has(key)) buckets.set(key, { key, High: 0, Medium: 0, Low: 0, total: 0 });
      const bucket = buckets.get(key);
      bucket[appointment.riskTier] += 1;
      bucket.total += 1;
    }
    return [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(0, 14);
  }, [appointments]);

  if (days.length < 2) return null;

  const max = Math.max(...days.map((d) => d.total), 1);

  return (
    <section className="rounded-card border border-rule bg-surface p-4 sm:p-5">
      <h2 className="text-sm font-semibold">Risk mix by day</h2>
      <p className="mt-0.5 text-xs text-ink-soft">
        How the schedule ahead breaks down. Tall days with a dark base need the
        most calling time.
      </p>

      <div className="mt-4 flex items-end gap-1.5 sm:gap-2.5">
        {days.map((day) => (
          <div key={day.key} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span className="tabular text-[10px] text-ink-faint">{day.total}</span>
            <div
              className="flex w-full flex-col-reverse overflow-hidden rounded-sm"
              style={{ height: `${(day.total / max) * 88 + 12}px` }}
              role="img"
              aria-label={`${formatDay(day.key)}: ${day.total} appointments, ${day.High} high risk, ${day.Medium} medium, ${day.Low} low`}
            >
              {["High", "Medium", "Low"].map((tier) =>
                day[tier] > 0 ? (
                  <div
                    key={tier}
                    style={{
                      backgroundColor: TIER_HEX[tier],
                      flexGrow: day[tier],
                      opacity: tier === "Low" ? 0.35 : 1,
                    }}
                  />
                ) : null,
              )}
            </div>
            <span className="truncate text-[10px] text-ink-faint">
              {formatDay(day.key).replace(",", "")}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
