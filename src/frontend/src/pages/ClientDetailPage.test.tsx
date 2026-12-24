import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import { ClientDetailModal } from "./ClientDetailPage";

const femmeJson = vi.fn();
const femmePutJson = vi.fn();
const femmePostJson = vi.fn();

vi.mock("../api/femmeClient", () => ({
  femmeJson: (...args: unknown[]) => femmeJson(...args),
  femmePutJson: (...args: unknown[]) => femmePutJson(...args),
  femmePostJson: (...args: unknown[]) => femmePostJson(...args),
}));

const sampleClient = {
  id: 1,
  fullName: "Ana García",
  phone: "0981000001",
  email: "ana@example.com",
  ruc: "80000005-6",
  active: true,
  visitCount: 3,
};

const onClose = vi.fn();
const onDone = vi.fn();

/** HU-137: the detail is a window over the list; `search` is the query string of the screen behind it. */
function renderPage(clientId = "1", search = "") {
  return render(
    <MemoryRouter initialEntries={[`/app/clients${search}`]}>
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <ClientDetailModal clientId={clientId} onClose={onClose} onDone={onDone} />
        </ThemeProvider>
      </I18nextProvider>
    </MemoryRouter>,
  );
}

const emptyPagedInvoices = {
  content: [],
  page: 0,
  size: 10,
  totalElements: 0,
  totalPages: 0,
  issuedTotal: 0,
};

const emptyPagedAppointments = {
  content: [],
  page: 0,
  size: 10,
  totalElements: 0,
  totalPages: 0,
};

const emptySummary = {
  topServices: [],
  professionalRanking: [],
  usualProfessionals: [],
  lastVisitAt: null,
  spentLast12Months: null,
  averageTicketLast12Months: null,
  lastServices: [],
  lastProducts: [],
};

const emptyTechnicalSheet = {
  clientId: 1,
  clientName: "Ana García",
  active: true,
  notes: null,
  notesUpdatedAt: null,
  notesUpdatedBy: null,
  colorFormula: null,
  colorFormulaUpdatedAt: null,
  colorFormulaUpdatedBy: null,
};

function defaultFemmeJsonImpl(url: unknown) {
  const s = String(url);
  if (s.endsWith("/summary")) {
    return Promise.resolve(emptySummary);
  }
  if (s.endsWith("/technical-sheet")) {
    return Promise.resolve(emptyTechnicalSheet);
  }
  if (s.startsWith("/api/clients/") && !s.includes("?") && !s.endsWith("/summary") && !s.endsWith("/technical-sheet")) {
    return Promise.resolve({
      id: 1,
      fullName: "Ana García",
      phone: "0981000001",
      email: "ana@example.com",
      ruc: "80000005-6",
      active: true,
      visitCount: 3,
    });
  }
  if (s.startsWith("/api/invoices?")) {
    return Promise.resolve(emptyPagedInvoices);
  }
  if (s.startsWith("/api/appointments/history?")) {
    return Promise.resolve(emptyPagedAppointments);
  }
  if (s.startsWith("/api/appointments?")) {
    return Promise.resolve([]);
  }
  return Promise.reject(new Error(`unmocked: ${s}`));
}

describe("ClientDetailModal", () => {
  beforeEach(() => {
    void i18n.changeLanguage("en");
    femmeJson.mockReset();
    femmeJson.mockImplementation(defaultFemmeJsonImpl);
    femmePutJson.mockReset();
    femmePostJson.mockReset();
    onClose.mockReset();
    onDone.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows client name in heading after loading", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: /Ana García/i })).toBeTruthy();
  });

  it("shows visit count", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    expect(screen.getByText(/3 visit/i)).toBeTruthy();
  });

  async function openDataTab() {
    await screen.findByRole("heading", { name: /Ana García/i });
    await userEvent.click(screen.getByRole("tab", { name: "Details" }));
  }

  it("header is one simple line: visits and last visit only (spend and usual professional live in History)", async () => {
    femmeJson.mockImplementation((url) => {
      if (String(url).endsWith("/summary")) {
        return Promise.resolve({
          ...emptySummary,
          lastVisitAt: "2026-10-26T15:00:00Z",
          spentLast12Months: "1250000",
          usualProfessionals: [{ id: 2, fullName: "Laura", active: true, serviceCount: 5 }],
        });
      }
      return defaultFemmeJsonImpl(url);
    });
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    const facts = screen.getByTestId("client-header-facts");
    await waitFor(() => expect(facts.textContent).toMatch(/Last visit/));
    expect(facts.textContent).toMatch(/3 visits/);
    expect(facts.textContent).not.toMatch(/Spent|Usual/);
    expect(screen.getByTestId("client-contact-actions")).toBeTruthy();
  });

  it("shows edit form pre-filled with client data (Details tab)", async () => {
    renderPage();
    await openDataTab();
    const nameInput = screen.getByLabelText(/full name/i) as HTMLInputElement;
    expect(nameInput.value).toBe("Ana García");
    const phoneInput = screen.getByLabelText(/^phone$/i) as HTMLInputElement;
    expect(phoneInput.value).toBe("0981000001");
  });

  it("shows error when load fails", async () => {
    femmeJson.mockReset();
    femmeJson.mockRejectedValue(new Error("fail"));
    renderPage();
    expect(await screen.findByText(/could not load client profile/i)).toBeTruthy();
  });

  it("validates required full name on save", async () => {
    renderPage();
    await openDataTab();
    const nameInput = screen.getByLabelText(/full name/i);
    await userEvent.clear(nameInput);
    await userEvent.click(screen.getByRole("button", { name: /^save$/i }));
    expect(await screen.findByText(/enter the client.*full name/i)).toBeTruthy();
  });

  it("validates invalid RUC format on save (opens Tax details)", async () => {
    renderPage();
    await openDataTab();
    await userEvent.click(screen.getByTestId("client-section-fiscal-toggle"));
    const documentNumberInput = screen.getByLabelText(/document number/i);
    await userEvent.clear(documentNumberInput);
    await userEvent.type(documentNumberInput, "invalidruc");
    await userEvent.click(screen.getByRole("button", { name: /^save$/i }));
    expect(await screen.findByText(/invalid ruc/i)).toBeTruthy();
  });

  it("tax details and profile are folded until opened", async () => {
    renderPage();
    await openDataTab();
    expect(screen.queryByLabelText(/document number/i)).toBeNull();
    const toggle = screen.getByTestId("client-section-fiscal-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByLabelText(/document number/i)).toBeTruthy();
    expect(screen.getByTestId("client-section-profile-toggle").getAttribute("aria-expanded")).toBe(
      "false",
    );
  });

  it("formats the phone field with the Paraguay mask while typing", async () => {
    renderPage();
    await openDataTab();
    const phoneInput = screen.getByLabelText(/^phone$/i) as HTMLInputElement;
    await userEvent.clear(phoneInput);
    await userEvent.click(phoneInput);
    await userEvent.keyboard("0981123456");
    expect(phoneInput.value).toBe("(0981) 123-456");
  });

  it("blocks save when the phone has fewer than 10 digits", async () => {
    renderPage();
    await openDataTab();
    const phoneInput = screen.getByLabelText(/^phone$/i);
    await userEvent.clear(phoneInput);
    await userEvent.click(phoneInput);
    await userEvent.keyboard("0981123");
    await userEvent.click(screen.getByRole("button", { name: /^save$/i }));
    expect(await screen.findByText(/enter all 10 digits/i)).toBeTruthy();
    expect(femmePutJson).not.toHaveBeenCalled();
  });

  it("blocks save when the email is invalid", async () => {
    renderPage();
    await openDataTab();
    const emailInput = screen.getByLabelText(/^email$/i);
    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, "@no-prefix.com");
    await userEvent.click(screen.getByRole("button", { name: /^save$/i }));
    expect(await screen.findByText(/enter a valid email/i)).toBeTruthy();
    expect(femmePutJson).not.toHaveBeenCalled();
  });

  it("saving reports «updated» so the window closes and the screen behind shows the notice", async () => {
    femmePutJson.mockResolvedValue({ ...sampleClient, fullName: "Ana Updated" });
    renderPage();
    await openDataTab();
    const nameInput = screen.getByLabelText(/full name/i);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Ana Updated");
    await userEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(femmePutJson).toHaveBeenCalled());
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("updated"));
  });

  it("the Active switch in the header deactivates (after confirming) and reports «deactivated»", async () => {
    femmePostJson.mockResolvedValue({ ...sampleClient, active: false });
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    const sw = screen.getByTestId("client-active-switch") as HTMLInputElement;
    expect(sw.checked).toBe(true);
    expect(screen.getByTestId("client-active-label").textContent).toBe("Active");
    // Available from any tab, not only Details.
    await userEvent.click(screen.getByRole("tab", { name: "Technical sheet" }));
    await userEvent.click(sw);
    const dialog = await screen.findByRole("dialog", { name: /deactivate client/i });
    await userEvent.click(within(dialog).getByRole("button", { name: /^deactivate$/i }));
    await waitFor(() =>
      expect(femmePostJson).toHaveBeenCalledWith("/api/clients/1/deactivate", {}),
    );
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("deactivated"));
  });

  it("there is no red deactivate link inside the Details form anymore", async () => {
    renderPage();
    await openDataTab();
    expect(screen.queryByRole("button", { name: /deactivate client/i })).toBeNull();
    expect(screen.queryByTestId("client-edit-deactivate")).toBeNull();
  });

  it("an inactive client shows 'Inactive' with the switch off; turning it on reactivates directly", async () => {
    femmePostJson.mockResolvedValue({ ...sampleClient, active: true });
    femmeJson.mockImplementation((url) => {
      if (String(url).startsWith("/api/clients/") && !String(url).includes("?") && !String(url).endsWith("/summary") && !String(url).endsWith("/technical-sheet")) {
        return Promise.resolve({ ...sampleClient, active: false });
      }
      return defaultFemmeJsonImpl(url);
    });
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    const sw = screen.getByTestId("client-active-switch") as HTMLInputElement;
    expect(sw.checked).toBe(false);
    expect(screen.getByTestId("client-active-label").textContent).toBe("Inactive");
    await userEvent.click(sw);
    await waitFor(() =>
      expect(femmePostJson).toHaveBeenCalledWith("/api/clients/1/activate", {}),
    );
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("activated"));
    expect(screen.queryByRole("dialog", { name: /deactivate/i })).toBeNull();
  });

  it("HU-137: closing without edits closes at once; with unsaved edits it asks first", async () => {
    renderPage();
    await openDataTab();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Discard the changes?")).toBeNull();

    onClose.mockReset();
    const nameInput = screen.getByLabelText(/full name/i);
    await userEvent.type(nameInput, " X");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(await screen.findByText("Discard the changes?")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByText("Discard the changes?")).toBeNull();
    expect((screen.getByLabelText(/full name/i) as HTMLInputElement).value).toBe("Ana García X");

    await userEvent.click(screen.getByTestId("client-edit-cancel"));
    await userEvent.click(await screen.findByRole("button", { name: "Discard and close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("five tabs in order: Details (default), Appointments, Invoices, Technical sheet, History", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    const tabs = screen.getAllByRole("tab").map((el) => el.textContent);
    expect(tabs).toEqual(["Details", "Appointments", "Invoices", "Technical sheet", "✦ History"]);
    expect(screen.getByRole("tab", { name: "Details" }).getAttribute("aria-selected")).toBe("true");
    // Appointments / invoices load only when their tab is opened.
    const urls = femmeJson.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.startsWith("/api/appointments"))).toBe(false);
    expect(urls.some((u) => u.startsWith("/api/invoices"))).toBe(false);
  });

  it("?tab= in the URL opens that tab; unknown values fall back to Details", async () => {
    renderPage("1", "?tab=sheet");
    await screen.findByRole("heading", { name: /Ana García/i });
    expect(screen.getByRole("tab", { name: "Technical sheet" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    cleanup();
    renderPage("1", "?tab=nope");
    await screen.findByRole("heading", { name: /Ana García/i });
    expect(screen.getByRole("tab", { name: "Details" }).getAttribute("aria-selected")).toBe("true");
  });

  it("Call is only offered on mobile devices; WhatsApp opens WhatsApp Web directly on desktop", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    expect(screen.queryByTestId("client-call")).toBeNull();
    await userEvent.click(screen.getByTestId("client-whatsapp"));
    expect(open).toHaveBeenCalledTimes(1);
    const [url, target] = open.mock.calls[0];
    expect(String(url)).toContain("https://web.whatsapp.com/send?phone=595981000001");
    expect(target).toBe("femme-whatsapp");
    open.mockRestore();
  });

  it("on a phone the Call button is a tel: link", async () => {
    const ua = vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148",
    );
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    const call = screen.getByTestId("client-call") as HTMLAnchorElement;
    expect(call.getAttribute("href")).toBe("tel:0981000001");
    ua.mockRestore();
  });

  it("appointments tab: next appointment and past appointments, no invoices mixed in", async () => {
    const future = new Date();
    future.setFullYear(future.getFullYear() + 1);
    const appt = (id: number, startAt: string, serviceName: string, status: string) => ({
      id,
      clientId: 1,
      clientName: "Ana García",
      professionalId: 2,
      professionalName: "Pro",
      serviceId: 3,
      serviceName,
      durationMinutes: 60,
      startAt,
      endAt: startAt,
      status,
      cancelReason: null,
    });
    femmeJson.mockImplementation((url) => {
      const s = String(url);
      if (s.startsWith("/api/appointments?")) {
        return Promise.resolve([appt(50, future.toISOString(), "Cut", "CONFIRMED")]);
      }
      if (s.startsWith("/api/appointments/history?")) {
        return Promise.resolve({
          ...emptyPagedAppointments,
          content: [
            appt(41, "2026-09-14T15:00:00Z", "Brushing", "COMPLETED"),
            appt(40, "2026-10-26T15:00:00Z", "Coloring", "COMPLETED"),
          ],
          totalElements: 2,
          totalPages: 1,
        });
      }
      return defaultFemmeJsonImpl(url);
    });
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    await userEvent.click(screen.getByRole("tab", { name: "Appointments" }));
    const next = await screen.findByTestId("client-next-appointment");
    expect(within(next).getByText("Cut")).toBeTruthy();
    const items = await screen.findAllByTestId("client-appointment-item");
    expect(items.map((el) => (el.textContent ?? "").match(/Coloring|Brushing/)?.[0])).toEqual([
      "Coloring",
      "Brushing",
    ]);
    // Compact: the professional sits on the same row as the service.
    expect(items[0].textContent).toMatch(/Coloring\s*·\s*Pro/);
    expect(screen.queryByTestId("client-invoice-item")).toBeNull();
  });

  it("HU-140: past appointments are paged (range, next page, rows per page) instead of «Show more»", async () => {
    const appt = (id: number) => ({
      id, clientId: 1, clientName: "Ana García", professionalId: 2, professionalName: "Pro", serviceId: 3,
      serviceName: `Service ${id}`, durationMinutes: 60, startAt: `2026-09-${String(10 + (id % 10)).padStart(2, "0")}T15:00:00Z`,
      endAt: "2026-09-14T16:00:00Z", status: "COMPLETED", cancelReason: null,
    });
    femmeJson.mockImplementation((url) => {
      const s = String(url);
      if (s.startsWith("/api/appointments/history?")) {
        const q = new URLSearchParams(s.split("?")[1]);
        const page = Number(q.get("page"));
        const size = Number(q.get("size"));
        return Promise.resolve({
          ...emptyPagedAppointments,
          content: [appt(page * size + 1), appt(page * size + 2)],
          page, size, totalElements: 25, totalPages: Math.ceil(25 / size),
        });
      }
      return defaultFemmeJsonImpl(url);
    });
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    await userEvent.click(screen.getByRole("tab", { name: "Appointments" }));
    expect((await screen.findByTestId("client-appointments-pager-range")).textContent).toBe("1–10 of 25");
    expect(screen.queryByTestId("client-appointments-more")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() =>
      expect(femmeJson.mock.calls.some((c) => String(c[0]).includes("/api/appointments/history?") && String(c[0]).includes("page=1&size=10"))).toBe(true),
    );
    await waitFor(() => expect(screen.getByTestId("client-appointments-pager-range").textContent).toBe("11–20 of 25"));
    expect(screen.getByText(/Service 11/)).toBeTruthy();
    expect(screen.queryByText(/Service 1\b/)).toBeNull();

    await userEvent.selectOptions(screen.getByLabelText("Rows per page:"), "25");
    await waitFor(() => expect(screen.getByTestId("client-appointments-pager-range").textContent).toBe("1–25 of 25"));
    expect(femmeJson.mock.calls.some((c) => String(c[0]).includes("page=0&size=25"))).toBe(true);
  });

  it("HU-140: invoices are paged, searched by number and filtered by state, each change back to page 1", async () => {
    const inv = (id: number) => ({
      id, invoiceNumber: id, invoiceNumberFormatted: `001-001-${String(id).padStart(7, "0")}`, clientDisplayName: "Ana García",
      status: "ISSUED", total: "100000", issuedAt: "2026-10-26T16:00:00Z", sifenSubmissionStatus: "APPROVED",
    });
    femmeJson.mockImplementation((url) => {
      const s = String(url);
      if (s.startsWith("/api/invoices?")) {
        const q = new URLSearchParams(s.split("?")[1]);
        const page = Number(q.get("page"));
        const filtered = q.get("status") || q.get("q");
        return Promise.resolve({
          ...emptyPagedInvoices,
          content: filtered ? [] : [inv(page * 10 + 1)],
          page, size: 10, totalElements: filtered ? 0 : 32, totalPages: filtered ? 0 : 4,
        });
      }
      return defaultFemmeJsonImpl(url);
    });
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    await userEvent.click(screen.getByRole("tab", { name: "Invoices" }));
    expect((await screen.findByTestId("client-invoices-pager-range")).textContent).toBe("1–10 of 32");
    expect(screen.queryByTestId("client-invoices-more")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(screen.getByTestId("client-invoices-pager-range").textContent).toBe("11–20 of 32"));

    // Searching goes back to the first page and asks the server for that number.
    await userEvent.type(screen.getByTestId("client-invoices-search"), "0000231{enter}");
    await waitFor(() =>
      expect(femmeJson.mock.calls.some((c) => String(c[0]).includes("q=0000231") && String(c[0]).includes("page=0"))).toBe(true),
    );
    expect(await screen.findByTestId("client-invoices-empty")).toBeTruthy();
    expect(screen.getByTestId("client-invoices-empty").textContent).toMatch(/No invoice matches/);

    await userEvent.click(screen.getByTestId("client-invoices-state-VOIDED"));
    await waitFor(() =>
      expect(femmeJson.mock.calls.some((c) => String(c[0]).includes("status=VOIDED") && String(c[0]).includes("page=0"))).toBe(true),
    );
  });

  it("appointments tab shows empty states", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    await userEvent.click(screen.getByRole("tab", { name: "Appointments" }));
    expect(await screen.findByTestId("client-appointments-empty")).toBeTruthy();
  });

  it("invoices tab lists the client's invoices and opens them", async () => {
    femmeJson.mockImplementation((url) => {
      if (String(url).startsWith("/api/invoices?")) {
        return Promise.resolve({
          ...emptyPagedInvoices,
          content: [
            {
              id: 9,
              invoiceNumber: 123,
              invoiceNumberFormatted: "001-001-0000123",
              clientDisplayName: "Ana García",
              status: "ISSUED",
              total: "300000",
              issuedAt: "2026-10-26T16:00:00Z",
              sifenSubmissionStatus: "APPROVED",
            },
          ],
          totalElements: 1,
          totalPages: 1,
        });
      }
      return defaultFemmeJsonImpl(url);
    });
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    await userEvent.click(screen.getByRole("tab", { name: "Invoices" }));
    const items = await screen.findAllByTestId("client-invoice-item");
    expect(items).toHaveLength(1);
    expect(within(items[0]).getByText(/#001-001-0000123/)).toBeTruthy();
    expect(screen.queryByTestId("client-appointment-item")).toBeNull();
  });

  it("invoices tab shows an empty state", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    await userEvent.click(screen.getByRole("tab", { name: "Invoices" }));
    expect(await screen.findByTestId("client-invoices-empty")).toBeTruthy();
  });

  it("history summary: the header button opens the tab with top services, professionals and latest services", async () => {
    femmeJson.mockImplementation((url) => {
      if (String(url).endsWith("/summary")) {
        return Promise.resolve({
          ...emptySummary,
          lastVisitAt: "2026-10-26T15:00:00Z",
          spentLast12Months: "1250000",
          averageTicketLast12Months: "89000",
          lastServices: [
            {
              performedAt: "2026-10-26T15:00:00Z",
              serviceName: "Coloring",
              professionalId: 2,
              professionalName: "Laura",
              price: "250000",
            },
          ],
          topServices: [
            { serviceName: "Coloring", count: 6 },
            { serviceName: "Cut", count: 3 },
          ],
          professionalRanking: [
            { id: 2, fullName: "Laura", active: true, serviceCount: 9 },
            { id: 3, fullName: "Ana", active: true, serviceCount: 3 },
          ],
        });
      }
      return defaultFemmeJsonImpl(url);
    });
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    await userEvent.click(screen.getByTestId("client-radiography-cta"));
    expect(screen.getByTestId("client-tab-radiography").getAttribute("aria-selected")).toBe("true");
    const services = await screen.findByTestId("client-radiography-services");
    expect(within(services).getAllByTestId("client-radiography-services-item")).toHaveLength(2);
    expect(within(services).getByText("6 times")).toBeTruthy();
    const pros = screen.getByTestId("client-radiography-professionals");
    expect(within(pros).getByText("75%")).toBeTruthy();
    expect(within(pros).getByText("25%")).toBeTruthy();
    expect(within(screen.getByTestId("client-radiography-last")).getByText("Coloring")).toBeTruthy();
    expect(screen.getByTestId("client-radiography-ticket").textContent).toMatch(/89/);
  });

  it("history summary shows an empty message when the client has no completed services", async () => {
    renderPage("1", "?tab=radiography");
    await screen.findByRole("heading", { name: /Ana García/i });
    expect(await screen.findByTestId("client-radiography-empty")).toBeTruthy();
  });

  it("HU-137: the × of the window asks the screen behind to close it (there is no «back to clients» button anymore)", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /Ana García/i });
    expect(screen.queryByRole("button", { name: /back to clients/i })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
