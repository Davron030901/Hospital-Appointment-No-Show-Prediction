/**
 * Risk vocabulary for the interface.
 *
 * Colour is never the only signal: every tier also has a glyph and a word,
 * so the list stays readable in greyscale, on a projector, and for staff
 * with colour vision deficiency.
 */

export const TIERS = {
  High: {
    label: "High",
    glyph: "▲",
    order: 0,
    text: "text-risk-high",
    bg: "bg-risk-high-soft",
    dot: "bg-risk-high",
    border: "border-risk-high",
    action: "Call to confirm",
    blurb: "Most likely to miss. Worth a phone call.",
  },
  Medium: {
    label: "Medium",
    glyph: "◆",
    order: 1,
    text: "text-risk-medium",
    bg: "bg-risk-medium-soft",
    dot: "bg-risk-medium",
    border: "border-risk-medium",
    action: "Send a reminder",
    blurb: "Above average risk. An SMS is usually enough.",
  },
  Low: {
    label: "Low",
    glyph: "●",
    order: 2,
    text: "text-risk-low",
    bg: "bg-risk-low-soft",
    dot: "bg-risk-low",
    border: "border-risk-low",
    action: "No action needed",
    blurb: "Likely to attend. Leave alone unless capacity allows.",
  },
};

export const TIER_ORDER = ["High", "Medium", "Low"];

export function tierOf(tier) {
  return TIERS[tier] ?? TIERS.Low;
}

/** Hex values, for the SVG ribbon where Tailwind classes do not apply. */
export const TIER_HEX = {
  High: "#a33220",
  Medium: "#a8760f",
  Low: "#3e7c74",
};

export const CONTACT_STATUSES = {
  none: { label: "Not contacted", short: "—" },
  reminded: { label: "Reminder sent", short: "Reminded" },
  called: { label: "Called", short: "Called" },
  confirmed: { label: "Confirmed", short: "Confirmed" },
};

/**
 * Turn one model factor into a sentence a front-desk clerk can act on.
 * The model speaks in feature names; staff should never have to.
 */
export function phraseFactor(factor) {
  const raises = factor.direction === "increases";
  const map = {
    lead_days: raises
      ? `Booked ${factor.value} — long waits are missed more often`
      : `Booked ${factor.value} — short waits are usually kept`,
    prior_no_show_rate: raises
      ? `Past record: ${factor.value}`
      : `Good attendance record: ${factor.value}`,
    prior_no_shows: raises
      ? `${factor.value} missed appointment(s) on file`
      : "No missed appointments on file",
    prior_appointments: `${factor.value} previous appointment(s) on file`,
    is_new_patient:
      factor.value === "yes" ? "First appointment at the network" : "Known patient",
    sms_received:
      factor.value === "yes" ? "Reminder already sent" : "No reminder sent yet",
    age: `Age ${factor.value}`,
    age_band: `Age group ${factor.value}`,
    is_same_day:
      factor.value === "yes" ? "Same-day appointment" : "Booked in advance",
    scholarship:
      factor.value === "yes" ? "Enrolled in welfare programme" : "Not in welfare programme",
    neighbourhood: `Neighbourhood: ${factor.value}`,
    appointment_dow: `Falls on a ${factor.value}`,
    scheduled_dow: `Booked on a ${factor.value}`,
    hypertension: factor.value === "yes" ? "Hypertension on file" : "No hypertension on file",
    diabetes: factor.value === "yes" ? "Diabetes on file" : "No diabetes on file",
    alcoholism:
      factor.value === "yes" ? "Alcohol dependency on file" : "No alcohol dependency on file",
    chronic_condition_count: `${factor.value} chronic condition(s) on file`,
    handicap: `Disability support level ${factor.value}`,
    is_female: `Sex on file: ${factor.value}`,
  };
  return map[factor.feature] ?? `${factor.label}: ${factor.value}`;
}

/** Relative bar width for a factor, 0-1, scaled against the strongest one. */
export function factorWeight(factor, factors) {
  const max = Math.max(...factors.map((f) => Math.abs(f.contribution)), 0.0001);
  return Math.abs(factor.contribution) / max;
}
