import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "../test/renderWithTour";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import BillingPage from "./BillingPage";

const femmeJson = vi.fn();
const femmePostJson = vi.fn();

vi.mock("../api/femmeClient", () => ({
  femmeJson: (...args: unknown[]) => femmeJson(...args),
  femmePostJson: (...args: unknown[]) => femmePostJson(...args),
}));

vi.mock("../api/baseUrl", () => ({
  apiBaseUrl: () => "http://localhost:8080",
}));

vi.mock("../api/authHeaders", () => ({
  authHeaders: () => ({ Authorization: "Bearer test" }),
}));

let sifenEnabledFlag = true;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => (key === "SIFEN_ELECTRONIC_INVOICING" ? sifenEnabledFlag : false),
}));

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <ThemeProvider>
          <BillingPage />
        </ThemeProvider>
      </MemoryRouter>
    </I18nextProvider>,
  );
}

/** Opens the cash register panel behind the status chip. */
async function openCashPanel() {
  const chip = await screen.findByTestId("billing-cash-chip");
  fireEvent.click(chip);
  return await screen.findByTestId("billing-cash-panel");
}

const openSession = {
  id: 1,
  tenantId: 1,
  openedByUserId: 10,
  openedByEmail: "admin@demo.com",
  openedAt: "2026-04-09T08:00:00Z",
  openingCashAmount: "50000",
  isOpen: true,
};

describe("BillingPage (HU-13, HU-14, HU-15, HU-16, HU-17, HU-18)", () => {
  beforeEach(() => {
    void i18n.changeLanguage("en");
    femmeJson.mockReset();
    femmePostJson.mockReset();
    sifenEnabledFlag = true;
  });

  describe("Cash register closed state", () => {
    it("shows closed status and open form when no session exists", async () => {
      femmeJson.mockResolvedValue(undefined);
      renderPage();
      const closedTexts = await screen.findAllByText(/cash register is closed/i);
      expect(closedTexts.length).toBeGreaterThan(0);
      expect(screen.getByLabelText(/initial cash amount/i)).toBeTruthy();
    });

    it("opens a cash register and shows success message", async () => {
      femmeJson.mockResolvedValueOnce(undefined);
      femmePostJson.mockResolvedValueOnce(openSession);
      femmeJson.mockResolvedValueOnce(openSession).mockResolvedValueOnce([]);

      renderPage();

      await screen.findAllByText(/cash register is closed/i);
      const input = screen.getByLabelText(/initial cash amount/i);
      fireEvent.change(input, { target: { value: "50000" } });

      const submitBtns = screen.getAllByRole("button", { name: /open cash register/i });
      fireEvent.click(submitBtns[0]);

      await waitFor(() => {
        expect(femmePostJson).toHaveBeenCalledWith("/api/cash-sessions/open", {
          openingCashAmount: 50000,
        });
      });
    });

    it("shows validation error for invalid opening amount", async () => {
      femmeJson.mockResolvedValue(undefined);
      renderPage();
      await screen.findAllByText(/cash register is closed/i);

      const submitBtns = screen.getAllByRole("button", { name: /open cash register/i });
      fireEvent.click(submitBtns[0]);

      await waitFor(() => {
        const alerts = screen.queryAllByRole("alert");
        expect(alerts.length).toBeGreaterThan(0);
      });
    });
  });

  describe("Cash register open state", () => {
    beforeEach(() => {
      femmeJson.mockImplementation((url: string) => {
        if (typeof url === "string" && url.includes("/api/cash-sessions/current")) {
          return Promise.resolve(openSession);
        }
        if (typeof url === "string" && url.includes("/api/invoices")) {
          return Promise.resolve([]);
        }
        return Promise.resolve(undefined);
      });
    });

    it("shows the register status chip and, in its panel, the open session info", async () => {
      renderPage();
      const openTexts = await screen.findAllByText(/cash register is open/i);
      expect(openTexts.length).toBeGreaterThan(0);
      // Details live behind the chip, not on the home screen.
      expect(screen.queryByText(/admin@demo\.com/i)).toBeNull();
      await openCashPanel();
      // The opening details (who, initial amount) are one tap away inside the panel.
      expect(screen.queryByText(/admin@demo\.com/i)).toBeNull();
      fireEvent.click(screen.getByTestId("cash-section-opening"));
      expect(screen.getByText(/admin@demo\.com/i)).toBeTruthy();
    });

    it("shows today's invoices open by default and lets the user fold them (issue #384)", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);
      const toggle = await screen.findByTestId("billing-today-toggle");
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(await screen.findByTestId("billing-view-history")).toBeTruthy();
      fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByTestId("billing-view-history")).toBeNull();
    });

    it("renders the New Invoice button inside the Cash Register tab (HU-14, HU-15, issue #153)", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);

      // Issue #153 AC1: the invoice trigger lives only inside the Cash Register tab as a
      // button now — there is no separate "New Invoice" tab in the tab bar.
      expect(screen.queryAllByRole("tab", { name: /new invoice/i }).length).toBe(0);
      const invoiceButtons = screen.getAllByRole("button", { name: /new invoice/i });
      expect(invoiceButtons.length).toBeGreaterThan(0);
      const anyEnabled = invoiceButtons.some(
        (b) => b.getAttribute("disabled") === null,
      );
      expect(anyEnabled).toBe(true);
    });

    it("reaches the invoice history from the expanded list of today (HU-16)", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);
      expect(await screen.findByRole("button", { name: /view full history/i })).toBeTruthy();
    });

    it("shows close cash register button inside the register panel (HU-18)", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);
      expect(screen.queryByRole("button", { name: /close cash register/i })).toBeNull();
      await openCashPanel();
      expect(screen.getByRole("button", { name: /close cash register/i })).toBeTruthy();
    });

    it("shows close form when clicking close register button", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);
      await openCashPanel();

      const closeBtn = screen.getByRole("button", { name: /close cash register/i });
      fireEvent.click(closeBtn);

      expect(await screen.findByLabelText(/how much cash is in the register/i)).toBeTruthy();
    });
  });

  describe("Invoice issuance (HU-14, HU-15)", () => {
    beforeEach(() => {
      // femmeJson will be called multiple times - first for session, possibly for invoices
      femmeJson.mockResolvedValue(openSession);
    });

    it("validates invoice form exists in DOM (HU-15)", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);

      // The invoice tab panel content IS in the DOM (just hidden until tab is activated)
      // Invoice line service search (hidden tab panel)
      const serviceInputs = document.querySelectorAll(
        'input[placeholder="Search active services…"]',
      );
      expect(serviceInputs.length).toBeGreaterThan(0);
    });

    it("verifies invoice form is accessible in hidden panel (HU-14, HU-15)", async () => {
      // This test verifies the invoice form components exist in the DOM
      // The submit behavior is tested via the validation test above
      renderPage();
      await screen.findAllByText(/cash register is open/i);

      // Invoice form elements should be in DOM (inside hidden tab panel)
      const serviceInputs = document.querySelectorAll(
        'input[placeholder="Search active services…"]',
      );
      expect(serviceInputs.length).toBeGreaterThan(0);

      // Payment methods are big buttons, and none is preselected (issue #284).
      const methodButtons = document.querySelectorAll('button[id^="pay-method-"]');
      expect(methodButtons.length).toBe(5);
      methodButtons.forEach((b) => expect(b.getAttribute("aria-pressed")).toBe("false"));
    });

    it("lays the new invoice out as client, services, tips and payment, and keeps only the discount in More options", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);

      expect(screen.getByTestId("billing-step-items")).toBeTruthy();
      expect(screen.getByTestId("billing-step-client")).toBeTruthy();
      expect(screen.getByTestId("billing-step-payment")).toBeTruthy();
      const more = screen.getByTestId("billing-more-options") as HTMLDetailsElement;
      expect(more.open).toBe(false);
      // Only the global discount lives inside the folded section: tips, the date and the professional do not.
      expect(more.querySelector("#discount-type")).not.toBeNull();
      expect(more.querySelector('[data-testid="billing-tips-section"]')).toBeNull();
      expect(more.querySelector("#billing-issue-date")).toBeNull();
      expect(more.querySelector('[data-testid="billing-per-item-options"]')).toBeNull();
      expect(more.querySelectorAll("section").length).toBe(1);
      // Tips are their own always-visible card.
      expect(screen.getByTestId("billing-tips-section")).toBeTruthy();
    });

    it("issues the invoice 'No name' by default; Issue with nothing filled goes to the missing item", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);

      expect(screen.getByTestId("billing-client-default")).toBeTruthy();
      // No client identity fields while the invoice is anonymous.
      expect(document.querySelector("#client-display-name")).toBeNull();
      const submit = screen.getByTestId("billing-invoice-submit") as HTMLButtonElement;
      // Always clickable: pressing it validates and takes the user to the first missing field.
      expect(submit.disabled).toBe(false);
      fireEvent.click(submit);
      await waitFor(() => expect(document.activeElement?.id).toBe("billing-line-svc-0"));
      expect(femmePostJson).not.toHaveBeenCalledWith("/api/invoices", expect.anything());
    });

    it("renders the recipient email field once a client is identified (issue #173)", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);

      // "No name" invoices carry no recipient email.
      expect(document.querySelector("#billing-client-email")).toBeNull();
      fireEvent.focus(document.querySelector("#billing-client-search") as HTMLElement);
      fireEvent.click(await screen.findByRole("button", { name: /occasional client/i }));

      const emailInput = document.querySelector("#billing-client-email");
      expect(emailInput).not.toBeNull();
      expect(emailInput?.getAttribute("type")).toBe("email");
    });

    it("hides the recipient email field and the issue-date legend when the SIFEN flag is off", async () => {
      sifenEnabledFlag = false;
      renderPage();
      await screen.findAllByText(/cash register is open/i);

      fireEvent.focus(document.querySelector("#billing-client-search") as HTMLElement);
      fireEvent.click(await screen.findByRole("button", { name: /occasional client/i }));

      expect(document.querySelector("#billing-client-email")).toBeNull();
      expect(document.querySelector("#billing-client-email-hint")).toBeNull();
      expect(
        screen.queryByText(
          "The document may be dated up to 30 days in the past or 5 days in the future relative to its submission to SIFEN.",
        ),
      ).toBeNull();
    });
  });

  describe("Emitir comprobante layout: Client → Services → Payment, date on top, per-service options", () => {
    const client = { id: 5, fullName: "Marta Benítez", phone: "0981123456", email: "marta@example.com", ruc: null, active: true };
    const record = {
      id: 70,
      clientId: 5,
      clientFullName: "Marta Benítez",
      clientRuc: null,
      status: "OPEN",
      totalAmount: "310000",
      tipsTotal: "0",
      voidReason: null,
      createdAt: new Date().toISOString(),
      closedAt: null,
      invoiceId: null,
      invoiceNumberFormatted: null,
      lines: [
        { id: 1, serviceId: 11, description: "Coloración", unitPrice: "250000", quantity: 1, lineTotal: "250000", professionalId: null, professionalName: null },
      ],
      tips: [],
    };

    beforeEach(() => {
      femmeJson.mockImplementation((url: string) => {
        if (url.includes("/api/cash-sessions/current")) return Promise.resolve(openSession);
        if (url.startsWith("/api/clients")) return Promise.resolve([client]);
        if (url.startsWith("/api/service-records?")) {
          return Promise.resolve({
            content: [{ id: 70, clientId: 5, clientFullName: "Marta Benítez", status: "OPEN", totalAmount: "250000", createdAt: record.createdAt }],
            page: 0,
            size: 1,
            totalElements: 1,
            totalPages: 1,
          });
        }
        if (url === "/api/service-records/70") return Promise.resolve(record);
        if (url === "/api/professionals/options") return Promise.resolve([{ id: 3, fullName: "Laura", active: true }]);
        if (/^\/api\/invoices\/\d+$/.test(url)) return Promise.reject(new Error("not needed"));
        if (url.includes("/api/invoices")) return Promise.resolve([]);
        return Promise.resolve(undefined);
      });
    });

    async function openFormWithServiceLine() {
      renderPage();
      await screen.findAllByText(/cash register is open/i);
      fireEvent.focus(document.querySelector("#billing-client-search") as HTMLElement);
      fireEvent.click(await screen.findByRole("button", { name: /Marta Benítez/ }));
      fireEvent.click(await screen.findByTestId("billing-open-record-import"));
      await screen.findByTestId("billing-line-0");
    }

    it("orders the steps Client, then Services, then Tips, then Payment, then More options", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);
      const order = [
        "billing-step-client",
        "billing-step-items",
        "billing-tips-section",
        "billing-step-payment",
        "billing-more-options",
      ].map((id) => screen.getByTestId(id));
      for (let i = 0; i < order.length - 1; i++) {
        expect(order[i].compareDocumentPosition(order[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
    });

    it("shows the emission date on top as 'Today · date' and lets the user change it", async () => {
      renderPage();
      await screen.findAllByText(/cash register is open/i);
      const control = screen.getByTestId("billing-issue-date-control");
      expect(within(control).getByTestId("billing-issue-date-label").textContent).toMatch(/^Today · /);
      expect(document.querySelector("#billing-issue-date")).toBeNull();
      fireEvent.click(screen.getByTestId("billing-issue-date-open"));
      const input = document.querySelector("#billing-issue-date") as HTMLInputElement;
      expect(input).not.toBeNull();
      expect(sifenEnabledFlag).toBe(true);
      expect(within(control).getByText(/30 days in the past or 5 days in the future/i)).toBeTruthy();
      // "Today" puts it back to the plain label.
      fireEvent.click(screen.getByTestId("billing-issue-date-today"));
      expect(document.querySelector("#billing-issue-date")).toBeNull();
      expect(screen.getByTestId("billing-issue-date-label")).toBeTruthy();
    });

    it("each service shows its professional always, and folds only the item discount", async () => {
      await openFormWithServiceLine();
      // The professional is visible without opening anything.
      expect(document.querySelector("#line-professional-0")).not.toBeNull();
      const toggle = screen.getByTestId("billing-line-more-0");
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(document.querySelector("#line-disc-toggle-0")).toBeNull();
      fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(document.querySelector("#line-disc-toggle-0")).not.toBeNull();
    });

    it("an assigned professional unlocks their tip in the Tips section, which is visible without opening More options", async () => {
      await openFormWithServiceLine();
      expect(screen.getByTestId("billing-tips-empty")).toBeTruthy();
      // Issue #384: the professional is a searchable combobox that filters while typing.
      const professionalInput = document.querySelector("#line-professional-0") as HTMLInputElement;
      fireEvent.focus(professionalInput);
      fireEvent.change(professionalInput, { target: { value: "Lau" } });
      fireEvent.mouseDown(await screen.findByRole("button", { name: /Laura/ }));
      expect(await screen.findByLabelText(/tip.*Laura/i)).toBeTruthy();
      const more = screen.getByTestId("billing-more-options") as HTMLDetailsElement;
      expect(more.open).toBe(false);
      expect(screen.getByTestId("billing-tips-section").contains(await screen.findByLabelText(/tip.*Laura/i))).toBe(true);
    });
  });

  describe("Open ficha de servicio of the day (invoice ↔ ficha)", () => {
    const client = {
      id: 5,
      fullName: "Marta Benítez",
      phone: "0981123456",
      email: "marta@example.com",
      ruc: null,
      active: true,
    };
    const record = (lines: Array<{ id: number; serviceId: number; description: string; unitPrice: string; quantity: number; professionalId: number | null }>) => ({
      id: 70,
      clientId: 5,
      clientFullName: "Marta Benítez",
      clientRuc: null,
      status: "OPEN",
      totalAmount: String(lines.reduce((a, l) => a + Number(l.unitPrice) * l.quantity, 0)),
      tipsTotal: "0",
      voidReason: null,
      createdAt: new Date().toISOString(),
      closedAt: null,
      invoiceId: null,
      invoiceNumberFormatted: null,
      lines: lines.map((l) => ({ ...l, lineTotal: String(Number(l.unitPrice) * l.quantity), professionalName: null })),
      tips: [],
    });

    function mockBackend(openRecord: ReturnType<typeof record> | null) {
      femmeJson.mockImplementation((url: string) => {
        if (url.includes("/api/cash-sessions/current")) return Promise.resolve(openSession);
        if (url.startsWith("/api/clients")) return Promise.resolve([client]);
        if (url.startsWith("/api/service-records?")) {
          return Promise.resolve({
            content: openRecord
              ? [{ id: openRecord.id, clientId: 5, clientFullName: "Marta Benítez", status: "OPEN", totalAmount: openRecord.totalAmount, createdAt: openRecord.createdAt }]
              : [],
            page: 0,
            size: 1,
            totalElements: openRecord ? 1 : 0,
            totalPages: openRecord ? 1 : 0,
          });
        }
        if (url === "/api/service-records/70") return Promise.resolve(openRecord);
        // The success screen's read-back of the issued invoice is a nicety: let it fail quietly.
        if (/^\/api\/invoices\/\d+$/.test(url)) return Promise.reject(new Error("not needed here"));
        if (url.includes("/api/invoices")) return Promise.resolve([]);
        if (url === "/api/professionals/options") return Promise.resolve([{ id: 3, fullName: "Laura", active: true }]);
        return Promise.resolve(undefined);
      });
    }

    async function chooseClient() {
      renderPage();
      await screen.findAllByText(/cash register is open/i);
      const input = document.querySelector("#billing-client-search") as HTMLElement;
      fireEvent.focus(input);
      fireEvent.click(await screen.findByRole("button", { name: /Marta Benítez/ }));
    }

    const withServices = record([
      { id: 1, serviceId: 11, description: "Coloración", unitPrice: "250000", quantity: 2, professionalId: 3 },
      { id: 2, serviceId: 12, description: "Brushing", unitPrice: "60000", quantity: 1, professionalId: null },
    ]);

    it("warns that the client already has an open ficha today and asks before bringing its services", async () => {
      mockBackend(withServices);
      await chooseClient();
      const notice = await screen.findByTestId("billing-open-record-notice");
      expect(notice.textContent).toMatch(/already has an open service record today/i);
      expect(screen.getByTestId("billing-open-record-summary").textContent).toMatch(/2 services loaded/);
      expect(screen.getByTestId("billing-open-record-import")).toBeTruthy();
      expect(screen.getByTestId("billing-open-record-link-note").textContent).toMatch(/closes the record/i);
      // Only today's OPEN ficha of that client is looked up.
      const call = femmeJson.mock.calls.map((c) => String(c[0])).find((u) => u.startsWith("/api/service-records?")) ?? "";
      expect(call).toContain("clientId=5");
      expect(call).toContain("status=OPEN");
    });

    it("'Bring services' fills the invoice form with the ficha's services and quantities", async () => {
      mockBackend(withServices);
      await chooseClient();
      fireEvent.click(await screen.findByTestId("billing-open-record-import"));
      expect(await screen.findByTestId("billing-open-record-imported")).toBeTruthy();
      expect(screen.queryByTestId("billing-open-record-import")).toBeNull();
      const html = document.body.textContent ?? "";
      expect(html).toMatch(/Coloración/);
      expect(html).toMatch(/Brushing/);
      const qtys = Array.from(document.querySelectorAll('input[id^="line-qty-"]')).map((el) => (el as HTMLInputElement).value);
      expect(qtys).toContain("2");
    });

    it("'No, thanks' keeps the form as is but the invoice is still linked to the ficha", async () => {
      mockBackend(withServices);
      await chooseClient();
      fireEvent.click(await screen.findByTestId("billing-open-record-skip"));
      expect(screen.queryByTestId("billing-open-record-import")).toBeNull();
      expect(screen.queryByTestId("billing-open-record-imported")).toBeNull();
      expect(screen.getByTestId("billing-open-record-link-note").textContent).toMatch(/closes the record/i);
    });

    it("lets the user unlink the ficha, and link it again", async () => {
      mockBackend(withServices);
      await chooseClient();
      const toggle = await screen.findByTestId("billing-open-record-toggle-link");
      fireEvent.click(toggle);
      expect(screen.getByTestId("billing-open-record-link-note").textContent).toMatch(/will not be linked/i);
      fireEvent.click(screen.getByTestId("billing-open-record-toggle-link"));
      expect(screen.getByTestId("billing-open-record-link-note").textContent).toMatch(/closes the record/i);
    });

    it("a ficha with no services is only announced (nothing to bring)", async () => {
      mockBackend(record([]));
      await chooseClient();
      await screen.findByTestId("billing-open-record-notice");
      expect(screen.getByTestId("billing-open-record-summary").textContent).toMatch(/no services loaded yet/i);
      expect(screen.queryByTestId("billing-open-record-import")).toBeNull();
    });

    it("shows nothing when the client has no open ficha today", async () => {
      mockBackend(null);
      await chooseClient();
      await waitFor(() =>
        expect(femmeJson.mock.calls.some((c) => String(c[0]).startsWith("/api/service-records?"))).toBe(true),
      );
      expect(screen.queryByTestId("billing-open-record-notice")).toBeNull();
    });

    it("sends the ficha id with the invoice so issuing it closes the ficha", async () => {
      mockBackend(withServices);
      femmePostJson.mockResolvedValue({ id: 99, invoiceNumberFormatted: "001-001-0000099" });
      await chooseClient();
      fireEvent.click(await screen.findByTestId("billing-open-record-import"));
      await screen.findByTestId("billing-open-record-imported");
      fireEvent.click(screen.getByTestId("pay-method-CASH"));
      const submit = screen.getByTestId("billing-invoice-submit") as HTMLButtonElement;
      await waitFor(() => expect(submit.disabled).toBe(false));
      fireEvent.click(submit);
      await waitFor(() => expect(femmePostJson).toHaveBeenCalled());
      const [, payload] = femmePostJson.mock.calls.find((c) => c[0] === "/api/invoices") ?? [];
      expect(payload.serviceRecordId).toBe(70);
    });
  });

  describe("Invoice history (HU-16)", () => {
    it("lists invoices with status badges", async () => {
      const invoices = [
        {
          id: 1,
          invoiceNumber: 1,
          invoiceNumberFormatted: "0000001",
          clientDisplayName: "CONSUMIDOR FINAL",
          status: "ISSUED",
          total: "50000",
          issuedAt: "2026-04-09T10:00:00Z",
        },
        {
          id: 2,
          invoiceNumber: 2,
          invoiceNumberFormatted: "0000002",
          clientDisplayName: "Ana García",
          status: "VOIDED",
          total: "30000",
          issuedAt: "2026-04-09T11:00:00Z",
        },
      ];
      const pagedInvoices = {
        content: invoices,
        page: 0,
        size: 10,
        totalElements: invoices.length,
        totalPages: 1,
        issuedTotal: 50000,
      };
      const emptyPaged = { content: [], page: 0, size: 10, totalElements: 0, totalPages: 0, issuedTotal: 0 };
      femmeJson
        .mockResolvedValueOnce(openSession)
        .mockResolvedValueOnce(emptyPaged)
        .mockResolvedValue(pagedInvoices);

      renderPage();
      await screen.findAllByText(/cash register is open/i);

      fireEvent.click(await screen.findByRole("button", { name: /view full history/i }));

      expect(await screen.findByText("0000001")).toBeTruthy();
      expect(screen.getAllByText("0000002").length).toBeGreaterThan(0);
      expect(screen.getAllByText(/^approved$/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/^voided$/i).length).toBeGreaterThan(0);
    });
  });

  describe("Close cash register (HU-18)", () => {
    it("submits close request with counted cash", async () => {
      femmeJson.mockResolvedValueOnce(openSession).mockResolvedValueOnce([]).mockResolvedValueOnce(undefined);
      femmePostJson.mockResolvedValue({
        id: 1,
        tenantId: 1,
        openedAt: "2026-04-09T08:00:00Z",
        closedAt: "2026-04-09T20:00:00Z",
        closedByEmail: "admin@demo.com",
        openingCashAmount: "50000",
        countedCashAmount: "150000",
        expectedCashAmount: "145000",
        cashDifference: "5000",
        totalInvoiced: "145000",
        invoiceCount: 5,
        paymentSummary: [
          { method: "CASH", total: "145000" },
        ],
      });
      // After close, session is reloaded (undefined = no open session)
      femmeJson.mockResolvedValueOnce(undefined);

      renderPage();
      await screen.findAllByText(/cash register is open/i);
      await openCashPanel();

      const closeBtn = screen.getByRole("button", { name: /close cash register/i });
      fireEvent.click(closeBtn);

      const countedInput = await screen.findByLabelText(/how much cash is in the register/i);
      fireEvent.change(countedInput, { target: { value: "150000" } });

      const confirmBtn = screen.getByRole("button", { name: /confirm close/i });
      fireEvent.click(confirmBtn);

      await waitFor(() => {
        expect(femmePostJson).toHaveBeenCalledWith("/api/cash-sessions/close", {
          countedCashAmount: 150000,
        });
      });
    });

    it("shows error when close fails", async () => {
      femmeJson.mockResolvedValueOnce(openSession).mockResolvedValueOnce([]);
      femmePostJson.mockRejectedValue(new Error('{"error":"CASH_SESSION_NOT_OPEN"}'));

      renderPage();
      await screen.findAllByText(/cash register is open/i);
      await openCashPanel();

      const closeBtn = screen.getByRole("button", { name: /close cash register/i });
      fireEvent.click(closeBtn);

      const countedInput = await screen.findByLabelText(/how much cash is in the register/i);
      fireEvent.change(countedInput, { target: { value: "0" } });

      const confirmBtn = screen.getByRole("button", { name: /confirm close/i });
      fireEvent.click(confirmBtn);

      await waitFor(() => {
        const alerts = screen.queryAllByRole("alert");
        expect(alerts.length).toBeGreaterThan(0);
      });
    });
  });
});
