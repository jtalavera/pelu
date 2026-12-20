import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "../test/renderWithTour";
import { I18nextProvider } from "react-i18next";
import * as api from "../api/whatsappNotices";
import type { AppointmentNotice } from "../api/whatsappNotices";
import i18n from "../i18n";
import {
  AppointmentNoticeLine,
  clearAppointmentNoticesCache,
  useAppointmentNotices,
  usePrefetchAppointmentNotices,
} from "./AppointmentNoticeLine";

/** The line as the detail dialog uses it: the hook asks, the line draws (HU-102: the dialog never waits for it). */
function Harness({ id, expectNotice = false }: { id: number; expectNotice?: boolean }) {
  const { notices, pending } = useAppointmentNotices(id);
  return (
    <div data-testid="harness" data-pending={String(pending)}>
      <AppointmentNoticeLine notices={notices} pending={pending} expectNotice={expectNotice} />
    </div>
  );
}

function Warm({ id }: { id: number }) {
  const prefetch = usePrefetchAppointmentNotices();
  return (
    <button type="button" onClick={() => prefetch(id)}>
      warm
    </button>
  );
}

let flagsOn = true;
vi.mock("../hooks/useFeatureFlags", () => ({
  useFeatureFlag: (key: string) => flagsOn && (key === "WHATSAPP_REMINDERS" || key === "ONLINE_BOOKING"),
}));
vi.mock("../api/whatsappNotices", () => ({ getAppointmentNotices: vi.fn() }));

function notice(overrides: Partial<AppointmentNotice>): AppointmentNotice {
  return {
    template: "pelu_recordatorio_turno",
    purpose: "REMINDER",
    status: "SENT",
    errorCode: null,
    queuedAt: null,
    sentAt: null,
    deliveredAt: null,
    readAt: null,
    failedAt: null,
    fallbackEmailSent: false,
    fallbackEmailAvailable: false,
    recipient: "+595981123456",
    ...overrides,
  };
}

function show(last: AppointmentNotice | null, hasNotice = true) {
  vi.mocked(api.getAppointmentNotices).mockResolvedValue({ hasNotice, last });
  render(
    <I18nextProvider i18n={i18n}>
      <Harness id={9} />
    </I18nextProvider>,
  );
}

describe("AppointmentNoticeLine (HU-WAP-07)", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flagsOn = true;
    clearAppointmentNoticesCache();
    void i18n.changeLanguage("en");
    vi.mocked(api.getAppointmentNotices).mockReset();
  });

  it.each([
    ["SENT", "Notice sent by WhatsApp"],
    ["DELIVERED", "Notice delivered by WhatsApp"],
    ["READ", "Notice read on WhatsApp"],
    ["QUEUED", "Sending the WhatsApp notice…"],
  ])("says %s", async (status, text) => {
    show(notice({ status }));
    expect((await screen.findByTestId("appointment-notice")).textContent).toContain(text);
  });

  it("says a failed notice was not delivered and names the number to call", async () => {
    show(notice({ status: "FAILED" }));
    const el = await screen.findByTestId("appointment-notice");
    expect(el.textContent).toContain("Not delivered — call the client at +595981123456");
    expect(el.getAttribute("data-status")).toBe("FAILED");
  });

  it("says when the email took over", async () => {
    show(notice({ status: "FAILED", fallbackEmailSent: true }));
    expect((await screen.findByTestId("appointment-notice")).textContent).toContain(
      "sent by email instead",
    );
  });

  it("says a notice was not sent because the client does not accept WhatsApp", async () => {
    show(notice({ status: "CANCELLED" }));
    expect((await screen.findByTestId("appointment-notice")).textContent).toContain(
      "does not accept WhatsApp",
    );
  });

  it("only says whether a notice went out when the viewer is the professional (no details)", async () => {
    show(null);
    const el = await screen.findByTestId("appointment-notice");
    expect(el.textContent).toContain("A notice was sent");
    expect(el.textContent).not.toMatch(/\+595|\d{6}/);
  });

  it("renders nothing when no notice was ever sent", async () => {
    show(null, false);
    await vi.waitFor(() => expect(api.getAppointmentNotices).toHaveBeenCalled());
    expect(screen.queryByTestId("appointment-notice")).toBeNull();
  });

  it("does not even ask when the salon has no WhatsApp channel", () => {
    flagsOn = false;
    show(notice({}));
    expect(api.getAppointmentNotices).not.toHaveBeenCalled();
    expect(screen.queryByTestId("appointment-notice")).toBeNull();
  });

  it("stays silent when the request fails", async () => {
    vi.mocked(api.getAppointmentNotices).mockRejectedValue(new Error("x"));
    render(
      <I18nextProvider i18n={i18n}>
        <Harness id={9} />
      </I18nextProvider>,
    );
    await vi.waitFor(() => expect(api.getAppointmentNotices).toHaveBeenCalled());
    expect(screen.queryByTestId("appointment-notice")).toBeNull();
  });

  describe("opens at once and keeps the line's place (HU-102)", () => {
    const mount = (ui: React.ReactElement) => render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);

    it("keeps the line's place as a placeholder while the answer is on its way, then fills it", async () => {
      let resolve!: (v: { hasNotice: boolean; last: AppointmentNotice | null }) => void;
      vi.mocked(api.getAppointmentNotices).mockReturnValue(new Promise((r) => (resolve = r)));
      mount(<Harness id={9} expectNotice />);
      expect(screen.getByTestId("harness").getAttribute("data-pending")).toBe("true");
      expect(screen.getByTestId("appointment-notice-pending").textContent).toContain("Notice to the client");
      // The held place is empty: nothing grey and nothing pulsing while the answer is on its way.
      expect(screen.getByTestId("appointment-notice-pending").querySelector(".animate-pulse, .bg-line")).toBeNull();
      resolve({ hasNotice: true, last: notice({ status: "DELIVERED" }) });
      await vi.waitFor(() => expect(screen.getByTestId("harness").getAttribute("data-pending")).toBe("false"));
      expect(screen.queryByTestId("appointment-notice-pending")).toBeNull();
      expect(screen.getByTestId("appointment-notice").textContent).toContain("delivered");
    });

    it("reserves nothing when the turno shows no reminder", () => {
      vi.mocked(api.getAppointmentNotices).mockReturnValue(new Promise(() => {}));
      mount(<Harness id={9} />);
      expect(screen.queryByTestId("appointment-notice-pending")).toBeNull();
    });

    it("pending ends, with no line, when the request fails", async () => {
      vi.mocked(api.getAppointmentNotices).mockRejectedValue(new Error("x"));
      mount(<Harness id={9} expectNotice />);
      await vi.waitFor(() => expect(screen.getByTestId("harness").getAttribute("data-pending")).toBe("false"));
      expect(screen.queryByTestId("appointment-notice-pending")).toBeNull();
      expect(screen.queryByTestId("appointment-notice")).toBeNull();
    });

    it("asks nothing, and is never pending, when the salon has no WhatsApp channel", () => {
      flagsOn = false;
      mount(<Harness id={9} expectNotice />);
      expect(screen.getByTestId("harness").getAttribute("data-pending")).toBe("false");
      expect(api.getAppointmentNotices).not.toHaveBeenCalled();
    });

    it("a prefetched answer is there on the first render, with no placeholder", async () => {
      vi.mocked(api.getAppointmentNotices).mockResolvedValue({ hasNotice: true, last: notice({ status: "READ" }) });
      const first = mount(<Warm id={9} />);
      screen.getByText("warm").click();
      await vi.waitFor(() => expect(api.getAppointmentNotices).toHaveBeenCalledTimes(1));
      await Promise.resolve();
      first.unmount();
      mount(<Harness id={9} expectNotice />);
      expect(screen.getByTestId("harness").getAttribute("data-pending")).toBe("false");
      expect(screen.getByTestId("appointment-notice").textContent).toContain("read");
      expect(screen.queryByTestId("appointment-notice-pending")).toBeNull();
    });

    it("prefetch asks nothing without a WhatsApp channel", () => {
      flagsOn = false;
      mount(<Warm id={9} />);
      screen.getByText("warm").click();
      expect(api.getAppointmentNotices).not.toHaveBeenCalled();
    });

    it("asks only once for the same turno at the same time", async () => {
      vi.mocked(api.getAppointmentNotices).mockReturnValue(new Promise(() => {}));
      mount(
        <>
          <Warm id={9} />
          <Harness id={9} expectNotice />
        </>,
      );
      screen.getByText("warm").click();
      await vi.waitFor(() => expect(api.getAppointmentNotices).toHaveBeenCalled());
      expect(api.getAppointmentNotices).toHaveBeenCalledTimes(1);
    });
  });
});
