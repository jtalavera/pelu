import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/technicalRecord";
import type { TechnicalRecordView } from "../api/technicalRecord";
import i18n from "../i18n";
import { passTechnicalChargeGate } from "../lib/technicalChargeGate";
import { TechnicalChargeGateHost } from "./TechnicalChargeGateHost";

let flagOn = true;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => flagOn && key === "TECHNICAL_RECORD",
}));
vi.mock("../api/technicalRecord", async (orig) => ({
  ...(await orig<typeof import("../api/technicalRecord")>()),
  getTechnicalEntries: vi.fn(),
}));

function view(overrides: Partial<TechnicalRecordView> = {}): TechnicalRecordView {
  return {
    serviceRecordId: 1,
    clientId: 7,
    serviceRecordStatus: "OPEN",
    correctionRequired: false,
    warnBeforeCharge: true,
    slots: [
      { serviceId: 10, serviceName: "Tinte", professionalId: 5, professionalName: "Ana", template: "COLOR", entryId: null, editable: true },
      { serviceId: 11, serviceName: "Mechas", professionalId: 5, professionalName: "Ana", template: "COLOR", entryId: 70, editable: true },
    ],
    entries: [],
    orphans: [],
    ...overrides,
  };
}

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <TechnicalChargeGateHost />
    </I18nextProvider>,
  );
}

describe("TechnicalChargeGateHost (HU-FTE-01 criterio 8)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flagOn = true;
    void i18n.changeLanguage("es");
    vi.mocked(api.getTechnicalEntries).mockReset().mockResolvedValue(view());
  });

  it("without a host, or with the flag off, the gate is open and nothing is asked", async () => {
    expect(await passTechnicalChargeGate(1)).toBe(true); // no host mounted
    flagOn = false;
    show();
    expect(await passTechnicalChargeGate(1)).toBe(true);
    expect(api.getTechnicalEntries).not.toHaveBeenCalled();
  });

  it("with the switch off, or nothing missing, charging goes on without a warning", async () => {
    show();
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(view({ warnBeforeCharge: false }));
    expect(await passTechnicalChargeGate(1)).toBe(true);
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(view({ slots: view().slots.slice(1) }));
    expect(await passTechnicalChargeGate(1)).toBe(true);
    expect(screen.queryByTestId("technical-charge-missing")).toBeNull();
  });

  it("lists the services without a record and lets the person charge anyway", async () => {
    show();
    const result = passTechnicalChargeGate(1);
    const list = await screen.findByTestId("technical-charge-missing");
    expect(list.textContent).toContain("Tinte · Ana");
    expect(list.textContent).not.toContain("Mechas"); // that one has its record
    await userEvent.click(screen.getByTestId("technical-charge-anyway"));
    expect(await result).toBe(true);
    await waitFor(() => expect(screen.queryByTestId("technical-charge-missing")).toBeNull());
  });

  it("or complete the record first (the charge does not go on)", async () => {
    show();
    const result = passTechnicalChargeGate(1);
    await userEvent.click(await screen.findByTestId("technical-charge-complete"));
    expect(await result).toBe(false);
  });

  it("a failure never stops a charge", async () => {
    show();
    vi.mocked(api.getTechnicalEntries).mockRejectedValue(new Error("500"));
    expect(await passTechnicalChargeGate(1)).toBe(true);
  });

  it("does not warn about a ficha that is no longer open", async () => {
    show();
    vi.mocked(api.getTechnicalEntries).mockResolvedValue(view({ serviceRecordStatus: "CLOSED" }));
    expect(await passTechnicalChargeGate(1)).toBe(true);
  });
});
