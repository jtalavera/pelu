import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "../test/renderWithTour";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import { DuplicateChip, DuplicateGroupCard, DuplicateReviewDialog } from "./ClientDuplicates";
import type { DuplicateGroup } from "../api/clients";

const mergeClients = vi.fn();
const dismissDuplicate = vi.fn();
vi.mock("../api/clients", async () => {
  const actual = await vi.importActual<typeof import("../api/clients")>("../api/clients");
  return {
    ...actual,
    mergeClients: (...a: unknown[]) => mergeClients(...a),
    dismissDuplicate: (...a: unknown[]) => dismissDuplicate(...a),
  };
});

function member(id: number, email: string | null, appointments: number) {
  return {
    client: {
      id,
      fullName: "JUAN TALAVERA",
      phone: id === 1 ? "(0971) 890-091" : "+595971890091",
      email,
      lastVisitAt: id === 1 ? "2026-11-12T10:00:00Z" : null,
      whatsappOptIn: false,
      acquisitionChannel: id === 1 ? "RECOMENDACION" : "RESERVA_ONLINE",
    },
    appointments,
    invoices: id === 1 ? 3 : 0,
    serviceRecords: id === 1 ? 2 : 0,
    nextAppointmentAt: null,
    createdAt: null,
  };
}

const group: DuplicateGroup = {
  fullName: "JUAN TALAVERA",
  phone: "(0971) 890-091",
  document: "4123456",
  members: [member(1, "juan@ejemplo.com", 6), member(2, "j.talavera@ejemplo.com", 1)],
};

function wrap(ui: React.ReactNode) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>{ui}</ThemeProvider>
    </I18nextProvider>,
  );
}

describe("ClientDuplicates", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    mergeClients.mockReset();
    dismissDuplicate.mockReset();
  });
  afterEach(cleanup);

  it("chip says «Possible duplicate»", () => {
    wrap(<DuplicateChip />);
    expect(screen.getByText("Possible duplicate")).toBeTruthy();
  });

  it("group card lists the fichas and fires review / dismiss", async () => {
    const onReview = vi.fn();
    const onDismiss = vi.fn();
    wrap(<DuplicateGroupCard group={group} busy={false} onReview={onReview} onDismiss={onDismiss} />);
    expect(screen.getByText("Same phone and same document")).toBeTruthy();
    expect(screen.getByTestId("client-duplicate-member-1").textContent).toContain("6 appointments");
    expect(screen.getByTestId("client-duplicate-member-2").textContent).toContain("j.talavera@ejemplo.com");
    await userEvent.click(screen.getByTestId("client-duplicate-review"));
    await userEvent.click(screen.getByTestId("client-duplicate-dismiss"));
    expect(onReview).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("dialog preselects the ficha with most history and merges the other into it", async () => {
    mergeClients.mockResolvedValue({ mergedClientId: 2, appointments: 1, invoices: 0, serviceRecords: 0 });
    const onMerged = vi.fn();
    wrap(<DuplicateReviewDialog group={group} onClose={vi.fn()} onMerged={onMerged} onDismissed={vi.fn()} />);

    const keep = screen.getByTestId("client-duplicate-option-1");
    expect(within(keep).getByText("Most history")).toBeTruthy();
    expect((within(keep).getByRole("radio") as HTMLInputElement).checked).toBe(true);

    await userEvent.click(screen.getByTestId("client-duplicate-merge"));
    expect(mergeClients).not.toHaveBeenCalled(); // confirmation first
    expect(screen.getByText(/Merge 2 profiles of JUAN TALAVERA/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Yes, merge" }));

    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    expect(mergeClients).toHaveBeenCalledWith(1, 2, "juan@ejemplo.com");
    expect(onMerged).toHaveBeenCalledWith({ appointments: 1, invoices: 0, serviceRecords: 0 });
  });

  it("choosing the other ficha and the other email sends them", async () => {
    mergeClients.mockResolvedValue({ mergedClientId: 1, appointments: 0, invoices: 3, serviceRecords: 2 });
    wrap(<DuplicateReviewDialog group={group} onClose={vi.fn()} onMerged={vi.fn()} onDismissed={vi.fn()} />);
    await userEvent.click(within(screen.getByTestId("client-duplicate-option-2")).getByRole("radio"));
    await userEvent.click(
      within(screen.getByTestId("client-duplicate-email-choice")).getByRole("radio", {
        name: "j.talavera@ejemplo.com",
      }),
    );
    await userEvent.click(screen.getByTestId("client-duplicate-merge"));
    await userEvent.click(screen.getByRole("button", { name: "Yes, merge" }));
    await waitFor(() => expect(mergeClients).toHaveBeenCalledWith(2, 1, "j.talavera@ejemplo.com"));
  });

  it("an API error is shown translated and nothing is reported as merged", async () => {
    mergeClients.mockRejectedValue(new Error("CLIENTS_NOT_DUPLICATES"));
    const onMerged = vi.fn();
    wrap(<DuplicateReviewDialog group={group} onClose={vi.fn()} onMerged={onMerged} onDismissed={vi.fn()} />);
    await userEvent.click(screen.getByTestId("client-duplicate-merge"));
    await userEvent.click(screen.getByRole("button", { name: "Yes, merge" }));
    await waitFor(() => expect(screen.getByTestId("client-duplicate-error")).toBeTruthy());
    expect(onMerged).not.toHaveBeenCalled();
  });

  it("«Not the same person» dismisses the pair", async () => {
    dismissDuplicate.mockResolvedValue(undefined);
    const onDismissed = vi.fn();
    wrap(<DuplicateReviewDialog group={group} onClose={vi.fn()} onMerged={vi.fn()} onDismissed={onDismissed} />);
    await userEvent.click(screen.getByTestId("client-duplicate-dismiss-dialog"));
    await waitFor(() => expect(onDismissed).toHaveBeenCalled());
    expect(dismissDuplicate).toHaveBeenCalledWith(1, 2);
  });
});
