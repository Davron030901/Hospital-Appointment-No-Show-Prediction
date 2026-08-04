import { describe, expect, it } from "vitest";

import { TIERS, TIER_HEX, factorWeight, phraseFactor, tierOf } from "../lib/risk";

/**
 * The accessibility guarantee is the one worth pinning down: if a tier ever
 * ships with colour but no glyph or label, the interface silently stops
 * working for colour-blind staff and nobody notices.
 */
describe("tier vocabulary", () => {
  it("gives every tier a colour, a glyph and a word", () => {
    for (const [name, tier] of Object.entries(TIERS)) {
      expect(tier.glyph, `${name} has no glyph`).toBeTruthy();
      expect(tier.label, `${name} has no label`).toBeTruthy();
      expect(tier.text, `${name} has no colour class`).toMatch(/^text-risk-/);
    }
  });

  it("uses a distinct glyph per tier, so greyscale still reads", () => {
    const glyphs = Object.values(TIERS).map((t) => t.glyph);
    expect(new Set(glyphs).size).toBe(glyphs.length);
  });

  it("tells staff what to actually do for each tier", () => {
    expect(TIERS.High.action).toMatch(/call/i);
    expect(TIERS.Medium.action).toMatch(/reminder/i);
    expect(TIERS.Low.action).toMatch(/no action/i);
  });

  it("keeps the SVG hex values in step with the tier names", () => {
    expect(Object.keys(TIER_HEX).sort()).toEqual(Object.keys(TIERS).sort());
  });

  it("falls back to Low rather than crashing on an unknown tier", () => {
    expect(tierOf("Catastrophic")).toBe(TIERS.Low);
    expect(tierOf(undefined)).toBe(TIERS.Low);
  });
});

/**
 * Staff should never see a raw feature name. Every factor the model can
 * return has to come out as a sentence.
 */
describe("factor phrasing", () => {
  it("turns lead time into something a clerk can act on", () => {
    const phrase = phraseFactor({
      feature: "lead_days",
      label: "Days between booking and appointment",
      value: "21 days ahead",
      direction: "increases",
    });
    expect(phrase).toContain("21 days ahead");
    expect(phrase).not.toContain("lead_days");
  });

  it("reads a good attendance record differently from a bad one", () => {
    const base = { feature: "prior_no_show_rate", label: "x", value: "10% missed" };
    expect(phraseFactor({ ...base, direction: "decreases" })).toMatch(/good/i);
    expect(phraseFactor({ ...base, direction: "increases" })).not.toMatch(/good/i);
  });

  it("never leaks a snake_case feature name for any known feature", () => {
    for (const feature of Object.keys(TIERS).length ? [
      "lead_days", "prior_no_show_rate", "prior_no_shows", "prior_appointments",
      "is_new_patient", "sms_received", "age", "age_band", "is_same_day",
      "scholarship", "neighbourhood", "appointment_dow", "scheduled_dow",
      "hypertension", "diabetes", "alcoholism", "chronic_condition_count",
      "handicap", "is_female",
    ] : []) {
      const phrase = phraseFactor({
        feature,
        label: "Fallback label",
        value: "yes",
        direction: "increases",
      });
      expect(phrase, `${feature} leaked its column name`).not.toContain("_");
    }
  });

  it("falls back to the model's own label for an unrecognised feature", () => {
    const phrase = phraseFactor({
      feature: "something_new",
      label: "Something new",
      value: "42",
      direction: "increases",
    });
    expect(phrase).toBe("Something new: 42");
  });
});

describe("factor bar widths", () => {
  const factors = [
    { feature: "a", contribution: 1.0 },
    { feature: "b", contribution: -0.5 },
    { feature: "c", contribution: 0.25 },
  ];

  it("scales against the strongest factor", () => {
    expect(factorWeight(factors[0], factors)).toBe(1);
    expect(factorWeight(factors[1], factors)).toBe(0.5);
  });

  it("uses magnitude, so a strong negative factor still draws a long bar", () => {
    expect(factorWeight(factors[1], factors)).toBeGreaterThan(
      factorWeight(factors[2], factors),
    );
  });

  it("does not divide by zero when every contribution is zero", () => {
    const flat = [{ feature: "a", contribution: 0 }];
    expect(Number.isFinite(factorWeight(flat[0], flat))).toBe(true);
  });
});
