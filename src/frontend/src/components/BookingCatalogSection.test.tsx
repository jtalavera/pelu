import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import type { BookingCatalog } from "../api/bookingSettings";
import { BookingCatalogSection, catalogToDraft, type CatalogDraft } from "./BookingCatalogSection";
import { groupByCategory, isLastGroup, matchesText } from "./bookingCatalogGroups";

const service = (id: number, name: string, categoryName: string | null) => ({
  id,
  name,
  categoryName,
  durationMinutes: 30,
  bookable: false,
});

const small: BookingCatalog = {
  services: [
    service(1, "Corte", "Pelo"),
    service(2, "Tintura de raíz", "Pelo"),
    service(3, "Manicura", "Uñas"),
    service(4, "Cejas", null),
  ],
  professionals: [
    { id: 7, name: "Ana", bookable: false, serviceIds: [], hasSchedule: true },
    { id: 8, name: "Bea", bookable: false, serviceIds: [], hasSchedule: false },
  ],
};

/** The small salon plus 13 services in «Tratamientos» (more than the 12 a category shows at first). */
const withTreatments: BookingCatalog = {
  services: [...small.services, ...Array.from({ length: 13 }, (_, i) => service(200 + i, `Ritual ${i + 1}`, "Tratamientos"))],
  professionals: [],
};

let latest: CatalogDraft;

function Harness({ catalog, initial }: { catalog: BookingCatalog; initial?: Partial<CatalogDraft> }) {
  const [draft, setDraft] = useState<CatalogDraft>({ ...catalogToDraft(catalog), ...initial });
  latest = draft;
  return <BookingCatalogSection catalog={catalog} draft={draft} onChange={setDraft} error={null} />;
}

function renderSection(catalog: BookingCatalog, initial?: Partial<CatalogDraft>) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <Harness catalog={catalog} initial={initial} />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe("BookingCatalogSection (HU-87)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });
  afterEach(() => cleanup());

  it("lists the categories with «offered» counts, the ones with no category before «Tratamientos», which is always last", () => {
    renderSection(withTreatments);
    const rows = screen.getAllByTestId("booking-category");
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => within(r).getByRole("button").textContent)).toEqual([
      expect.stringContaining("Pelo"),
      expect.stringContaining("Uñas"),
      expect.stringContaining("No category"),
      expect.stringContaining("Tratamientos"),
    ]);
    expect(screen.getByTestId("booking-category-count-Pelo").textContent).toContain("0 of 2 offered");
    expect(screen.getByTestId("booking-category-count-none").textContent).toContain("0 of 1 offered");
    expect(screen.getByTestId("booking-category-last-divider")).toBeTruthy();
    expect(screen.getByTestId("booking-services-count").textContent).toContain("0 of 17");
    expect(screen.getByTestId("booking-catalog-tab-services-count").textContent).toContain("0 of 17");
  });

  it("shows the services of the first category and changes to another when it is picked", async () => {
    renderSection(small);
    expect(screen.getByTestId("booking-category-detail-title").textContent).toBe("Pelo");
    expect(screen.getByTestId("booking-service-1")).toBeTruthy();
    expect(screen.queryByTestId("booking-service-3")).toBeNull();
    await userEvent.click(screen.getByTestId("booking-category-open-Uñas"));
    expect(screen.getByTestId("booking-category-detail-title").textContent).toBe("Uñas");
    expect(screen.getByTestId("booking-service-3")).toBeTruthy();
    expect(screen.queryByTestId("booking-service-1")).toBeNull();
    expect(screen.getByTestId("booking-category-detail-count").textContent).toContain("0 of 1 offered online");
  });

  it("the checkbox of a category offers all of it or removes all of it, and shows «some» when only part is offered", async () => {
    renderSection(small);
    const check = screen.getByTestId("booking-category-check-Pelo") as HTMLInputElement;
    await userEvent.click(check);
    expect([...latest.services].sort()).toEqual([1, 2]);
    expect(check.checked).toBe(true);
    await userEvent.click(screen.getByTestId("booking-service-1"));
    expect(latest.services).toEqual([2]);
    expect(check.indeterminate).toBe(true);
    expect((screen.getByTestId("booking-category-detail-check") as HTMLInputElement).indeterminate).toBe(true);
    await userEvent.click(check); // some → all
    expect([...latest.services].sort()).toEqual([1, 2]);
    await userEvent.click(check); // all → none
    expect(latest.services).toEqual([]);
  });

  it("«All» and «None» work on what the category shows (what the search left in it)", async () => {
    renderSection(small);
    await userEvent.click(screen.getByTestId("booking-services-all"));
    expect([...latest.services].sort()).toEqual([1, 2]);
    await userEvent.click(screen.getByTestId("booking-services-none"));
    expect(latest.services).toEqual([]);

    await userEvent.type(screen.getByTestId("booking-category-search"), "raiz");
    await userEvent.click(screen.getByTestId("booking-services-all"));
    expect(latest.services).toEqual([2]); // only what the search shows
    await userEvent.click(screen.getByTestId("booking-services-none"));
    expect(latest.services).toEqual([]);
  });

  it("searches categories and services without caring about accents or case, and says when nothing matches", async () => {
    renderSection(small);
    await userEvent.type(screen.getByTestId("booking-services-search"), "MANICURA");
    expect(screen.getAllByTestId("booking-category")).toHaveLength(1);
    expect(screen.getByTestId("booking-category-detail-title").textContent).toBe("Uñas"); // the category with the match is picked
    expect(screen.getByTestId("booking-service-3")).toBeTruthy();
    await userEvent.clear(screen.getByTestId("booking-services-search"));
    await userEvent.type(screen.getByTestId("booking-services-search"), "unas");
    expect(screen.getAllByTestId("booking-category")).toHaveLength(1); // by category name, without the «ñ»
    await userEvent.clear(screen.getByTestId("booking-services-search"));
    await userEvent.type(screen.getByTestId("booking-services-search"), "zzz");
    expect(screen.getByTestId("booking-services-empty").textContent).toContain("Nothing matches the search.");
  });

  it("«Only the ones offered» hides what is not offered in the category", async () => {
    renderSection(small, { services: [2] });
    await userEvent.click(screen.getByTestId("booking-services-only-offered"));
    expect(screen.getByTestId("booking-service-2")).toBeTruthy();
    expect(screen.queryByTestId("booking-service-1")).toBeNull();
  });

  it("a long category shows its first 12 services and the rest on «See all»", async () => {
    renderSection(withTreatments);
    await userEvent.click(screen.getByTestId("booking-category-open-Tratamientos"));
    expect(screen.getAllByTestId(/^booking-service-\d+$/)).toHaveLength(12);
    expect(screen.getByTestId("booking-category-truncated").textContent).toContain("Showing 12 of 13");
    await userEvent.click(screen.getByTestId("booking-category-show-all"));
    expect(screen.getAllByTestId(/^booking-service-\d+$/)).toHaveLength(13);
    expect(screen.queryByTestId("booking-category-truncated")).toBeNull();
  });

  it("lists the professionals with what each does and warns about the one with no working hours", async () => {
    renderSection(small, { services: [1, 3], pros: { 7: { bookable: true, serviceIds: [1] } } });
    await userEvent.click(screen.getByTestId("booking-catalog-tab-professionals"));
    expect(screen.getByTestId("booking-pro-count-7").textContent).toContain("Does 1 of 2 services");
    expect(screen.getByTestId("booking-pro-count-8").textContent).toContain("Does 0 of 2 services");
    expect(screen.queryByTestId("booking-pro-no-schedule-7")).toBeNull();
    expect(screen.getByTestId("booking-pro-no-schedule-8").textContent).toContain("No schedule");

    await userEvent.type(screen.getByTestId("booking-professionals-search"), "be");
    expect(screen.queryByTestId("booking-pro-7")).toBeNull();
    expect(screen.getByTestId("booking-pro-8")).toBeTruthy();
  });

  it("shows, for the professional picked, only the offered services grouped by category", async () => {
    renderSection(small, { services: [1, 3], pros: { 7: { bookable: true, serviceIds: [1] } } });
    await userEvent.click(screen.getByTestId("booking-catalog-tab-professionals"));
    const detail = screen.getByTestId("booking-pro-detail-7");
    expect(within(detail).getAllByTestId("booking-pro-group")).toHaveLength(2);
    expect((screen.getByTestId("booking-pro-service-7-1") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByTestId("booking-pro-service-7-3") as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByTestId("booking-pro-service-7-2")).toBeNull(); // not offered
    expect(screen.getByTestId("booking-pro-hidden-note").textContent).toContain("2 services are not offered online");

    await userEvent.click(screen.getByTestId("booking-pro-all-7"));
    expect([...latest.pros[7].serviceIds].sort()).toEqual([1, 3]);
    await userEvent.click(screen.getByTestId("booking-pro-none-7"));
    expect(latest.pros[7].serviceIds).toEqual([]);
  });

  it("explains how to turn a professional on, and where to go when no service is offered", async () => {
    renderSection(small);
    await userEvent.click(screen.getByTestId("booking-catalog-tab-professionals"));
    expect(screen.getByTestId("booking-pro-not-bookable").textContent).toContain("Turn on «Can be chosen online»");

    await userEvent.click(screen.getByTestId("booking-pro-detail-check-7"));
    expect(latest.pros[7].bookable).toBe(true);
    const empty = screen.getByTestId("booking-pro-no-offered");
    await userEvent.click(within(empty).getByRole("button", { name: "Go to «Services»" }));
    expect(screen.getByTestId("booking-catalog-tab-services").getAttribute("aria-selected")).toBe("true");
  });

  it("«Copy from another professional» copies only the services that are offered", async () => {
    renderSection(small, {
      services: [1, 3],
      pros: { 7: { bookable: true, serviceIds: [] }, 8: { bookable: true, serviceIds: [1, 2, 3] } },
    });
    await userEvent.click(screen.getByTestId("booking-catalog-tab-professionals"));
    await userEvent.selectOptions(screen.getByTestId("booking-pro-copy-7"), "8");
    expect([...latest.pros[7].serviceIds].sort()).toEqual([1, 3]); // 2 is not offered
  });

  it("stops offering a service to every professional when it is turned off", async () => {
    renderSection(small, { services: [1, 3], pros: { 7: { bookable: true, serviceIds: [1, 3] } } });
    await userEvent.click(screen.getByTestId("booking-service-1"));
    expect(latest.services).toEqual([3]);
    expect(latest.pros[7].serviceIds).toEqual([3]);
  });

  it("on a phone the list leads to the detail and a back button returns to the list", async () => {
    renderSection(small, { services: [1] });
    await userEvent.click(screen.getByTestId("booking-catalog-tab-professionals"));
    await userEvent.click(screen.getByTestId("booking-pro-open-8"));
    expect(screen.getByTestId("booking-pro-detail-8")).toBeTruthy();
    expect(screen.getByTestId("booking-pro-detail-8").className).not.toContain("hidden xl:flex");
    await userEvent.click(screen.getByTestId("booking-pro-back"));
    expect(screen.getByTestId("booking-pro-detail-8").className).toContain("hidden xl:flex");
  });
});

describe("bookingCatalogGroups", () => {
  it("sorts the categories alphabetically ignoring accents, then no category, and «Tratamientos» last", () => {
    const groups = groupByCategory([
      service(1, "a", "Tratamientos"),
      service(2, "b", " "),
      service(3, "c", "Uñas"),
      service(4, "d", "barbería"),
      service(5, "e", "Pelo"),
      service(6, "f", "Tratamientos"),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["barbería", "Pelo", "Uñas", "", "Tratamientos"]);
    expect(groups[4].services.map((s) => s.id)).toEqual([1, 6]);
    expect(groups[3].name).toBeNull();
    expect(isLastGroup(groups[4])).toBe(true);
    expect(isLastGroup(groups[3])).toBe(false);
  });

  it("matches ignoring accents and case", () => {
    expect(matchesText("Tintura de raíz", "RAIZ")).toBe(true);
    expect(matchesText("Manicúra", "manicura")).toBe(true);
    expect(matchesText("Corte", "tinte")).toBe(false);
  });
});
