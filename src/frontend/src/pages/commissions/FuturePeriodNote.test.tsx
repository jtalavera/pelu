import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "../../test/renderWithTour";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../../i18n";
import { toYmd } from "../../lib/dateRange";
import { FuturePeriodNote } from "./FuturePeriodNote";

const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return toYmd(d);
};

function mount(periodTo: string | null) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <FuturePeriodNote periodTo={periodTo} />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("FuturePeriodNote · HU-COM-44", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("es");
  });
  afterEach(cleanup);

  it("warns when the period ends after today, and says what happens with the sales that come later", () => {
    mount(inDays(5));
    const note = screen.getByTestId("future-period-note");
    expect(note.textContent).toContain("todavía no pasó");
    expect(note.textContent).toContain("quedarán sin liquidar");
    expect(note.textContent).toContain("período siguiente");
  });

  it("is silent for a period that ends today, has ended, or has no end", () => {
    for (const to of [inDays(0), inDays(-1), "2026-01-31", null]) {
      mount(to);
      expect(screen.queryByTestId("future-period-note")).toBeNull();
      cleanup();
    }
  });
});
