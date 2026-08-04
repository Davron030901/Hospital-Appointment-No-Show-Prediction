import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The schedule-loading half of the client, complementing `client.test.js`
 * (which covers the single-prediction contract and error handling).
 */

const FIXTURE = {
  generatedAt: "2026-03-01T09:00:00",
  modelVersion: "0.1.0",
  thresholds: { medium: 0.24, high: 0.34 },
  disclaimer: "Decision-support estimate only.",
  appointments: [
    {
      id: "APT-1",
      patientInitials: "A.B.",
      appointmentAt: "2026-03-04T09:00:00",
      scheduledAt: "2026-02-01T09:00:00",
      neighbourhood: "Centro",
      gender: "F",
      age: 30,
      probability: 0.5,
      riskScore: 50,
      riskTier: "High",
      topFactors: [],
      contactStatus: "none",
    },
    {
      id: "APT-2",
      patientInitials: "C.D.",
      appointmentAt: "2026-03-04T10:00:00",
      scheduledAt: "2026-03-01T09:00:00",
      neighbourhood: "Praia",
      gender: "M",
      age: 60,
      probability: 0.1,
      riskScore: 10,
      riskTier: "Low",
      topFactors: [],
      // contactStatus deliberately absent
    },
  ],
};

async function loadClient({ live }) {
  vi.resetModules();
  vi.stubEnv("VITE_API_BASE_URL", live ? "http://api.test" : "");
  return import("./client");
}

// Must be async: `loadDemo` chains `.then()` onto the fetch result.
const fixtureResponse = async () => ({ ok: true, status: 200, json: async () => FIXTURE });

beforeEach(() => {
  vi.unstubAllEnvs();
});

describe("fetchSchedule — demo mode", () => {
  it("returns the fixture's appointments", async () => {
    vi.stubGlobal("fetch", vi.fn(fixtureResponse));
    const { fetchSchedule } = await loadClient({ live: false });

    const schedule = await fetchSchedule();
    expect(schedule.appointments).toHaveLength(2);
    expect(schedule.thresholds).toEqual({ medium: 0.24, high: 0.34 });
  });

  it("defaults a missing contact status rather than leaving it undefined", async () => {
    vi.stubGlobal("fetch", vi.fn(fixtureResponse));
    const { fetchSchedule } = await loadClient({ live: false });

    const schedule = await fetchSchedule();
    expect(schedule.appointments[1].contactStatus).toBe("none");
  });

  it("fetches the fixture once even across several calls", async () => {
    const fetchMock = vi.fn(fixtureResponse);
    vi.stubGlobal("fetch", fetchMock);
    const { fetchSchedule } = await loadClient({ live: false });

    await fetchSchedule();
    await fetchSchedule();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces a readable error if the fixture is missing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404 })));
    const { fetchSchedule } = await loadClient({ live: false });

    await expect(fetchSchedule()).rejects.toThrow(/demo schedule/i);
  });
});

describe("fetchSchedule — live mode", () => {
  const liveFetch = (predictions) =>
    vi.fn(async (url) => {
      if (String(url).includes("/predict/batch")) {
        return { ok: true, status: 200, json: async () => ({ predictions }) };
      }
      return fixtureResponse();
    });

  it("scores the schedule through the batch endpoint", async () => {
    const fetchMock = liveFetch([
      {
        appointment_ref: "APT-1",
        probability: 0.77,
        risk_score: 77,
        risk_tier: "High",
        top_factors: [],
        threshold_medium: 0.2,
        threshold_high: 0.3,
      },
      {
        appointment_ref: "APT-2",
        probability: 0.05,
        risk_score: 5,
        risk_tier: "Low",
        top_factors: [],
        threshold_medium: 0.2,
        threshold_high: 0.3,
      },
    ]);
    vi.stubGlobal("fetch", fetchMock);

    const { fetchSchedule } = await loadClient({ live: true });
    const schedule = await fetchSchedule();

    expect(schedule.appointments[0].probability).toBe(0.77);
    expect(schedule.appointments[0].riskTier).toBe("High");
    // Thresholds come from the live model, not the stale fixture.
    expect(schedule.thresholds).toEqual({ medium: 0.2, high: 0.3 });
  });

  it("matches predictions by reference, not by array position", async () => {
    // Returned in the opposite order to the request.
    vi.stubGlobal("fetch", liveFetch([
      {
        appointment_ref: "APT-2",
        probability: 0.05,
        risk_score: 5,
        risk_tier: "Low",
        top_factors: [],
        threshold_medium: 0.2,
        threshold_high: 0.3,
      },
      {
        appointment_ref: "APT-1",
        probability: 0.77,
        risk_score: 77,
        risk_tier: "High",
        top_factors: [],
        threshold_medium: 0.2,
        threshold_high: 0.3,
      },
    ]));

    const { fetchSchedule } = await loadClient({ live: true });
    const byId = Object.fromEntries(
      (await fetchSchedule()).appointments.map((a) => [a.id, a]),
    );

    expect(byId["APT-1"].probability).toBe(0.77);
    expect(byId["APT-2"].probability).toBe(0.05);
  });

  it("leaves an appointment untouched when the API skips it", async () => {
    vi.stubGlobal("fetch", liveFetch([
      {
        appointment_ref: "APT-1",
        probability: 0.77,
        risk_score: 77,
        risk_tier: "High",
        top_factors: [],
        threshold_medium: 0.2,
        threshold_high: 0.3,
      },
    ]));

    const { fetchSchedule } = await loadClient({ live: true });
    const schedule = await fetchSchedule();
    expect(schedule.appointments[1].probability).toBe(0.1); // fixture value
  });
});

describe("fetchModelInfo", () => {
  it("reports the fixture version and flags demo mode", async () => {
    vi.stubGlobal("fetch", vi.fn(fixtureResponse));
    const { fetchModelInfo } = await loadClient({ live: false });

    const info = await fetchModelInfo();
    expect(info.demo).toBe(true);
    expect(info.version).toBe("0.1.0");
  });

  it("passes the live response through untouched", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ version: "9.9.9", metrics: { pr_auc: 0.42 } }),
    })));

    const { fetchModelInfo } = await loadClient({ live: true });
    const info = await fetchModelInfo();
    expect(info.version).toBe("9.9.9");
    expect(info.metrics.pr_auc).toBe(0.42);
  });
});

describe("fetchNeighbourhoods", () => {
  it("derives a sorted, de-duplicated list from the fixture", async () => {
    vi.stubGlobal("fetch", vi.fn(fixtureResponse));
    const { fetchNeighbourhoods } = await loadClient({ live: false });

    expect(await fetchNeighbourhoods()).toEqual(["Centro", "Praia"]);
  });

  it("title-cases the API's upper-case values for display", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ neighbourhoods: ["JARDIM DA PENHA", "CENTRO"] }),
    })));

    const { fetchNeighbourhoods } = await loadClient({ live: true });
    expect(await fetchNeighbourhoods()).toEqual(["Jardim Da Penha", "Centro"]);
  });
});
