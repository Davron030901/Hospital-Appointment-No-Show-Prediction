import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  dayKey,
  formatDay,
  formatTime,
  percent,
  pluralise,
  relativeDay,
} from "./format";

describe("time and day formatting", () => {
  it("renders a 24-hour clock, which is what a clinic schedule uses", () => {
    expect(formatTime("2026-03-04T14:30:00")).toBe("14:30");
  });

  it("pads a morning slot so times align in a column", () => {
    expect(formatTime("2026-03-04T09:05:00")).toBe("09:05");
  });

  it("includes the weekday, since staff plan by day of week", () => {
    expect(formatDay("2026-03-04T09:00:00")).toMatch(/Wed/);
  });

  it("buckets by calendar day for grouping the schedule", () => {
    expect(dayKey("2026-03-04T23:00:00Z")).toBe("2026-03-04");
  });

  it("gives the same key to two appointments on the same day", () => {
    expect(dayKey("2026-03-04T08:00:00Z")).toBe(dayKey("2026-03-04T17:00:00Z"));
  });
});

/**
 * `relativeDay` is the label a clerk reads first ("today", "tomorrow"), so it
 * is pinned to a fixed clock rather than left to depend on when tests run.
 */
describe("relative day labels", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-04T10:00:00"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("says today for the current day", () => {
    expect(relativeDay("2026-03-04T16:00:00")).toBe("today");
  });

  it("still says today for an appointment earlier this morning", () => {
    expect(relativeDay("2026-03-04T08:00:00")).toBe("today");
  });

  it("names tomorrow and yesterday rather than counting them", () => {
    expect(relativeDay("2026-03-05T09:00:00")).toBe("tomorrow");
    expect(relativeDay("2026-03-03T09:00:00")).toBe("yesterday");
  });

  it("counts forward for anything further ahead", () => {
    expect(relativeDay("2026-03-11T09:00:00")).toBe("in 7 days");
  });

  it("counts backward for anything further behind", () => {
    expect(relativeDay("2026-02-25T09:00:00")).toBe("7 days ago");
  });

  it("handles a month boundary", () => {
    expect(relativeDay("2026-04-03T09:00:00")).toBe("in 30 days");
  });
});

describe("percent", () => {
  it("rounds to whole numbers by default, since staff read them at a glance", () => {
    expect(percent(0.3712)).toBe("37%");
  });

  it("can keep a decimal where precision matters", () => {
    expect(percent(0.3712, 1)).toBe("37.1%");
  });

  it("handles both ends of the scale", () => {
    expect(percent(0)).toBe("0%");
    expect(percent(1)).toBe("100%");
  });
});

describe("pluralise", () => {
  it("uses the singular for exactly one", () => {
    expect(pluralise(1, "appointment", "appointments")).toBe("1 appointment");
  });

  it("uses the plural for none and for many", () => {
    expect(pluralise(0, "appointment", "appointments")).toBe("0 appointments");
    expect(pluralise(5, "appointment", "appointments")).toBe("5 appointments");
  });
});
