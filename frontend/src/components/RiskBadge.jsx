import { tierOf } from "../lib/risk";

/**
 * The tier indicator used everywhere a risk appears.
 *
 * Always three signals at once: colour, glyph and word. Drop any one of them
 * and the badge still reads correctly.
 */
export function RiskBadge({ tier, size = "md" }) {
  const t = tierOf(tier);
  const dense = size === "sm";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border ${t.bg} ${t.text} ${t.border}/25 ${
        dense ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
      } font-medium whitespace-nowrap`}
    >
      <span aria-hidden="true" className="text-[9px] leading-none">
        {t.glyph}
      </span>
      {t.label}
    </span>
  );
}

/** Big numeric readout, e.g. on the detail panel. */
export function RiskScore({ score, tier, caption = "chance of missing" }) {
  const t = tierOf(tier);
  return (
    <div className="flex items-baseline gap-2">
      <span className={`tabular text-4xl font-medium ${t.text}`}>{score}%</span>
      <span className="text-sm text-ink-soft">{caption}</span>
    </div>
  );
}

/**
 * Compact inline bar for table rows: position on the 0-100 scale, with the
 * two tier thresholds marked so a number has context without a legend.
 */
export function RiskMeter({ score, tier, thresholds }) {
  const t = tierOf(tier);
  return (
    <div
      className="relative h-1.5 w-full min-w-14 rounded-full bg-surface-sunk"
      role="img"
      aria-label={`${score} out of 100, ${t.label} risk`}
    >
      <div
        className={`h-full rounded-full ${t.dot}`}
        style={{ width: `${Math.max(score, 2)}%` }}
      />
      {thresholds
        ? [thresholds.medium, thresholds.high].map((value) => (
            <span
              key={value}
              aria-hidden="true"
              className="absolute top-[-2px] h-[10px] w-px bg-ink/25"
              style={{ left: `${value * 100}%` }}
            />
          ))
        : null}
    </div>
  );
}
