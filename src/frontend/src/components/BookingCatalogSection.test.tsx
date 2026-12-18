import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { ThemeProvider } from "@design-system";
import i18n from "../i18n";
import type { BookingCatalog } from "../api/bookingSettings";
import { BookingCatalogSection, catalogToDraft, type CatalogDraft } from "./BookingCatalogSection";
import { groupByCategory, groupSlug, matchesText } from "./bookingCatalogGroups";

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

/** «Tratamientos» comes first in the server's list, and must still end up last. */
const withTreatments: BookingCatalog = {
  services: [
    service(20, "Botox capilar", "Tratamientos"),
    service(21, "Keratina", "Tratamientos"),
    service(1, "Corte", "Pelo"),
    service(3, "Manicura", "Uñas"),
    service(4, "Cejas", null),
    service(5, "Barba", "Barbería"),
  ],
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

const slugs = () => screen.getAllByTestId(/^booking-cat-tile-/).map((el) => el.getAttribute("data-testid")!.replace("booking-cat-tile-", ""));
const goTo = (n: number) => userEvent.click(screen.getByTestId(`booking-catalog-step-${n}`));

describe("BookingCatalogSection (HU-89)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });
  afterEach(() => cleanup());

  it("step 1 lists a tile per category, alphabetical, with «Tratamientos» always last", () => {
    renderSection(withTreatments);
    expect(slugs()).toEqual(["Barbería", "Pelo", "Uñas", "none", "Tratamientos"]);
    expect(screen.getByTestId("booking-catalog-step-1").getAttribute("aria-current")).toBe("step");
    expect(screen.getByTestId("booking-cat-tile-Tratamientos").textContent).toContain("2 services");
    expect(screen.getByTestId("booking-cat-tile-Barbería").textContent).toContain("1 service");
  });

  it("the switch of a tile offers (or stops offering) the whole category, and the status and summary follow", async () => {
    renderSection(small);
    expect(screen.getByTestId("booking-cat-status-Pelo").textContent).toBe("Not offered");
    expect(screen.queryByTestId("booking-cat-adjust-Pelo")).toBeNull();

    await userEvent.click(screen.getByTestId("booking-cat-switch-Pelo"));
    expect([...latest.services].sort()).toEqual([1, 2]);
    expect(screen.getByTestId("booking-cat-status-Pelo").textContent).toBe("All offered");
    expect(screen.getByTestId("booking-cat-tile-Pelo").getAttribute("data-state")).toBe("all");
    expect(screen.getByTestId("booking-categories-summary").textContent).toBe("2 services offered in 1 categories");

    await userEvent.click(screen.getByTestId("booking-cat-switch-Pelo"));
    expect(latest.services).toEqual([]);
    expect(screen.getByTestId("booking-cat-tile-Pelo").getAttribute("data-state")).toBe("none");
  });

  it("shows «some offered» for a category offered in part, and «All / None» work on every category", async () => {
    renderSection(small, { services: [1] });
    expect(screen.getByTestId("booking-cat-status-Pelo").textContent).toBe("1 of 2 · some offered");
    expect(screen.getByTestId("booking-cat-tile-Pelo").getAttribute("data-state")).toBe("some");

    await userEvent.click(screen.getByTestId("booking-categories-all"));
    expect([...latest.services].sort()).toEqual([1, 2, 3, 4]);
    await userEvent.click(screen.getByTestId("booking-categories-none"));
    expect(latest.services).toEqual([]);
  });

  it("«Adjust» opens step 2 with that category open, and only the categories that are on are listed", async () => {
    renderSection(small, { services: [1, 2, 3] });
    await userEvent.click(screen.getByTestId("booking-cat-adjust-Pelo"));
    expect(screen.getByTestId("booking-catalog-step-2").getAttribute("aria-current")).toBe("step");
    expect(screen.getAllByTestId("booking-category")).toHaveLength(2); // Pelo and Uñas; «none» is off
    expect(screen.getByTestId("booking-category-toggle-Pelo").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("booking-category-toggle-Uñas").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("booking-service-1")).toBeTruthy();
  });

  it("step 2 opens by itself the categories offered only in part", async () => {
    renderSection(small, { services: [1, 3] });
    await userEvent.click(screen.getByTestId("booking-step-next"));
    expect(screen.getByTestId("booking-category-toggle-Pelo").getAttribute("aria-expanded")).toBe("true"); // 1 of 2
    expect(screen.getByTestId("booking-category-toggle-Uñas").getAttribute("aria-expanded")).toBe("false"); // complete
    expect(screen.getByTestId("booking-category-count-Pelo").textContent).toContain("1 of 2 offered");
  });

  it("step 2 folds and unfolds a category, and unticking the last service does not make the category vanish", async () => {
    renderSection(small, { services: [3] });
    await userEvent.click(screen.getByTestId("booking-step-next"));
    await userEvent.click(screen.getByTestId("booking-category-toggle-Uñas"));
    expect(screen.getByTestId("booking-service-3")).toBeTruthy();
    await userEvent.click(screen.getByTestId("booking-service-3"));
    expect(latest.services).toEqual([]);
    expect(screen.getByTestId("booking-category-toggle-Uñas")).toBeTruthy();
    await userEvent.click(screen.getByTestId("booking-category-toggle-Uñas"));
    expect(screen.queryByTestId("booking-service-3")).toBeNull();
  });

  it("step 2: «All» and «None» work per category and for what the search shows", async () => {
    renderSection(small, { services: [1] });
    await userEvent.click(screen.getByTestId("booking-step-next"));
    await userEvent.click(screen.getByTestId("booking-category-Pelo-all"));
    expect([...latest.services].sort()).toEqual([1, 2]);
    await userEvent.click(screen.getByTestId("booking-category-Pelo-none"));
    expect(latest.services).toEqual([]);

    await userEvent.type(screen.getByTestId("booking-services-search"), "RAIZ");
    expect(screen.getByTestId("booking-service-2")).toBeTruthy();
    expect(screen.queryByTestId("booking-service-1")).toBeNull();
    await userEvent.click(screen.getByTestId("booking-services-all"));
    expect(latest.services).toEqual([2]); // only what the search shows
    await userEvent.clear(screen.getByTestId("booking-services-search"));
    await userEvent.type(screen.getByTestId("booking-services-search"), "zzz");
    expect(screen.getByTestId("booking-services-empty").textContent).toContain("Nothing matches the search.");
  });

  it("step 2 with nothing on explains it and goes back to the categories", async () => {
    renderSection(small);
    await goTo(2);
    expect(screen.getByTestId("booking-services-empty-step").textContent).toContain("You have not picked any category yet.");
    await userEvent.click(screen.getByTestId("booking-step-back"));
    expect(screen.getByTestId("booking-catalog-step-1").getAttribute("aria-current")).toBe("step");
  });

  it("the stepper, «Next» and «Back» move between the three steps", async () => {
    renderSection(small, { services: [1, 3] });
    await userEvent.click(screen.getByTestId("booking-step-next"));
    expect(screen.getByTestId("booking-services-section")).toBeTruthy();
    await userEvent.click(screen.getByTestId("booking-step-next"));
    expect(screen.getByTestId("booking-professionals-section")).toBeTruthy();
    expect(screen.getByTestId("booking-catalog-step-3").getAttribute("aria-current")).toBe("step");
    await userEvent.click(screen.getByTestId("booking-step-back"));
    expect(screen.getByTestId("booking-services-section")).toBeTruthy();
    await goTo(1);
    expect(screen.getByTestId("booking-categories-section")).toBeTruthy();
  });

  it("step 3 lists the professionals with what each does and warns about the one with no working hours", async () => {
    renderSection(small, { services: [1, 3], pros: { 7: { bookable: true, serviceIds: [1] } } });
    await goTo(3);
    expect(screen.getByTestId("booking-pro-count-7").textContent).toContain("Does 1 of 2 services");
    expect(screen.getByTestId("booking-pro-count-8").textContent).toContain("Does 0 of 2 services");
    expect(screen.queryByTestId("booking-pro-no-schedule-7")).toBeNull();
    expect(screen.getByTestId("booking-pro-no-schedule-8").textContent).toContain("No schedule");

    await userEvent.type(screen.getByTestId("booking-professionals-search"), "be");
    expect(screen.queryByTestId("booking-pro-7")).toBeNull();
    expect(screen.getByTestId("booking-pro-8")).toBeTruthy();
  });

  it("step 3: a chip gives a professional a whole category or takes it away, and shows when it is only in part", async () => {
    renderSection(small, { services: [1, 2, 3], pros: { 7: { bookable: true, serviceIds: [1] } } });
    await goTo(3);
    expect(screen.getByTestId("booking-pro-cat-7-Pelo").getAttribute("data-state")).toBe("some");
    expect(screen.getByTestId("booking-pro-cat-7-Pelo").textContent).toContain("1/2");
    expect(screen.getByTestId("booking-pro-cat-7-Uñas").getAttribute("data-state")).toBe("none");

    await userEvent.click(screen.getByTestId("booking-pro-cat-7-Pelo"));
    expect([...latest.pros[7].serviceIds].sort()).toEqual([1, 2]);
    expect(screen.getByTestId("booking-pro-cat-7-Pelo").getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByTestId("booking-pro-cat-7-Uñas"));
    expect([...latest.pros[7].serviceIds].sort()).toEqual([1, 2, 3]);
    await userEvent.click(screen.getByTestId("booking-pro-cat-7-Pelo"));
    expect(latest.pros[7].serviceIds).toEqual([3]);
  });

  it("step 3: «All» and «None» for a professional, and «Adjust» opens her services one by one", async () => {
    renderSection(small, { services: [1, 3], pros: { 7: { bookable: true, serviceIds: [1] } } });
    await goTo(3);
    await userEvent.click(screen.getByTestId("booking-pro-all-7"));
    expect([...latest.pros[7].serviceIds].sort()).toEqual([1, 3]);
    await userEvent.click(screen.getByTestId("booking-pro-none-7"));
    expect(latest.pros[7].serviceIds).toEqual([]);

    await userEvent.click(screen.getByTestId("booking-pro-open-7"));
    const detail = screen.getByTestId("booking-pro-detail-7");
    expect(within(detail).getAllByTestId("booking-pro-group")).toHaveLength(2);
    expect(screen.queryByTestId("booking-pro-service-7-2")).toBeNull(); // not offered
    await userEvent.click(screen.getByTestId("booking-pro-service-7-3"));
    expect(latest.pros[7].serviceIds).toEqual([3]);
    expect(screen.getByTestId("booking-pro-hidden-note").textContent).toContain("2 services are not offered online");
    await userEvent.click(screen.getByTestId("booking-pro-open-7"));
    expect(screen.queryByTestId("booking-pro-detail-7")).toBeNull();
  });

  it("step 3 explains how to turn a professional on, and where to go when no service is offered", async () => {
    renderSection(small);
    await goTo(3);
    expect(screen.getByTestId("booking-pro-not-bookable-7").textContent).toContain("Turn on «Can be chosen online»");
    await userEvent.click(screen.getByTestId("booking-pro-check-7"));
    expect(latest.pros[7].bookable).toBe(true);
    const empty = screen.getByTestId("booking-pro-no-offered");
    await userEvent.click(within(empty).getByRole("button", { name: "Go to «Categories»" }));
    expect(screen.getByTestId("booking-catalog-step-1").getAttribute("aria-current")).toBe("step");
  });

  it("step 3: «Copy from another professional» copies only the services that are offered", async () => {
    renderSection(small, {
      services: [1, 3],
      pros: { 7: { bookable: true, serviceIds: [] }, 8: { bookable: true, serviceIds: [1, 2, 3] } },
    });
    await goTo(3);
    await userEvent.click(screen.getByTestId("booking-pro-open-7"));
    await userEvent.selectOptions(screen.getByTestId("booking-pro-copy-7"), "8");
    expect([...latest.pros[7].serviceIds].sort()).toEqual([1, 3]); // 2 is not offered
  });

  it("stops offering a service to every professional when its category is turned off", async () => {
    renderSection(small, { services: [1, 3], pros: { 7: { bookable: true, serviceIds: [1, 3] } } });
    await userEvent.click(screen.getByTestId("booking-cat-switch-Pelo"));
    expect(latest.services).toEqual([3]);
    expect(latest.pros[7].serviceIds).toEqual([3]);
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
    expect(groupSlug(groups[3])).toBe("none");
  });

  it("matches ignoring accents and case", () => {
    expect(matchesText("Tintura de raíz", "RAIZ")).toBe(true);
    expect(matchesText("Manicúra", "manicura")).toBe(true);
    expect(matchesText("Corte", "tinte")).toBe(false);
  });
});
