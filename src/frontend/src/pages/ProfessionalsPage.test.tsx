import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import ProfessionalsPage from "./ProfessionalsPage";

const femmePostJson = vi.fn();
const femmePutJson = vi.fn();
const listProfessionalsPaged = vi.fn();

vi.mock("../api/femmeClient", () => ({
  femmePostJson: (...args: unknown[]) => femmePostJson(...args),
  femmePutJson: (...args: unknown[]) => femmePutJson(...args),
}));

vi.mock("../api/professionals", () => ({
  listProfessionalsPaged: (...args: unknown[]) => listProfessionalsPaged(...args),
}));

function makePageResponse(items: unknown[]) {
  return { content: items, page: 0, size: 10, totalElements: items.length, totalPages: 1 };
}

const PROFESSIONAL = {
  id: 1,
  fullName: "Ana Gomez",
  phone: "555",
  email: "ana@example.com",
  photoDataUrl: null,
  active: true,
  schedules: [{ dayOfWeek: 1, startTime: "09:00:00", endTime: "17:00:00" }],
};

const INACTIVE_PROFESSIONAL = { ...PROFESSIONAL, active: false };

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <ProfessionalsPage />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("ProfessionalsPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    listProfessionalsPaged.mockReset();
    femmePostJson.mockReset();
    femmePutJson.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("loads professionals and shows the new button", async () => {
    listProfessionalsPaged.mockResolvedValue(makePageResponse([PROFESSIONAL]));
    renderPage();
    expect(await screen.findByText(/ana gomez/i)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /new professional/i }).length).toBeGreaterThan(0);
  });

  it("turns a professional on with the row switch and calls activate API on confirm", async () => {
    listProfessionalsPaged
      .mockResolvedValueOnce(makePageResponse([INACTIVE_PROFESSIONAL]))
      .mockResolvedValueOnce(makePageResponse([{ ...INACTIVE_PROFESSIONAL, active: true }]));
    femmePostJson.mockResolvedValue({ ...INACTIVE_PROFESSIONAL, active: true });
    renderPage();

    const toggles = await screen.findAllByTestId(`prof-switch-${INACTIVE_PROFESSIONAL.id}`);
    expect((toggles[0] as HTMLInputElement).checked).toBe(false);
    await userEvent.click(toggles[0]);

    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: /^activate$/i }));

    await waitFor(() => {
      expect(femmePostJson).toHaveBeenCalledWith("/api/professionals/1/activate", {});
    });
    await waitFor(() => {
      expect(listProfessionalsPaged.mock.calls.length).toBeGreaterThanOrEqual(2);
    }, { timeout: 2000 });
  });

  it("new professional form opens on the «Details» tab: name, phone and a Monday-to-Saturday 9-18 schedule summary", async () => {
    listProfessionalsPaged.mockResolvedValue(makePageResponse([]));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /new professional/i }));

    expect(await screen.findByLabelText(/full name/i)).toBeTruthy();
    expect(screen.getByLabelText(/phone/i)).toBeTruthy();
    expect(screen.getAllByRole("tab").map((x) => x.textContent)).toEqual(["Details", "Schedule and break", "Access"]);
    expect(screen.getByTestId("prof-tab-data").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("prof-schedule-summary").textContent).toMatch(
      /Monday to Saturday.*09:00 to 18:00/,
    );
    // Email, PIN and system access live in the «Access» tab; the photo is in «Details» (HU-101).
    expect(screen.queryByLabelText(/^email/i)).toBeNull();
    expect(document.getElementById("prof-pin")).toBeNull();
    expect(document.getElementById("prof-photo-file")).not.toBeNull();

    // The schedule rows and the break are in their own tab, not stacked under the fields.
    expect(screen.queryByTestId("prof-day-mon-row")).toBeNull();
    await userEvent.click(screen.getByTestId("prof-tab-schedule"));
    expect(screen.getByTestId("prof-day-mon-row")).toBeTruthy();
    expect(screen.getByTestId("prof-break-block")).toBeTruthy();
    expect(screen.queryByLabelText(/full name/i)).toBeNull();
  });

  it("validates full name is required", async () => {
    listProfessionalsPaged.mockResolvedValue(makePageResponse([]));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /new professional/i }));
    await userEvent.click(await screen.findByTestId("prof-save"));

    expect(
      await screen.findByText(/enter the professional.*full name|enter a full name/i),
    ).toBeTruthy();
  });

  it("photo file input (HU-20) is in the Details tab and accepts images", async () => {
    listProfessionalsPaged.mockResolvedValue(makePageResponse([]));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /new professional/i }));

    const fileInput = document.getElementById("prof-photo-file") as HTMLInputElement | null;
    expect(fileInput?.type).toBe("file");
    expect(fileInput?.accept ?? "").toMatch(/image\/jpeg/);
    expect(fileInput?.accept ?? "").toMatch(/image\/png/);
  });

  it("HU-101: PIN and own sign-in are two switches; the PIN field shows only while its switch is on", async () => {
    listProfessionalsPaged.mockResolvedValue(makePageResponse([]));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /new professional/i }));
    await userEvent.click(await screen.findByTestId("prof-tab-access"));

    const pinSwitch = document.getElementById("prof-pin-enabled") as HTMLInputElement;
    const accessSwitch = document.getElementById("prof-system-access") as HTMLInputElement;
    expect(pinSwitch.getAttribute("role")).toBe("switch");
    expect(accessSwitch.getAttribute("role")).toBe("switch");
    expect(pinSwitch.checked).toBe(false);
    expect(document.getElementById("prof-pin")).toBeNull();
    // The own sign-in needs an email first.
    expect(accessSwitch.disabled).toBe(true);

    await userEvent.click(pinSwitch);
    expect(document.getElementById("prof-pin")).not.toBeNull();
    expect(screen.getByTestId("prof-pin-card").getAttribute("data-on")).toBe("true");

    await userEvent.click(pinSwitch);
    expect(document.getElementById("prof-pin")).toBeNull();
  });

  it("HU-101: a PIN switch left on without a PIN is rejected on save", async () => {
    listProfessionalsPaged.mockResolvedValue(makePageResponse([]));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /new professional/i }));
    await userEvent.type(await screen.findByLabelText(/full name/i), "Ana Perez");
    await userEvent.click(screen.getByTestId("prof-tab-access"));
    await userEvent.click(document.getElementById("prof-pin-enabled") as HTMLInputElement);
    await userEvent.click(screen.getByTestId("prof-save"));

    expect(await screen.findByText(/Enter a PIN of 4 to 7 digits/i)).toBeTruthy();
    expect(femmePostJson).not.toHaveBeenCalled();
  });

  it("creates the professional and saves the default schedule in one step", async () => {
    listProfessionalsPaged.mockResolvedValue(makePageResponse([]));
    femmePostJson.mockResolvedValue(PROFESSIONAL);
    femmePutJson.mockResolvedValue(PROFESSIONAL);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /new professional/i }));
    await userEvent.type(await screen.findByLabelText(/full name/i), "Ana Gomez");
    await userEvent.click(screen.getByTestId("prof-save"));

    await waitFor(() => {
      expect(femmePostJson).toHaveBeenCalledWith(
        "/api/professionals",
        expect.objectContaining({ fullName: "Ana Gomez" }),
      );
    });
    await waitFor(() => {
      expect(femmePutJson).toHaveBeenCalledWith(
        "/api/professionals/1/schedules",
        [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, startTime: "09:00", endTime: "18:00" })),
      );
    });
  });
});
