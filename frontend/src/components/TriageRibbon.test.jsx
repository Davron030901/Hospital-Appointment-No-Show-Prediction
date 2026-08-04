import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TriageRibbon } from "./TriageRibbon";

const appointment = (id, probability, riskTier) => ({
  id,
  probability,
  riskScore: Math.round(probability * 100),
  riskTier,
  patientInitials: "A.B.",
});

const SAMPLE = [
  appointment("1", 0.8, "High"),
  appointment("2", 0.6, "High"),
  appointment("3", 0.3, "Medium"),
  appointment("4", 0.1, "Low"),
  appointment("5", 0.05, "Low"),
];

const renderRibbon = (props = {}) =>
  render(
    <TriageRibbon
      appointments={SAMPLE}
      capacity={2}
      onCapacityChange={() => {}}
      {...props}
    />,
  );

describe("TriageRibbon", () => {
  it("reports how much of the expected loss the capacity covers", () => {
    renderRibbon();
    // Expected misses = 0.8+0.6+0.3+0.1+0.05 = 1.85 -> rounds to 2.
    // Top 2 cover 1.4, i.e. 76%.
    const readout = screen.getByText(/Contacting the top/i);
    expect(readout).toHaveTextContent("76%");
  });

  it("recomputes coverage when capacity changes", () => {
    const { rerender } = renderRibbon({ capacity: 1 });
    expect(screen.getByText(/Contacting the top/i)).toHaveTextContent("43%");

    rerender(
      <TriageRibbon appointments={SAMPLE} capacity={5} onCapacityChange={() => {}} />,
    );
    expect(screen.getByText(/Contacting the top/i)).toHaveTextContent("100%");
  });

  it("asks the operational question in plain language", () => {
    renderRibbon();
    expect(
      screen.getByLabelText(/how many patients can you contact today/i),
    ).toBeInTheDocument();
  });

  it("bounds the capacity control by the number of appointments", () => {
    renderRibbon();
    const slider = screen.getByRole("slider");
    expect(slider).toHaveAttribute("min", "0");
    expect(slider).toHaveAttribute("max", String(SAMPLE.length));
  });

  it("reports a new capacity when the handle moves", () => {
    const onCapacityChange = vi.fn();
    renderRibbon({ onCapacityChange });

    // jsdom does not translate arrow keys into range-input changes, so the
    // change event is dispatched directly.
    fireEvent.change(screen.getByRole("slider"), { target: { value: "4" } });
    expect(onCapacityChange).toHaveBeenCalledWith(4);
  });

  it("reports a number, not a string, so arithmetic downstream is safe", () => {
    const onCapacityChange = vi.fn();
    renderRibbon({ onCapacityChange });

    fireEvent.change(screen.getByRole("slider"), { target: { value: "3" } });
    expect(onCapacityChange.mock.calls[0][0]).toBeTypeOf("number");
  });

  it("describes the distribution for screen readers", () => {
    renderRibbon();
    expect(
      screen.getByRole("img", { name: /risk profile of 5 appointments/i }),
    ).toBeInTheDocument();
  });

  it("counts each tier in the legend", () => {
    renderRibbon();
    const legend = screen.getByText("High").closest("li");
    expect(legend).toHaveTextContent("2");
  });

  it("renders nothing rather than dividing by zero on an empty schedule", () => {
    const { container } = render(
      <TriageRibbon appointments={[]} capacity={0} onCapacityChange={() => {}} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("survives a schedule where nobody is at risk", () => {
    render(
      <TriageRibbon
        appointments={[appointment("1", 0, "Low")]}
        capacity={0}
        onCapacityChange={() => {}}
      />,
    );
    expect(screen.getByText(/Contacting the top/i)).toBeInTheDocument();
  });
});
