import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "../../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "@design-system";
import i18n from "../../i18n";
import TimeOffSettingsPage from "./TimeOffSettingsPage";
import type { TimeOffEntry } from "../../api/timeOff";

const apiMock = {
  listTimeOff: vi.fn(),
  listClosures: vi.fn(),
  createTimeOff: vi.fn(),
  updateTimeOff: vi.fn(),
  deleteTimeOff: vi.fn(),
  createClosure: vi.fn(),
  updateClosure: vi.fn(),
  deleteClosure: vi.fn(),
  fetchTimeOffConflicts: vi.fn(),
};
vi.mock("../../api/timeOff", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/timeOff")>();
  return {
    ...actual,
    listTimeOff: (...a: unknown[]) => apiMock.listTimeOff(...a),
    listClosures: (...a: unknown[]) => apiMock.listClosures(...a),
    createTimeOff: (...a: unknown[]) => apiMock.createTimeOff(...a),
    updateTimeOff: (...a: unknown[]) => apiMock.updateTimeOff(...a),
    deleteTimeOff: (...a: unknown[]) => apiMock.deleteTimeOff(...a),
    createClosure: (...a: unknown[]) => apiMock.createClosure(...a),
    updateClosure: (...a: unknown[]) => apiMock.updateClosure(...a),
    deleteClosure: (...a: unknown[]) => apiMock.deleteClosure(...a),
    fetchTimeOffConflicts: (...a: unknown[]) => apiMock.fetchTimeOffConflicts(...a),
  };
});
vi.mock("../../api/professionalOptions", () => ({
  fetchProfessionalOptions: () =>
    Promise.resolve([
      { id: 1, fullName: "Ana", active: true },
      { id: 2, fullName: "Beto", active: true },
    ]),
}));
vi.mock("../../hooks/useFeatureFlags", () => ({ useFeatureFlag: () => false }));

const vacation: TimeOffEntry = {
  id: 10,
  professionalId: 1,
  professionalName: "Ana",
  allDay: true,
  startAt: new Date(2026, 11, 15, 0, 0).toISOString(),
  endAt: new Date(2026, 11, 21, 0, 0).toISOString(), // exclusive: through the 20th
  reason: "VACATION",
  note: "Playa",
};
const closure: TimeOffEntry = {
  id: 20,
  professionalId: null,
  professionalName: null,
  allDay: true,
  startAt: new Date(2026, 11, 25, 0, 0).toISOString(),
  endAt: new Date(2026, 11, 26, 0, 0).toISOString(),
  reason: "OTHER",
  note: null,
};

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <MemoryRouter>
          <TimeOffSettingsPage />
        </MemoryRouter>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("TimeOffSettingsPage", () => {
  beforeEach(() => {
    void i18n.changeLanguage("en");
    Object.values(apiMock).forEach((m) => m.mockReset());
    apiMock.listTimeOff.mockResolvedValue([vacation]);
    apiMock.listClosures.mockResolvedValue([closure]);
    apiMock.fetchTimeOffConflicts.mockResolvedValue([]);
    apiMock.createTimeOff.mockResolvedValue(vacation);
    apiMock.createClosure.mockResolvedValue(closure);
    apiMock.updateTimeOff.mockResolvedValue(vacation);
    apiMock.deleteTimeOff.mockResolvedValue(undefined);
    apiMock.deleteClosure.mockResolvedValue(undefined);
  });
  afterEach(() => cleanup());

  it("lists absences with their reason and note, and closures as the whole salon", async () => {
    renderPage();
    const absences = await screen.findByTestId("time-off-absence-list");
    expect(within(absences).getByText("Ana")).toBeTruthy();
    expect(absences.textContent).toContain("Vacation");
    expect(absences.textContent).toContain("Playa");
    const closures = screen.getByTestId("time-off-closure-list");
    expect(closures.textContent).toContain("Whole salon");
    // HU-130: a closure shows no reason (the fixture's closure carries «Other»).
    expect(closures.textContent).not.toContain("Other");
  });

  it("shows the empty states", async () => {
    apiMock.listTimeOff.mockResolvedValue([]);
    apiMock.listClosures.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByTestId("time-off-absence-empty")).toBeTruthy();
    expect(screen.getByTestId("time-off-closure-empty")).toBeTruthy();
  });

  it("will not save an absence without a professional", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-new-absence"));
    await userEvent.click(screen.getByTestId("time-off-save"));
    expect((await screen.findAllByText("Choose the professional who will be away.")).length).toBeGreaterThan(0);
    expect(apiMock.createTimeOff).not.toHaveBeenCalled();
    expect(apiMock.fetchTimeOffConflicts).not.toHaveBeenCalled();
  });

  it("will not save when the end is before the start, and says how to fix it", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-new-absence"));
    await userEvent.selectOptions(screen.getByLabelText("Professional"), "1");
    const start = screen.getByLabelText("From (day)");
    const end = screen.getByLabelText("Until (day, included)");
    await userEvent.clear(start);
    await userEvent.type(start, "2026-12-20");
    await userEvent.clear(end);
    await userEvent.type(end, "2026-12-15");
    await userEvent.click(screen.getByTestId("time-off-save"));
    const alert = await screen.findByText(/The end must be after the start\. Example/);
    expect(alert).toBeTruthy();
    expect(apiMock.createTimeOff).not.toHaveBeenCalled();
  });

  it("saves an all-day absence with local days, a reason and a note", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-new-absence"));
    await userEvent.selectOptions(screen.getByLabelText("Professional"), "2");
    const start = screen.getByLabelText("From (day)");
    const end = screen.getByLabelText("Until (day, included)");
    await userEvent.clear(start);
    await userEvent.type(start, "2026-12-15");
    await userEvent.clear(end);
    await userEvent.type(end, "2026-12-20");
    await userEvent.selectOptions(screen.getByLabelText("Reason"), "TRAINING");
    await userEvent.type(screen.getByLabelText("Note (optional)"), "Curso");
    await userEvent.click(screen.getByTestId("time-off-save"));

    await waitFor(() => expect(apiMock.createTimeOff).toHaveBeenCalledTimes(1));
    expect(apiMock.createTimeOff).toHaveBeenCalledWith({
      professionalId: 2,
      allDay: true,
      startDate: "2026-12-15",
      endDate: "2026-12-20",
      reason: "TRAINING",
      note: "Curso",
    });
    expect(await screen.findByText("Saved.")).toBeTruthy();
  });

  it("saves half a day: a day plus a start and an end time, sent as local instants", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-new-absence"));
    await userEvent.selectOptions(screen.getByLabelText("Professional"), "2");
    // Whole days is the default and shows no time fields.
    expect((screen.getByTestId("time-off-span-day") as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText("From (time)")).toBeNull();
    await userEvent.click(screen.getByTestId("time-off-span-hours"));
    const day = screen.getByLabelText("From (day)");
    await userEvent.clear(day);
    await userEvent.type(day, "2026-12-15");
    // The last day follows the first one while she is on a single day.
    expect((screen.getByLabelText("Until (day, included)") as HTMLInputElement).value).toBe("2026-12-15");
    fireEvent.change(screen.getByLabelText("From (time)"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText("Until (time)"), { target: { value: "13:00" } });
    await userEvent.click(screen.getByTestId("time-off-save"));

    await waitFor(() => expect(apiMock.createTimeOff).toHaveBeenCalledTimes(1));
    expect(apiMock.createTimeOff).toHaveBeenCalledWith({
      professionalId: 2,
      allDay: false,
      startAt: new Date(2026, 11, 15, 9, 0).toISOString(),
      endAt: new Date(2026, 11, 15, 13, 0).toISOString(),
      reason: "VACATION",
      note: null,
    });
  });

  it("by hours, will not save when the end time is not after the start, or a time is missing", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-new-absence"));
    await userEvent.selectOptions(screen.getByLabelText("Professional"), "1");
    await userEvent.click(screen.getByTestId("time-off-span-hours"));
    fireEvent.change(screen.getByLabelText("From (time)"), { target: { value: "13:00" } });
    fireEvent.change(screen.getByLabelText("Until (time)"), { target: { value: "09:00" } });
    await userEvent.click(screen.getByTestId("time-off-save"));
    expect(await screen.findByText(/The end time must be after the start\. Example: from 09:00 to 13:00/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Until (time)"), { target: { value: "" } });
    await userEvent.click(screen.getByTestId("time-off-save"));
    expect(await screen.findByText(/Fill in both times\. Example: from 09:00 to 13:00/)).toBeTruthy();
    expect(apiMock.createTimeOff).not.toHaveBeenCalled();
    expect(apiMock.fetchTimeOffConflicts).not.toHaveBeenCalled();
  });

  it("editing a block by hours reopens it in «Only some hours» with its day and times", async () => {
    apiMock.listTimeOff.mockResolvedValue([
      {
        ...vacation,
        id: 11,
        allDay: false,
        startAt: new Date(2026, 11, 15, 8, 30).toISOString(),
        endAt: new Date(2026, 11, 15, 12, 0).toISOString(),
      },
    ]);
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-edit-absence-11"));
    expect((screen.getByTestId("time-off-span-hours") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("From (day)") as HTMLInputElement).value).toBe("2026-12-15");
    expect((screen.getByLabelText("From (time)") as HTMLInputElement).value).toBe("08:30");
    expect((screen.getByLabelText("Until (time)") as HTMLInputElement).value).toBe("12:00");
  });

  it("a closure needs no professional", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-new-closure"));
    expect(screen.queryByLabelText("Professional")).toBeNull();
    await userEvent.click(screen.getByTestId("time-off-save"));
    await waitFor(() => expect(apiMock.createClosure).toHaveBeenCalledTimes(1));
    expect(apiMock.createClosure.mock.calls[0][0].professionalId).toBeNull();
  });

  it("lists the turnos in the way before saving, and saves only when she chooses to", async () => {
    apiMock.fetchTimeOffConflicts.mockResolvedValue([
      {
        appointmentId: 5,
        startAt: new Date(2026, 11, 16, 10, 0).toISOString(),
        endAt: new Date(2026, 11, 16, 10, 30).toISOString(),
        status: "CONFIRMED",
        clientName: "María Gómez",
        serviceName: "Corte",
        professionalId: 1,
        professionalName: "Ana",
      },
    ]);
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-new-absence"));
    await userEvent.selectOptions(screen.getByLabelText("Professional"), "1");
    await userEvent.click(screen.getByTestId("time-off-save"));

    const list = await screen.findByTestId("time-off-conflicts");
    expect(list.textContent).toContain("María Gómez");
    expect(list.textContent).toContain("Corte");
    expect(apiMock.createTimeOff).not.toHaveBeenCalled(); // nothing saved, nothing cancelled

    await userEvent.click(screen.getByTestId("time-off-save-anyway"));
    await waitFor(() => expect(apiMock.createTimeOff).toHaveBeenCalledTimes(1));
  });

  it("shows the server's rule when the period overlaps another block", async () => {
    apiMock.createTimeOff.mockRejectedValue(new Error(JSON.stringify({ error: "TIME_OFF_OVERLAP" })));
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-new-absence"));
    await userEvent.selectOptions(screen.getByLabelText("Professional"), "1");
    await userEvent.click(screen.getByTestId("time-off-save"));
    expect(await screen.findByText(/overlaps that period/)).toBeTruthy();
  });

  it("edits an existing absence with its values filled in", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-edit-absence-10"));
    expect((screen.getByLabelText("From (day)") as HTMLInputElement).value).toBe("2026-12-15");
    expect((screen.getByLabelText("Until (day, included)") as HTMLInputElement).value).toBe("2026-12-20");
    expect((screen.getByLabelText("Professional") as HTMLSelectElement).value).toBe("1");
    await userEvent.click(screen.getByTestId("time-off-save"));
    await waitFor(() => expect(apiMock.updateTimeOff).toHaveBeenCalledWith(10, expect.objectContaining({ startDate: "2026-12-15", endDate: "2026-12-20" })));
  });

  it("asks before deleting", async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId("time-off-delete-closure-20"));
    expect(apiMock.deleteClosure).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(apiMock.deleteClosure).toHaveBeenCalledWith(20));
  });

  it("is translated to Spanish", async () => {
    void i18n.changeLanguage("es");
    renderPage();
    expect(await screen.findByText("Ausencias de profesionales")).toBeTruthy();
    expect(screen.getByText("Cierres del salón")).toBeTruthy();
  });
});
