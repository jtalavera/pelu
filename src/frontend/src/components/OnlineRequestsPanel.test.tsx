import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/bookingRequests";
import type { BookingRequest } from "../api/bookingRequests";
import i18n from "../i18n";
import { OnlineRequestsPanel } from "./OnlineRequestsPanel";

let flagOn = true;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => flagOn && key === "ONLINE_BOOKING",
}));
vi.mock("../api/bookingRequests", async (orig) => ({
  ...(await orig<typeof import("../api/bookingRequests")>()),
  listBookingRequests: vi.fn(),
  approveBookingRequest: vi.fn(),
  rejectBookingRequest: vi.fn(),
  proposeBookingRequest: vi.fn(),
}));

function req(overrides: Partial<BookingRequest> = {}): BookingRequest {
  return {
    id: 7,
    status: "PENDING",
    clientName: "MARIA PEREZ",
    clientPhone: "+595981123456",
    serviceName: "Corte",
    professionalName: "Ana",
    startAt: "2030-01-15T13:00:00Z",
    requestedAt: "2030-01-10T10:00:00Z",
    expiresAt: "2030-01-11T10:00:00Z",
    note: null,
    proposalSent: false,
    lastNotice: null,
    ...overrides,
  };
}

function show() {
  render(
    <I18nextProvider i18n={i18n}>
      <OnlineRequestsPanel />
    </I18nextProvider>,
  );
}

describe("OnlineRequestsPanel (RSV-07)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flagOn = true;
    void i18n.changeLanguage("es");
    vi.mocked(api.listBookingRequests).mockReset();
    vi.mocked(api.approveBookingRequest).mockReset().mockResolvedValue(req({ status: "CONFIRMED" }));
    vi.mocked(api.rejectBookingRequest).mockReset().mockResolvedValue(req({ status: "CANCELLED" }));
    vi.mocked(api.proposeBookingRequest).mockReset().mockResolvedValue(req({ proposalSent: true }));
  });

  it("shows nothing without requests, without the flag or when the list cannot be read", async () => {
    vi.mocked(api.listBookingRequests).mockResolvedValue({ requests: [], attention: [] });
    show();
    await waitFor(() => expect(api.listBookingRequests).toHaveBeenCalled());
    expect(screen.queryByTestId("online-requests")).toBeNull();

    cleanup();
    flagOn = false;
    show();
    expect(screen.queryByTestId("online-requests")).toBeNull();

    cleanup();
    flagOn = true;
    vi.mocked(api.listBookingRequests).mockRejectedValue(new Error("403"));
    show();
    await waitFor(() => expect(api.listBookingRequests).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("online-requests")).toBeNull();
  });

  it("lists each request with the client's phone and note, and counts them", async () => {
    vi.mocked(api.listBookingRequests).mockResolvedValue({
      requests: [req({ note: "Prefiero la tarde" }), req({ id: 8, clientName: "ANA LOPEZ" })],
      attention: [],
    });
    show();
    expect(await screen.findByText("MARIA PEREZ")).toBeTruthy();
    expect(screen.getByText("ANA LOPEZ")).toBeTruthy();
    expect(screen.getByTestId("online-requests-count").textContent).toBe("2");
    expect(screen.getAllByText("+595981123456", { selector: "a" })[0].getAttribute("href")).toBe("tel:+595981123456");
    expect(screen.getByTestId("online-request-note").textContent).toContain("Prefiero la tarde");
  });

  it("approves and proposes another time in one click each", async () => {
    vi.mocked(api.listBookingRequests).mockResolvedValue({ requests: [req()], attention: [] });
    show();
    await userEvent.click(await screen.findByTestId("online-request-approve"));
    expect(api.approveBookingRequest).toHaveBeenCalledWith(7);
    await userEvent.click(screen.getByTestId("online-request-propose"));
    expect(api.proposeBookingRequest).toHaveBeenCalledWith(7);
  });

  it("rejecting needs a reason, written with an example, and sends it trimmed", async () => {
    vi.mocked(api.listBookingRequests).mockResolvedValue({ requests: [req()], attention: [] });
    show();
    await userEvent.click(await screen.findByTestId("online-request-reject"));
    await userEvent.click(screen.getByTestId("online-request-reject-confirm"));
    const alert = await screen.findByText(/Ingresá el motivo del rechazo/);
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("Ejemplo:");
    expect(api.rejectBookingRequest).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText("Motivo"), "  Estamos cerrados  ");
    await userEvent.click(screen.getByTestId("online-request-reject-confirm"));
    await waitFor(() => expect(api.rejectBookingRequest).toHaveBeenCalledWith(7, "Estamos cerrados"));
  });

  it("a proposal already sent says so, and a failed notice asks to call the client", async () => {
    vi.mocked(api.listBookingRequests).mockResolvedValue({
      requests: [req({ proposalSent: true })],
      attention: [
        req({
          id: 9,
          clientName: "LUCIA GOMEZ",
          lastNotice: { event: "pelu_turno_confirmado", status: "FAILED", emailFallbackSent: false },
        }),
      ],
    });
    show();
    expect(await screen.findByTestId("online-request-proposal")).toBeTruthy();
    expect(screen.getByTestId("online-request-propose").textContent).toBe("Reenviar propuesta");
    const attention = screen.getByTestId("online-request-attention");
    expect(attention.textContent).toContain("LUCIA GOMEZ");
    expect(attention.textContent).toContain("llamarla al +595981123456");
  });
});
