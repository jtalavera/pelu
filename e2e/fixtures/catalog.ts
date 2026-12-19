import { expect, type Locator, type Page } from "@playwright/test";
import { setSwitchChecked } from "./ui";

/** Catalog redesign: Servicios, Productos and Profesionales are views of one screen. */
export type CatalogView = "services" | "products" | "professionals";

export async function goToCatalog(page: Page, view: CatalogView = "services"): Promise<void> {
  await page.goto(`/app/catalog?view=${view}`);
  await expect(page.getByTestId(`catalog-view-${view}`)).toHaveAttribute("aria-selected", "true", {
    timeout: 20_000,
  });
}

/** Opens a "⋯" menu item of Servicios/Productos: `price-list` or `categories`. */
export async function openCatalogMenuItem(page: Page, item: "price-list" | "categories"): Promise<void> {
  await page.getByTestId("catalog-more-trigger").click();
  await page.getByTestId(`catalog-more-item-${item}`).click();
}

/** "Administrar categorías": the categories dialog (create, edit, activate / deactivate). */
export async function openCategoriesDialog(page: Page): Promise<Locator> {
  await openCatalogMenuItem(page, "categories");
  const dialog = page.getByTestId("catalog-categories-dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Opens the "Más opciones" section of the item form (tax, SKU); no-op when already open. */
export async function openItemMoreOptions(page: Page): Promise<void> {
  const toggle = page.getByTestId("svc-more-options-toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

/** Opens the «Acceso» tab of the professional form (PIN switch, email and own sign-in switch); no-op when already there. */
export async function openProfessionalMoreOptions(page: Page): Promise<void> {
  const tab = page.getByTestId("prof-tab-access");
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/**
 * Opens the «Acceso» tab and turns the «En el dispositivo del salón» (PIN) switch on, so `#prof-pin`
 * is there to type in; no-op for what is already open / on (HU-101).
 */
export async function openProfessionalPin(page: Page): Promise<void> {
  await openProfessionalMoreOptions(page);
  const pinSwitch = page.getByRole("dialog").locator("#prof-pin-enabled");
  if (!(await pinSwitch.isChecked())) await setSwitchChecked(pinSwitch, true);
  await expect(page.getByRole("dialog").locator("#prof-pin")).toBeVisible();
}

/** Opens the «Horario y descanso» tab of the professional form (day rows and daily break); no-op when already there. */
export async function openProfessionalSchedule(page: Page): Promise<void> {
  const tab = page.getByTestId("prof-tab-schedule");
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** Row switch of a service / product (`svc-switch-<id>`) or professional (`prof-switch-<id>`). */
export function catalogSwitch(page: Page, kind: "svc" | "prof", id: number | string): Locator {
  return page.getByTestId(`${kind}-switch-${id}`);
}

/** Closes the "Administrar categorías" dialog (Escape, as the user would). */
export async function closeCategoriesDialog(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("catalog-categories-dialog")).toBeHidden();
}

/**
 * Clicks the row switch of a catalog row. The real checkbox is visually hidden (sr-only), so the
 * click goes to the wrapping label — which is what a user's click hits.
 */
export async function toggleRowSwitch(row: Locator): Promise<void> {
  await row.locator("label").click();
}
