import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import "../i18n";
import i18n from "../i18n";
import { BookingRulesSection, type RulesErrors, type RulesSetter } from "./BookingRulesSection";
import type { RulesForm } from "./BookingRulesSummary";

const BASE: RulesForm = {
  minNoticeHours: "2",
  horizonDays: "30",
  stepMinutes: "30",
  maxFutureAppointments: "3",
  allowAnyProfessional: false,
  requireApproval: true,
  approvalExpiryHours: "24",
  cancelDeadlineHours: "12",
  cancelPolicyText: "",
};

function Harness({ initial = BASE, errors = {} }: { initial?: RulesForm; errors?: RulesErrors }) {
  const [form, setForm] = useState<RulesForm>(initial);
  const set: RulesSetter = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  return <BookingRulesSection form={form} errors={errors} set={set} />;
}

describe("BookingRulesSection (HU-92)", () => {
  it("shows three cards and the live summary", async () => {
    await i18n.changeLanguage("en");
    render(<Harness />);
    expect(screen.getByTestId("booking-rules-section")).toBeTruthy();
    expect(screen.getByTestId("booking-approval-section")).toBeTruthy();
    expect(screen.getByTestId("booking-cancel-section")).toBeTruthy();
    expect(screen.getByTestId("booking-rules-summary-headline").textContent).toBe("She can book from 2 hours from now up to 30 days from now.");
  });

  it("the + and − buttons change the number, keep it inside the limits and update the summary", async () => {
    await i18n.changeLanguage("en");
    render(<Harness />);
    await userEvent.click(screen.getByTestId("booking-min-notice-plus"));
    expect((screen.getByLabelText("Minimum notice") as HTMLInputElement).value).toBe("3");
    expect(screen.getByTestId("booking-rules-summary-headline").textContent).toContain("3 hours from now");

    const horizonMinus = screen.getByTestId("booking-horizon-minus");
    fireEvent.change(screen.getByLabelText("How many days ahead"), { target: { value: "1" } });
    expect((horizonMinus as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Future appointments per phone"), { target: { value: "20" } });
    expect((screen.getByTestId("booking-max-future-plus") as HTMLButtonElement).disabled).toBe(true);
  });

  it("typing a valid number still works and an invalid one shows the invalid summary", async () => {
    await i18n.changeLanguage("en");
    render(<Harness />);
    const horizon = screen.getByLabelText("How many days ahead");
    await userEvent.clear(horizon);
    await userEvent.type(horizon, "90");
    expect(screen.getByTestId("booking-rules-summary-headline").textContent).toContain("90 days from now");
    await userEvent.clear(horizon);
    await userEvent.type(horizon, "abc");
    expect(screen.getByTestId("booking-rules-summary-invalid")).toBeTruthy();
    expect(screen.queryByTestId("booking-rules-summary-headline")).toBeNull();
  });

  it("zero hours of notice reads «right now»", async () => {
    await i18n.changeLanguage("en");
    render(<Harness initial={{ ...BASE, minNoticeHours: "0" }} />);
    expect(screen.getByTestId("booking-rules-summary-headline").textContent).toContain("from right now");
  });

  it("the gap between times is a segmented selector of 15 / 30 / 60 minutes", async () => {
    await i18n.changeLanguage("en");
    render(<Harness />);
    expect((screen.getByTestId("booking-step-minutes-30") as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByTestId("booking-step-minutes-15"));
    expect((screen.getByTestId("booking-step-minutes-15") as HTMLInputElement).checked).toBe(true);
    expect(within(screen.getByTestId("booking-rules-summary-list")).getByText(/every 15 minutes/)).toBeTruthy();
  });

  it("the time to answer exists only with manual approval", async () => {
    await i18n.changeLanguage("en");
    render(<Harness />);
    expect(screen.getByLabelText("Time to answer")).toBeTruthy();
    await userEvent.click(screen.getByTestId("booking-approval-auto"));
    expect(screen.queryByLabelText("Time to answer")).toBeNull();
    expect(within(screen.getByTestId("booking-rules-summary-list")).getByText("The booking is confirmed right away.")).toBeTruthy();
  });

  it("the summary tells whether «Any» is allowed and the cancellation limit", async () => {
    await i18n.changeLanguage("en");
    render(<Harness />);
    const list = screen.getByTestId("booking-rules-summary-list");
    expect(within(list).getByText("She has to pick a professional.")).toBeTruthy();
    await userEvent.click(screen.getByTestId("booking-any-professional"));
    expect(within(list).getByText(/She can pick «Any»/)).toBeTruthy();
    expect(within(list).getByText("She can cancel or reschedule up to 12 hours before.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Time limit to cancel or reschedule"), { target: { value: "0" } });
    expect(within(list).getByText("She can cancel or reschedule up to the appointment time.")).toBeTruthy();
  });

  it("on a phone the list of rules is folded under a toggle", async () => {
    await i18n.changeLanguage("en");
    render(<Harness />);
    const toggle = screen.getByTestId("booking-rules-summary-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("shows the field errors under the right number", async () => {
    await i18n.changeLanguage("en");
    render(<Harness errors={{ horizon: "Enter a whole number between 1 and 365. Example: 30" }} />);
    expect(screen.getByRole("alert").textContent).toContain("between 1 and 365");
    expect(screen.getByLabelText("How many days ahead").getAttribute("aria-invalid")).toBe("true");
  });
});
