import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import i18n from "../i18n";
import { CalendarBlocksBanner } from "./CalendarBlocksBanner";
import type { CalendarBlock } from "../api/timeOff";

const names = new Map([[7, "Ana"]]);
const day = (d: number, h = 0) => new Date(2026, 11, d, h).toISOString();

const absence: CalendarBlock = {
  kind: "TIME_OFF",
  id: 1,
  professionalId: 7,
  startAt: day(15),
  endAt: day(18),
  allDay: true,
  reason: "VACATION",
};
const closure: CalendarBlock = {
  kind: "CLOSURE",
  id: 2,
  startAt: day(25),
  endAt: day(26),
  allDay: true,
  reason: "OTHER",
};

function renderBanner(blocks: CalendarBlock[]) {
  return render(
    <I18nextProvider i18n={i18n}>
      <CalendarBlocksBanner blocks={blocks} professionalNames={names} />
    </I18nextProvider>,
  );
}

describe("CalendarBlocksBanner", () => {
  beforeEach(() => void i18n.changeLanguage("en"));
  afterEach(() => cleanup());

  it("shows nothing when the period has no blocks", () => {
    renderBanner([]);
    expect(screen.queryByTestId("calendar-blocks")).toBeNull();
  });

  it("tells the administrator who is away, why (absences only), and that it covers whole days", () => {
    renderBanner([absence, closure]);
    const a = screen.getByTestId("calendar-block-absence-1");
    expect(a.textContent).toContain("Ana");
    expect(a.textContent).toContain("Vacation");
    expect(a.textContent).toContain("all day");
    const c = screen.getByTestId("calendar-block-closure-2");
    expect(c.textContent).toContain("Whole salon");
    // HU-130: a closure never names its reason, even if the server sends one.
    expect(c.textContent).not.toContain("Other");
    expect(c.textContent).toContain("Not available");
  });

  it("a professional only learns that the time is not available (no reason from the server)", () => {
    renderBanner([
      { ...absence, reason: undefined },
      { ...closure, reason: undefined },
    ]);
    expect(screen.getByTestId("calendar-block-absence-1").textContent).toContain("Not available");
    expect(screen.getByTestId("calendar-block-absence-1").textContent).not.toContain("Vacation");
    expect(screen.getByTestId("calendar-block-closure-2").textContent).toContain("Not available");
  });

  it("shows the hours of a partial block", () => {
    renderBanner([{ ...absence, allDay: false, startAt: day(15, 10), endAt: day(15, 12) }]);
    const text = screen.getByTestId("calendar-block-absence-1").textContent ?? "";
    expect(text).not.toContain("all day");
    expect(text).toMatch(/10:00.*12:00/);
  });

  it("is translated to Spanish", () => {
    void i18n.changeLanguage("es");
    renderBanner([closure]);
    expect(screen.getByTestId("calendar-block-closure-2").textContent).toContain("Todo el salón");
  });
});
