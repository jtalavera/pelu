import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "../../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../../i18n";
import type { EntryView, SettlementDetail } from "../../api/commissions";
import CommissionSettlementPage, { SettlementDetailView } from "./CommissionSettlementPage";

const api = vi.hoisted(() => ({ getSettlement: vi.fn() }));
vi.mock("../../api/commissions", async (orig) => ({ ...(await orig<typeof import("../../api/commissions")>()), ...api }));
vi.mock("../../api/femmeClient", () => ({ femmeJson: vi.fn(async () => []), femmePostJson: vi.fn(), femmePutJson: vi.fn() }));

const entry = (id: number, accrualAt: string, over: Partial<EntryView> = {}): EntryView =>
  ({
    id,
    professionalId: 1,
    professionalName: "Abril Benítez",
    sourceType: "INVOICE_LINE",
    revision: 1,
    reasonCode: null,
    invoiceId: 10,
    invoiceLineId: id,
    invoiceNumber: "0000013",
    itemName: "Spa de pies",
    itemKind: "SERVICE",
    baseType: "NET_OF_TAX",
    baseAmount: 118182,
    percentApplied: 40,
    commissionAmount: 47273,
    fixedAmount: 0,
    fixedToProfessional: false,
    retentionPercent: 0,
    retentionAmount: 0,
    accrualAt,
    reversesEntryId: null,
    settlementId: 17,
    settlementStatus: "DRAFT",
    reassignable: true,
    note: null,
    ...over,
  }) as EntryView;

const detail = (): SettlementDetail => ({
  settlement: {
    id: 17,
    professionalId: 1,
    professionalName: "Abril Benítez",
    periodFrom: "2026-11-01",
    periodTo: "2026-11-30",
    status: "DRAFT",
    totalAmount: 125909,
    retentionAmount: 0,
    fixedAmount: 0,
    createdAt: "2026-11-16T14:02:00Z",
    approvedAt: null,
    paidAt: null,
    paymentMethod: null,
    paymentReference: null,
    voidReason: null,
  },
  entries: [
    entry(1, "2026-11-05T15:00:00Z"),
    entry(2, "2026-11-14T15:00:00Z", { invoiceNumber: "0000026", itemName: "Spray fijador", itemKind: "PRODUCT", commissionAmount: 5909, percentApplied: 10 }),
    entry(5, "2026-11-16T14:00:00Z", { invoiceLineId: 50, invoiceNumber: "0000027", itemName: "Manicura simple", commissionAmount: 18182, reassignable: false }),
    entry(6, "2026-11-16T14:01:00Z", { invoiceLineId: 50, invoiceNumber: "0000027", itemName: "Manicura simple", commissionAmount: -18182, sourceType: "REVERSAL", reasonCode: "RECALCULATION", reassignable: false, reversesEntryId: 5 }),
    entry(7, "2026-11-16T14:02:00Z", { invoiceLineId: 50, invoiceNumber: "0000027", itemName: "Manicura simple", commissionAmount: 22727, percentApplied: 50, revision: 2 }),
  ],
  adjustments: [entry(8, "2026-11-16T16:00:00Z", { sourceType: "ADJUSTMENT", invoiceLineId: null, itemName: null, invoiceNumber: null, commissionAmount: 50000, note: "bono", reasonCode: "MANUAL_ADJUSTMENT" })],
  byItem: [],
  byKind: [],
  mixedBases: false,
  history: [{ fromStatus: null, toStatus: "DRAFT", changedAt: "2026-11-16T14:02:00Z", changedByEmail: "usuario@ejemplo.com" }],
});

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <MemoryRouter initialEntries={["/app/commissions/settlements/17"]}>
          <Routes>
            <Route path="/app/commissions/settlements/:id" element={<CommissionSettlementPage />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("CommissionSettlementPage · HU-COM-32", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("es");
    api.getSettlement.mockResolvedValue(detail());
  });
  afterEach(cleanup);

  it("shows the sum that makes the total: services + products + adjustments", async () => {
    renderPage();
    const comp = await screen.findByTestId("settlement-composition");
    expect(within(comp).getByTestId("settlement-comp-services").textContent).toContain("Servicios");
    expect(within(comp).getByTestId("settlement-comp-services").textContent).toContain("2 líneas");
    expect(within(comp).getByTestId("settlement-comp-services").textContent).toContain("70.000");
    expect(within(comp).getByTestId("settlement-comp-products").textContent).toContain("5.909");
    expect(within(comp).getByTestId("settlement-comp-adjustments").textContent).toContain("+");
    expect(screen.getByTestId("settlement-total").textContent).toContain("125.909");
  });

  it("HU-COM-43 · lists the lines in one flat table: one row per sale plus the adjustment, oldest first, and the date sort flips it", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findAllByTestId("settlement-line");
    expect(screen.queryByTestId("settlement-day")).toBeNull();
    const names = () => screen.getAllByTestId("settlement-line").map((l) => within(l).getByTestId("settlement-line-date").textContent);
    expect(screen.getAllByTestId("settlement-line")).toHaveLength(3); // the recalculated one is ONE sale (3 entries)
    expect(screen.getAllByTestId("settlement-adjustment")).toHaveLength(1);
    expect(screen.getByTestId("settlement-lines-total").textContent).toContain("125.909");
    expect(screen.getByTestId("settlement-lines-count").textContent).toContain("4 líneas");
    const asc = names();
    await user.click(screen.getByTestId("settlement-sort"));
    expect(screen.getByTestId("settlement-sort").getAttribute("data-order")).toBe("desc");
    expect(names()).toEqual([...asc].reverse());
  });

  it("HU-COM-43 · searches by item or invoice with Enter, and the type filter shows how many each one has", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findAllByTestId("settlement-line");
    expect(screen.getByTestId("settlement-kind-all").textContent).toBe("Todo · 4");
    expect(screen.getByTestId("settlement-kind-SERVICE").textContent).toBe("Servicios · 2");
    expect(screen.getByTestId("settlement-kind-PRODUCT").textContent).toBe("Productos · 1");
    expect(screen.getByTestId("settlement-kind-ADJUSTMENT").textContent).toBe("Ajustes · 1");
    await user.click(screen.getByTestId("settlement-kind-PRODUCT"));
    expect(screen.getAllByTestId("settlement-line")).toHaveLength(1);
    await user.click(screen.getByTestId("settlement-kind-all"));
    await user.type(screen.getByTestId("settlement-query"), "0000027{Enter}");
    expect(screen.getAllByTestId("settlement-line")).toHaveLength(1);
    expect(screen.getByTestId("settlement-kind-all").textContent).toBe("Todo · 1");
    await user.clear(screen.getByTestId("settlement-query"));
    await user.type(screen.getByTestId("settlement-query"), "no-existe{Enter}");
    expect(screen.getByTestId("settlement-no-matches")).toBeTruthy();
    expect(screen.queryByTestId("settlement-pager")).toBeNull();
  });

  it("HU-COM-43 · paginates 10 / 25 / 50 lines at a time", async () => {
    const user = userEvent.setup();
    const d = detail();
    d.entries = Array.from({ length: 12 }, (_, i) =>
      entry(100 + i, `2026-11-${String(i + 1).padStart(2, "0")}T15:00:00Z`, { itemName: `Servicio ${i + 1}`, invoiceNumber: `00001${i}` }),
    );
    d.adjustments = [];
    api.getSettlement.mockResolvedValue(d);
    renderPage();
    await screen.findAllByTestId("settlement-line");
    expect(screen.getAllByTestId("settlement-line")).toHaveLength(10);
    expect(screen.getByTestId("settlement-pager").textContent).toContain("1–10 de 12");
    await user.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(screen.getAllByTestId("settlement-line")).toHaveLength(2);
    expect(screen.getByTestId("settlement-pager").textContent).toContain("11–12 de 12");
    // The total and the count are those of ALL the pages, not just the one on screen.
    expect(screen.getByTestId("settlement-lines-count").textContent).toContain("12 líneas");
  });

  const voidedInside = (status: "DRAFT" | "PAID"): SettlementDetail => {
    const d = detail();
    d.settlement = { ...d.settlement, status };
    const closed = status === "PAID";
    const base = { settlementId: 17, settlementStatus: status, reassignable: !closed && status === "DRAFT" };
    d.entries = [
      entry(1, "2026-11-05T15:00:00Z", { ...base, reassignable: false }),
      entry(20, "2026-11-06T15:00:00Z", { ...base, invoiceLineId: 60, invoiceNumber: "0000030", itemName: "Brushing", reassignable: false }),
      entry(21, "2026-11-06T15:01:00Z", {
        ...base,
        invoiceLineId: 60,
        invoiceNumber: "0000030",
        itemName: "Brushing",
        sourceType: "REVERSAL",
        reasonCode: "VOID",
        reversesEntryId: 20,
        commissionAmount: -47273,
        reassignable: false,
      }),
    ];
    d.adjustments = [];
    return d;
  };

  it("HU-COM-43 · a paid settlement does not show the sales voided inside it, and says so", async () => {
    api.getSettlement.mockResolvedValue(voidedInside("PAID"));
    renderPage();
    await screen.findAllByTestId("settlement-line");
    expect(screen.getAllByTestId("settlement-line")).toHaveLength(1);
    expect(screen.queryByText("Brushing")).toBeNull();
    expect(screen.getByTestId("settlement-hidden-voided").textContent).toContain("la venta anulada dentro de ella");
    expect(screen.getByTestId("settlement-comp-services").textContent).toContain("1 línea");
  });

  it("HU-COM-43 · an open settlement (draft) still shows the voided sale, still editable", async () => {
    api.getSettlement.mockResolvedValue(voidedInside("DRAFT"));
    renderPage();
    await screen.findAllByTestId("settlement-line");
    expect(screen.getAllByTestId("settlement-line")).toHaveLength(2);
    expect(screen.getByText("Brushing")).toBeTruthy();
    expect(screen.queryByTestId("settlement-hidden-voided")).toBeNull();
  });

  it("opens the path of a recalculated sale and closes it", async () => {
    const user = userEvent.setup();
    renderPage();
    const row = (await screen.findAllByTestId("settlement-line")).find((l) => l.getAttribute("data-changed") === "true")!;
    expect(within(row).getByTestId("settlement-line-tag").textContent).toBe("Recalculada");
    expect(within(row).getByTestId("settlement-line-amount").textContent).toContain("22.727");
    expect(within(row).queryByTestId("settlement-sale-changes")).toBeNull();
    const toggle = within(row).getByTestId("settlement-line-changes-toggle");
    expect(toggle.textContent).toContain("Ver cambios · 3 filas");
    await user.click(toggle);
    expect(within(row).getAllByTestId("settlement-sale-step")).toHaveLength(3);
    expect(within(row).getByTestId("settlement-sale-changes-net").textContent).toContain("22.727");
    await user.click(toggle);
    expect(within(row).queryByTestId("settlement-sale-changes")).toBeNull();
  });

  it("no longer has the subtotals by type and item", async () => {
    renderPage();
    await screen.findByTestId("settlement-composition");
    expect(screen.queryByTestId("settlement-subtotals-toggle")).toBeNull();
    expect(screen.getByTestId("settlement-adjustment-open")).toBeTruthy();
  });
});

describe("SettlementDetailView · HU-COM-35 (side panel)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("es");
  });
  afterEach(cleanup);

  const mountPanel = (props: Partial<React.ComponentProps<typeof SettlementDetailView>> = {}) =>
    render(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <MemoryRouter>
            <SettlementDetailView id={17} embedded preview={{ professionalName: "Abril Benítez", amount: 123456, status: "DRAFT" }} {...props} />
          </MemoryRouter>
        </ThemeProvider>
      </I18nextProvider>,
    );

  it("shows the header from the list at once and only the lines wait; no back link and no name heading", async () => {
    let resolve!: (d: SettlementDetail) => void;
    const loader = vi.fn(() => new Promise<SettlementDetail>((r) => (resolve = r)));
    mountPanel({ loader });
    expect(screen.getByTestId("settlement-skeleton")).toBeTruthy();
    expect(screen.getByTestId("settlement-total").textContent).toContain("123.456");
    expect(screen.getByTestId("settlement-status")).toBeTruthy();
    expect(screen.queryByTestId("settlement-line")).toBeNull();

    resolve(detail());
    expect((await screen.findAllByTestId("settlement-line")).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("settlement-skeleton")).toBeNull();
    expect(screen.queryByTestId("settlement-back")).toBeNull();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(loader).toHaveBeenCalledWith(17);
  });

  it("forgets the previous settlement when another one is opened (‹ ›)", async () => {
    const loader = vi.fn(async (id: number) => {
      const d = detail();
      return { ...d, settlement: { ...d.settlement, id, totalAmount: id * 1000 } };
    });
    const view = (id: number) => (
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <MemoryRouter>
            <SettlementDetailView id={id} embedded preview={{ professionalName: "X", amount: id * 1000, status: "DRAFT" }} loader={loader} />
          </MemoryRouter>
        </ThemeProvider>
      </I18nextProvider>
    );
    const { rerender } = render(view(17));
    await screen.findAllByTestId("settlement-line");
    rerender(view(18));
    // Right away: the new header with its skeleton, never the lines of the old one.
    expect(screen.getByTestId("settlement-total").textContent).toContain("18.000");
    await screen.findAllByTestId("settlement-line");
    expect(loader).toHaveBeenLastCalledWith(18);
  });

  it("without a preview (deep link) it waits with a spinner and then shows the detail", async () => {
    api.getSettlement.mockResolvedValue(detail());
    mountPanel({ preview: undefined });
    expect((await screen.findAllByTestId("settlement-line")).length).toBeGreaterThan(0);
  });
});
