import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The client is the seam between the dashboard's camelCase world and the
 * API's snake_case contract. If those drift apart, every screen breaks at
 * once and only at runtime -- so the mapping is pinned down here.
 *
 * `MODE` is decided at module load from `import.meta.env`, so each test
 * stubs the env and re-imports with a fresh module registry.
 */
async function loadClient({ live }) {
  vi.resetModules();
  vi.stubEnv("VITE_API_BASE_URL", live ? "http://api.test" : "");
  return import("./client");
}

const FORM = {
  id: "APT-1",
  gender: "F",
  age: 34,
  scheduledAt: "2016-05-02T09:15:00",
  appointmentAt: "2016-05-23T00:00:00",
  neighbourhood: "Jardim Da Penha",
  scholarship: true,
  hypertension: false,
  diabetes: false,
  alcoholism: false,
  handicap: 0,
  smsReceived: true,
  priorAppointments: 4,
  priorNoShows: 2,
};

const okResponse = (body) => ({
  ok: true,
  status: 200,
  json: async () => body,
});

const PREDICTION = {
  probability: 0.31,
  risk_score: 31,
  risk_tier: "Medium",
  top_factors: [],
  threshold_medium: 0.24,
  threshold_high: 0.34,
};

beforeEach(() => {
  vi.unstubAllEnvs();
});

describe("mode selection", () => {
  it("runs on fixtures when no API base URL is configured", async () => {
    const { MODE } = await loadClient({ live: false });
    expect(MODE).toBe("demo");
  });

  it("switches to the live service when one is configured", async () => {
    const { MODE } = await loadClient({ live: true });
    expect(MODE).toBe("live");
  });
});

describe("request contract", () => {
  it("sends the API's snake_case field names", async () => {
    const fetchMock = vi.fn(async () => okResponse(PREDICTION));
    vi.stubGlobal("fetch", fetchMock);

    const { checkAppointment } = await loadClient({ live: true });
    await checkAppointment(FORM);

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("http://api.test/predict");

    const body = JSON.parse(options.body);
    expect(body).toMatchObject({
      appointment_ref: "APT-1",
      scheduled_at: "2016-05-02T09:15:00",
      appointment_at: "2016-05-23T00:00:00",
      sms_received: true,
      prior_appointments: 4,
      prior_no_shows: 2,
      hypertension: false,
    });
    // Nothing camelCase should survive the mapping.
    expect(Object.keys(body).some((key) => /[A-Z]/.test(key))).toBe(false);
  });

  it("upper-cases the neighbourhood, which the model stored that way", async () => {
    const fetchMock = vi.fn(async () => okResponse(PREDICTION));
    vi.stubGlobal("fetch", fetchMock);

    const { checkAppointment } = await loadClient({ live: true });
    await checkAppointment(FORM);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.neighbourhood).toBe("JARDIM DA PENHA");
  });

  it("coerces numeric fields, so a form string never reaches the model", async () => {
    const fetchMock = vi.fn(async () => okResponse(PREDICTION));
    vi.stubGlobal("fetch", fetchMock);

    const { checkAppointment } = await loadClient({ live: true });
    await checkAppointment({ ...FORM, age: "34", priorAppointments: "4" });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.age).toBeTypeOf("number");
    expect(body.prior_appointments).toBeTypeOf("number");
  });

  it("normalises the response back to the dashboard's own shape", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okResponse(PREDICTION)));

    const { checkAppointment } = await loadClient({ live: true });
    const result = await checkAppointment(FORM);

    expect(result).toMatchObject({
      probability: 0.31,
      riskScore: 31,
      riskTier: "Medium",
      thresholds: { medium: 0.24, high: 0.34 },
    });
  });
});

describe("error handling", () => {
  it("explains an unreachable service instead of surfacing a fetch error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));

    const { checkAppointment } = await loadClient({ live: true });
    await expect(checkAppointment(FORM)).rejects.toMatchObject({
      message: expect.stringMatching(/can't reach/i),
      detail: expect.stringMatching(/backend is running/i),
    });
  });

  it("says the model is missing when the API reports 503", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ detail: "No trained model." }),
    })));

    const { checkAppointment } = await loadClient({ live: true });
    await expect(checkAppointment(FORM)).rejects.toMatchObject({
      message: expect.stringMatching(/model isn't loaded/i),
      status: 503,
    });
  });

  it("unpacks FastAPI's validation errors into one readable line", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: false,
      status: 422,
      json: async () => ({
        detail: [
          { loc: ["body", "age"], msg: "Input should be less than 120" },
          { loc: ["body", "gender"], msg: "Invalid value" },
        ],
      }),
    })));

    const { checkAppointment } = await loadClient({ live: true });
    await expect(checkAppointment(FORM)).rejects.toMatchObject({
      message: expect.stringMatching(/need fixing/i),
      detail: expect.stringContaining("age: Input should be less than 120"),
    });
  });
});

describe("demo mode", () => {
  it("scores offline without touching the network", async () => {
    const fetchMock = vi.fn(async () =>
      okResponse({ thresholds: { medium: 0.24, high: 0.34 }, appointments: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { checkAppointment } = await loadClient({ live: false });
    const result = await checkAppointment(FORM);

    // The only fetch is for the local fixture, never a /predict call.
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes("predict")))
      .toBe(true);
    expect(result.approximate).toBe(true);
    expect(result.probability).toBeGreaterThan(0);
    expect(result.probability).toBeLessThan(1);
  });

  it("marks the offline estimate as approximate, so the UI can say so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      okResponse({ thresholds: { medium: 0.24, high: 0.34 }, appointments: [] }),
    ));

    const { checkAppointment } = await loadClient({ live: false });
    expect((await checkAppointment(FORM)).approximate).toBe(true);
  });

  it("gives a longer wait a higher risk than a same-day slot", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      okResponse({ thresholds: { medium: 0.24, high: 0.34 }, appointments: [] }),
    ));

    const { checkAppointment } = await loadClient({ live: false });
    const sameDay = await checkAppointment({
      ...FORM,
      scheduledAt: "2016-05-02T09:00:00",
      appointmentAt: "2016-05-02T09:00:00",
    });
    const farOff = await checkAppointment({
      ...FORM,
      scheduledAt: "2016-05-02T09:00:00",
      appointmentAt: "2016-07-02T09:00:00",
    });

    expect(farOff.probability).toBeGreaterThan(sameDay.probability);
  });
});
