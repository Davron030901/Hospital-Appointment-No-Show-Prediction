import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppointmentDetail } from "./AppointmentDetail";
import { AppointmentList } from "./AppointmentList";
import { RiskBadge, RiskMeter, RiskScore } from "./RiskBadge";
import { EmptySchedule, ErrorState, NoResults } from "./States";

const APPOINTMENT = {
  id: "APT-1",
  patientInitials: "H.E.",
  patientRef: "PT-415483",
  appointmentAt: "2026-03-04T10:15:00",
  scheduledAt: "2026-02-11T09:00:00",
  leadDays: 21,
  clinic: "Harbour Clinic",
  specialty: "Cardiology",
  doctor: "Dr. T. Alvarez",
  age: 34,
  gender: "F",
  neighbourhood: "Centro",
  smsReceived: false,
  priorAppointments: 6,
  priorNoShows: 5,
  probability: 0.72,
  riskScore: 72,
  riskTier: "High",
  contactStatus: "none",
  topFactors: [
    {
      feature: "lead_days",
      label: "Days between booking and appointment",
      value: "21 days ahead",
      contribution: 0.9,
      direction: "increases",
    },
    {
      feature: "prior_no_show_rate",
      label: "Past attendance record",
      value: "68% missed",
      contribution: -0.4,
      direction: "decreases",
    },
  ],
};

/* ------------------------------------------------------------------ */
/* Risk indicators                                                     */
/* ------------------------------------------------------------------ */
describe("RiskBadge", () => {
  it("names the tier in words, not only in colour", () => {
    render(<RiskBadge tier="High" />);
    expect(screen.getByText("High")).toBeInTheDocument();
  });

  it("renders each tier distinctly", () => {
    const { rerender } = render(<RiskBadge tier="Medium" />);
    expect(screen.getByText("Medium")).toBeInTheDocument();
    rerender(<RiskBadge tier="Low" />);
    expect(screen.getByText("Low")).toBeInTheDocument();
  });

  it("falls back to Low rather than rendering nothing for a bad tier", () => {
    render(<RiskBadge tier="Nonsense" />);
    expect(screen.getByText("Low")).toBeInTheDocument();
  });
});

describe("RiskScore", () => {
  it("shows the score as a percentage with a caption", () => {
    render(<RiskScore score={72} tier="High" />);
    expect(screen.getByText("72%")).toBeInTheDocument();
    expect(screen.getByText(/chance of missing/i)).toBeInTheDocument();
  });
});

describe("RiskMeter", () => {
  it("describes itself for screen readers", () => {
    render(<RiskMeter score={72} tier="High" />);
    expect(
      screen.getByRole("img", { name: /72 out of 100, High risk/i }),
    ).toBeInTheDocument();
  });

  it("stays visible at a score of zero", () => {
    const { container } = render(<RiskMeter score={0} tier="Low" />);
    const bar = container.querySelector(".rounded-full > div");
    expect(bar).toHaveStyle({ width: "2%" }); // minimum, so the bar is not invisible
  });
});

/* ------------------------------------------------------------------ */
/* Appointment list                                                    */
/* ------------------------------------------------------------------ */
const renderList = (props = {}) =>
  render(
    <AppointmentList
      groups={[["2026-03-04", [APPOINTMENT]]]}
      thresholds={{ medium: 0.24, high: 0.34 }}
      callListIds={new Set()}
      onSelect={() => {}}
      onStatusChange={() => {}}
      {...props}
    />,
  );

describe("AppointmentList", () => {
  it("groups appointments under their day", () => {
    renderList();
    // The day heading labels the section for screen readers too.
    expect(
      screen.getByRole("heading", { name: /Wednesday, 4 March|March 4/i }),
    ).toBeInTheDocument();
  });

  it("shows the patient by initials and reference, never a name", () => {
    renderList();
    expect(screen.getAllByText("H.E.").length).toBeGreaterThan(0);
    expect(screen.getByText("PT-415483")).toBeInTheDocument();
  });

  it("renders both a desktop table and mobile cards from the same data", () => {
    const { container } = renderList();
    // The table is hidden below `lg`; the card list is hidden above it.
    expect(container.querySelector("table")).toBeTruthy();
    expect(container.querySelector("ul.lg\\:hidden")).toBeTruthy();
    // Each renders the appointment once.
    expect(screen.getAllByText("H.E.")).toHaveLength(2);
  });

  it("opens the detail view when the row's chevron is used", () => {
    const onSelect = vi.fn();
    renderList({ onSelect });

    fireEvent.click(screen.getByLabelText(/open details for appointment APT-1/i));
    expect(onSelect).toHaveBeenCalledWith(APPOINTMENT);
  });

  it("logs a contact action without opening the row", () => {
    const onStatusChange = vi.fn();
    const onSelect = vi.fn();
    renderList({ onStatusChange, onSelect });

    fireEvent.click(screen.getAllByTitle("Called")[0]);
    expect(onStatusChange).toHaveBeenCalledWith("APT-1", "called");
    expect(onSelect).not.toHaveBeenCalled(); // click must not bubble
  });

  it("clears the status when the active action is pressed again", () => {
    const onStatusChange = vi.fn();
    renderList({
      groups: [["2026-03-04", [{ ...APPOINTMENT, contactStatus: "called" }]]],
      onStatusChange,
    });

    fireEvent.click(screen.getAllByTitle("Called")[0]);
    expect(onStatusChange).toHaveBeenCalledWith("APT-1", "none");
  });

  it("marks the rows inside the call list", () => {
    const { container } = renderList({ callListIds: new Set(["APT-1"]) });
    expect(container.querySelector("tr.bg-risk-high-soft\\/25")).toBeTruthy();
  });
});

/* ------------------------------------------------------------------ */
/* Detail drawer                                                       */
/* ------------------------------------------------------------------ */
const renderDetail = (props = {}) =>
  render(
    <AppointmentDetail
      appointment={APPOINTMENT}
      onClose={() => {}}
      onStatusChange={() => {}}
      {...props}
    />,
  );

describe("AppointmentDetail", () => {
  it("renders nothing when no appointment is selected", () => {
    const { container } = render(
      <AppointmentDetail appointment={null} onClose={() => {}} onStatusChange={() => {}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("is announced as a dialog", () => {
    renderDetail();
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  });

  it("leads with the score and the suggested action", () => {
    renderDetail();
    expect(screen.getByText("72%")).toBeInTheDocument();
    expect(screen.getByText(/Suggested: Call to confirm/i)).toBeInTheDocument();
  });

  it("explains factors in plain language, not feature names", () => {
    renderDetail();
    const dialog = within(screen.getByRole("dialog"));
    // Appears both as an explanation factor and in the details table.
    expect(dialog.getAllByText(/21 days ahead/).length).toBeGreaterThan(0);
    expect(
      dialog.getByText(/long waits are missed more often/i),
    ).toBeInTheDocument();
    expect(dialog.queryByText(/lead_days/)).not.toBeInTheDocument();
  });

  it("labels whether each factor raises or lowers the score", () => {
    renderDetail();
    expect(screen.getByText("raises")).toBeInTheDocument();
    expect(screen.getByText("lowers")).toBeInTheDocument();
  });

  it("states that logging is local and sends nothing", () => {
    renderDetail();
    expect(screen.getByText(/nothing is sent/i)).toBeInTheDocument();
  });

  it("carries the decision-support disclaimer", () => {
    renderDetail();
    expect(screen.getByText(/decision-support estimate only/i)).toBeInTheDocument();
  });

  it("shows attendance history in context", () => {
    renderDetail();
    expect(screen.getByText("5 missed of 6")).toBeInTheDocument();
  });

  it("says so plainly when there is no history", () => {
    renderDetail({
      appointment: { ...APPOINTMENT, priorAppointments: 0, priorNoShows: 0 },
    });
    expect(screen.getByText(/first appointment on file/i)).toBeInTheDocument();
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    renderDetail({ onClose });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes when the backdrop is used", () => {
    const onClose = vi.fn();
    renderDetail({ onClose });
    fireEvent.click(screen.getAllByLabelText(/close details/i)[0]);
    expect(onClose).toHaveBeenCalled();
  });

  it("restores page scrolling when it unmounts", () => {
    const { unmount } = renderDetail();
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("");
  });
});

/* ------------------------------------------------------------------ */
/* States                                                              */
/* ------------------------------------------------------------------ */
describe("States", () => {
  it("an error says what happened and what to do", () => {
    render(
      <ErrorState
        error={{ message: "Can't reach the risk service.", detail: "Check the backend." }}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText(/can't reach the risk service/i)).toBeInTheDocument();
    expect(screen.getByText(/check the backend/i)).toBeInTheDocument();
  });

  it("an error offers a retry", () => {
    const onRetry = vi.fn();
    render(<ErrorState error={{ message: "Failed" }} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("an error without a handler shows no dead retry button", () => {
    render(<ErrorState error={{ message: "Failed" }} />);
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
  });

  it("no results offers a way back rather than a dead end", () => {
    const onClear = vi.fn();
    render(<NoResults onClear={onClear} />);
    fireEvent.click(screen.getByRole("button", { name: /clear all filters/i }));
    expect(onClear).toHaveBeenCalled();
  });

  it("an empty schedule explains what will appear here", () => {
    render(<EmptySchedule />);
    expect(screen.getByText(/nothing scheduled yet/i)).toBeInTheDocument();
  });
});
