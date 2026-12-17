import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { StatusPill, type StatusTone } from "./StatusPill";
import { StatusBadge } from "./StatusBadge";
import { SifenStatusBadge } from "./SifenStatusBadge";

describe("StatusPill (HU-86: one form, five tones)", () => {
  it.each(["success", "warning", "danger", "info", "neutral"] as StatusTone[])(
    "%s has the tone mark and one coloured dot",
    (tone) => {
      render(<StatusPill tone={tone}>Estado</StatusPill>);
      const pill = screen.getByText("Estado");
      expect(pill.getAttribute("data-status-tone")).toBe(tone);
      expect(pill.querySelectorAll("span[aria-hidden]").length).toBe(1);
      expect(pill.textContent).toBe("Estado");
    },
  );

  it("passes data-* attributes through (testids keep working)", () => {
    render(
      <StatusPill tone="success" data-testid="x" data-status="APPROVED">
        Ok
      </StatusPill>,
    );
    expect(screen.getByTestId("x").getAttribute("data-status")).toBe("APPROVED");
  });
});

describe("the same status word has the same tone in every renderer", () => {
  const tone = (el: HTMLElement) => el.getAttribute("data-status-tone");

  it.each([
    ["PENDING", "warning"],
    ["CONFIRMED", "success"],
    ["IN_PROGRESS", "info"],
    ["COMPLETED", "success"],
    ["CANCELLED", "danger"],
    ["NO_SHOW", "neutral"],
    ["ACTIVE", "success"],
    ["INACTIVE", "neutral"],
    ["OPEN", "success"],
    ["CLOSED", "neutral"],
    ["VOIDED", "neutral"],
    ["SUSPENDED", "danger"],
    ["SOMETHING_NEW", "neutral"],
  ])("StatusBadge %s → %s", (status, expected) => {
    render(<StatusBadge status={status} />);
    expect(tone(screen.getByText(/./))).toBe(expected);
  });

  it.each([
    ["QUEUED", "info"],
    ["APPROVED", "success"],
    ["APPROVED_WITH_OBSERVATION", "success"],
    ["REJECTED", "danger"],
    ["CANCELLED", "danger"],
    ["UNKNOWN", "warning"],
  ])("SifenStatusBadge %s → %s", (status, expected) => {
    const { container } = render(<SifenStatusBadge status={status} />);
    expect(tone(container.querySelector("[data-status-tone]") as HTMLElement)).toBe(expected);
  });

  it("SifenStatusBadge shows a dash when there is no status", () => {
    const { container } = render(<SifenStatusBadge status={null} />);
    expect(container.textContent).toBe("—");
  });
});
