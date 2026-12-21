import { expect, type Locator, type Page } from "@playwright/test";

/** Appointment create/edit modal (avoids grabbing the nested date-picker dialog, `aria-label="Calendar"`). */
export function bookingAppointmentDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: /^(New appointment|Edit appointment)$/ });
}

/** Professionals form modal (avoid picking confirm dialogs that also expose `role="dialog"`). */
export function professionalFormDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: /^(New professional|Edit professional)$/ });
}

/**
 * Seeds may land slightly outside the default week rendered at `/app/calendar`.
 * Advances "Next week" then walks "Previous week" until the client card appears.
 */
export async function ensureCalendarShowsClientCard(
  page: Page,
  clientNameMatcher: RegExp | string,
  opts?: { maxAheadWeeks?: number; maxBackWeeks?: number },
): Promise<void> {
  await ensureLocatorVisibleByWeekNavigation(
    page,
    () => page.getByRole("button", { name: clientNameMatcher }).first(),
    opts,
  );
}

export async function ensureCalendarShowsAppointmentByTestId(
  page: Page,
  testId: string,
  opts?: { maxAheadWeeks?: number; maxBackWeeks?: number },
): Promise<void> {
  await ensureLocatorVisibleByWeekNavigation(page, () => page.getByTestId(testId).first(), opts);
}

/** Same week sweep for any locator (e.g. a «+N» group card, which has no per-turno test id). */
export async function ensureCalendarShowsLocator(
  page: Page,
  locate: () => Locator,
  opts?: { maxAheadWeeks?: number; maxBackWeeks?: number },
): Promise<void> {
  await ensureLocatorVisibleByWeekNavigation(page, locate, opts);
}

async function ensureLocatorVisibleByWeekNavigation(
  page: Page,
  locate: () => Locator,
  opts?: { maxAheadWeeks?: number; maxBackWeeks?: number },
): Promise<void> {
  const maxAhead = opts?.maxAheadWeeks ?? 8;
  const maxBack = opts?.maxBackWeeks ?? 20;
  const target = () => locate();
  // `isVisible()` is a point-in-time check with no auto-wait, so give React a beat to
  // paint after each navigation/fetch — otherwise the sweep races past the matching week.
  const isNowVisible = (timeout: number) =>
    target()
      .waitFor({ state: "visible", timeout })
      .then(() => true)
      .catch(() => false);
  if (await isNowVisible(500)) return;

  const nextWeek = page.getByRole("button", { name: "Next week", exact: true });
  const prevWeek = page.getByRole("button", { name: "Previous week", exact: true });

  const clickNavAndAwaitGrid = async (btn: Locator): Promise<void> => {
    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "GET" && new URL(r.url()).pathname === "/api/appointments",
        { timeout: 25_000 },
      ),
      btn.click(),
    ]);
  };

  for (let i = 0; i < maxAhead; i++) {
    await clickNavAndAwaitGrid(nextWeek);
    if (await isNowVisible(1_500)) return;
  }
  for (let i = 0; i < maxBack; i++) {
    await clickNavAndAwaitGrid(prevWeek);
    if (await isNowVisible(1_500)) return;
  }

  await target().waitFor({ state: "visible", timeout: 8_000 });
}

/** Local calendar date as `YYYY-MM-DD`, `daysFromToday` days from today in the runner's timezone. */
export function localDatePlusDays(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Picks an option from a `SearchableSelect` (combobox + listbox with the same accessible name).
 * Types `filterText` to narrow options, then clicks the matching row button.
 */
export async function pickSearchableOption(
  page: Page,
  accessibleName: string,
  filterText: string,
  optionNamePattern: RegExp,
): Promise<void> {
  /** `exact` avoids matching e.g. "Filter by professional" when looking for "Professional". */
  const cb = page.getByRole("combobox", { name: accessibleName, exact: true });
  await cb.click();
  await cb.fill("");
  await cb.fill(filterText);
  await page
    .getByRole("listbox", { name: accessibleName, exact: true })
    .getByRole("button", { name: optionNamePattern })
    .first()
    .click();
}

/**
 * Calendar modal: `LocalizedDateInput` parses full ISO only when complete — typing can leave the parent
 * `value` stale until done. Selecting the day button (`aria-label` = ISO date) avoids flakiness and popover focus issues.
 */
export async function fillAppointmentDateIso(dialog: Locator, isoYmd: string): Promise<void> {
  const input = dialog.getByTestId("appointment-date-input");
  await input.click();
  // The date popover renders in a body-level portal (FloatingDropdown), so it is
  // NOT a descendant of the appointment dialog — scope its controls to the page.
  const page = dialog.page();
  const popup = page.getByRole("dialog", { name: "Calendar", exact: true });
  const monthNext = popup.getByRole("button", { name: "Next month" });
  const monthPrev = popup.getByRole("button", { name: "Previous month" });
  const dayBtn = popup.getByRole("button", { name: isoYmd, exact: true });
  // The popup opens on the month of the date the form is prefilled with, which can be before OR after
  // the target (e.g. the agenda was paged forward), so read the visible month off any day's ISO
  // `aria-label` and walk toward the target in the right direction.
  const anyDay = popup.getByRole("button", { name: /^\d{4}-\d{2}-\d{2}$/ }).first();
  const monthIndex = (ymd: string) => Number(ymd.slice(0, 4)) * 12 + Number(ymd.slice(5, 7)) - 1;
  const target = monthIndex(isoYmd);
  for (let i = 0; i < 36; i++) {
    const shown = monthIndex((await anyDay.getAttribute("aria-label")) ?? isoYmd);
    if (shown === target) break;
    await (shown < target ? monthNext : monthPrev).click();
  }
  await dayBtn.click({ timeout: 15_000 });
}

/** Same interaction pattern as calendar `appointment-time-input` (`TimeCombobox`). */
export async function fillTimeComboboxField(locator: Locator, hhMm: string): Promise<void> {
  await locator.focus();
  await locator.evaluate((el) => (el as HTMLInputElement).select());
  const page = locator.page();
  await page.keyboard.press("Backspace");
  await page.keyboard.type(hhMm, { delay: 25 });
  await locator.press("Enter");
}
export async function fillAppointmentTime(dialog: Locator, hhMm: string): Promise<void> {
  const input = dialog.getByTestId("appointment-time-input");
  await input.focus();
  await input.evaluate((el) => (el as HTMLInputElement).select());
  await input.page().keyboard.press("Backspace");
  await input.page().keyboard.type(hhMm, { delay: 25 });
  await input.press("Enter");
}

/**
 * Controlled React inputs: `fill`/`pressSequentially` alone can diverge DOM from React state (masking/formatters).
 * Select-all + `keyboard.type` dispatches trusted input events reliably.
 */
export async function setControlledInputValue(locator: Locator, value: string): Promise<void> {
  await locator.focus();
  await locator.evaluate((el) => (el as HTMLInputElement).select());
  const page = locator.page();
  await page.keyboard.press("Backspace");
  await page.keyboard.type(value, { delay: 25 });
}

// ── Agenda redesign: professional chips and status actions in the appointment detail ───────────

/** Picks a professional chip of the Agenda ("All professionals" for no filter). */
/** Opens the professional menu of the calendar's search field and returns it. */
export async function openProfessionalFilter(page: Page): Promise<Locator> {
  const panel = page.getByTestId("calendar-prof-panel");
  if (!(await panel.isVisible())) await page.getByTestId("calendar-prof-trigger").click();
  await expect(panel).toBeVisible();
  return panel;
}

/** Picks a professional («All» for everyone) in the calendar's professional menu; the menu closes. */
export async function filterAgendaByProfessional(page: Page, name: string | RegExp): Promise<void> {
  const panel = await openProfessionalFilter(page);
  if (name === "All") {
    await panel.getByTestId("calendar-prof-chip-all").click();
  } else {
    await panel.getByRole("button", { name }).first().click();
  }
  await expect(panel).toHaveCount(0);
}

async function openAppointmentActions(page: Page): Promise<void> {
  const more = page.getByTestId("calendar-more-actions");
  if ((await more.getAttribute("aria-expanded")) !== "true") await more.click();
}

/** Detail dialog → "⋯" → "Mark as completed". */
export async function completeAppointmentFromDetail(page: Page): Promise<void> {
  await openAppointmentActions(page);
  await page.getByTestId("calendar-action-complete").click();
}

/** Detail dialog → "⋯" → "Cancel appointment" → reason → confirm. */
export async function cancelAppointmentFromDetail(page: Page, reason?: string): Promise<void> {
  await openAppointmentActions(page);
  await page.getByTestId("calendar-action-cancel").click();
  if (reason) await page.locator("#cancel-reason").fill(reason);
  await page.getByTestId("calendar-cancel-confirm").click();
}

/** Detail dialog → "⋯" → "Edit appointment". */
export async function openEditFromDetail(page: Page): Promise<void> {
  await openAppointmentActions(page);
  await page.getByTestId("calendar-action-edit").click();
}

/**
 * Opens a service record (ficha) from the redesigned list: shows every status, filters by text and
 * clicks the first matching row (which opens the detail dialog).
 */
export async function openFichaByText(page: import("@playwright/test").Page, text: string) {
  await page.goto("/app/service-records");
  await page.getByTestId("service-records-chip-all").click();
  await page.locator("#service-record-history-text-filter").fill(text);
  await page
    .locator('[data-testid^="service-record-row-"]')
    .filter({ hasText: text })
    .first()
    // Top-left of the row (name area): on narrow screens the centre can fall on "Charge".
    .click({ position: { x: 70, y: 12 } });
}

/**
 * Opens the weekly calendar and moves forward (up to 3 weeks) until the appointment with the given
 * id is on the grid. Seeded slots can land in next week (e.g. on Sunday evening) because the helper
 * only guarantees "a future slot", not "inside the week shown on open".
 */
export async function advanceWeekUntilAppointment(
  page: import("@playwright/test").Page,
  appointmentId: number,
) {
  const appt = page.getByTestId(`calendar-appt-${appointmentId}`);
  for (let i = 0; i < 3; i++) {
    // Give the grid a moment to load its appointments before deciding it is not in this week.
    if (await appt.waitFor({ state: "visible", timeout: 4_000 }).then(() => true).catch(() => false)) return;
    await page.getByRole("button", { name: "Next week" }).click();
    await page.waitForTimeout(500);
  }
}

export async function openWeekWithAppointment(
  page: import("@playwright/test").Page,
  appointmentId: number,
) {
  await page.goto("/app/calendar?view=week");
  const appt = page.getByTestId(`calendar-appt-${appointmentId}`);
  for (let i = 0; i < 3; i++) {
    // Give the grid a moment to load its appointments before deciding it is not in this week.
    if (await appt.waitFor({ state: "visible", timeout: 4_000 }).then(() => true).catch(() => false)) return;
    await page.getByRole("button", { name: "Next week" }).click();
    await page.waitForTimeout(500);
  }
}

/** Configuración → SIFEN: the sections are folds (`certificate` | `csc` | `numberVoiding`). Opens one. */
export async function openSifenSection(
  page: import("@playwright/test").Page,
  section: "certificate" | "csc" | "numberVoiding",
) {
  await page.goto("/app/settings/sifen");
  const fold = page.getByTestId(`sifen-fold-${section}`);
  await fold.waitFor({ state: "visible" });
  if ((await fold.getAttribute("aria-expanded")) !== "true") await fold.click();
}

/** Opens one SIFEN fold on the Configuración → SIFEN page that is already loaded. */
export async function unfoldSifen(
  page: import("@playwright/test").Page,
  section: "certificate" | "csc" | "numberVoiding",
) {
  const fold = page.getByTestId(`sifen-fold-${section}`);
  await fold.waitFor({ state: "visible" });
  if ((await fold.getAttribute("aria-expanded")) !== "true") await fold.click();
}

/** Configuración → SIFEN → Voided numbering: opens the manual-voiding dialog; returns its form. */
export async function openManualVoidingForm(page: import("@playwright/test").Page) {
  await page.getByTestId("sifen-number-voiding-manual-open").click();
  const form = page.getByTestId("sifen-number-voiding-manual-form");
  await form.waitFor({ state: "visible" });
  return form;
}

/**
 * HU-84 · Voided numbering: «Submit to SIFEN» on a row opens a dialog that asks for the reason.
 * Opens it from `row` and returns the dialog (reason textarea + `sifen-number-voiding-send-confirm`).
 */
export async function openVoidingSendDialog(
  page: import("@playwright/test").Page,
  row: import("@playwright/test").Locator,
) {
  await row.getByTestId("sifen-number-voiding-submit").click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible" });
  return dialog;
}

/** HU-84 · Opens the row's «⋯» menu (Mark as resolved / Reopen live there). */
export async function openVoidingRowMenu(row: import("@playwright/test").Locator) {
  await row.getByTestId("sifen-number-voiding-more").click();
}

/** HU-84 · Switches the voided-numbers list to a tab (`ACTION` | `APPROVED` | `RESOLVED` | `ALL`). */
export async function selectVoidingTab(
  page: import("@playwright/test").Page,
  tab: "ACTION" | "APPROVED" | "RESOLVED" | "ALL",
) {
  await page.getByTestId(`sifen-number-voiding-tab-${tab}`).click();
  await page.getByTestId(`sifen-number-voiding-tab-${tab}`).and(page.locator('[aria-selected="true"]')).waitFor();
}

/** Configuración → Negocio: opens a fold (`general` | `contact` | `sifen` | `logo`) if closed. */
export async function openBusinessSection(
  page: import("@playwright/test").Page,
  id: "general" | "contact" | "fiscal" | "logo",
) {
  const toggle = page.getByTestId(`business-section-${id}-toggle`);
  await toggle.waitFor({ state: "visible" });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}

/** Configuración → Timbrado: opens the "Add stamp" dialog and waits for its form. */
export async function openAddStampDialog(page: import("@playwright/test").Page) {
  await page.goto("/app/settings/fiscal-stamp");
  await page.getByTestId("fiscal-stamp-add").click();
  await page.getByLabel("Stamp number", { exact: true }).waitFor({ state: "visible" });
}

/** Clicks an item (`/^Edit/`, `/^Activate/`, `/^Deactivate/`, `/^Delete/`) of a stamp row's ⋯ menu. */
export async function stampRowAction(
  page: import("@playwright/test").Page,
  row: import("@playwright/test").Locator,
  action: RegExp,
) {
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await row.getByRole("button", { name: /actions|acciones/i }).click();
  // dispatchEvent: the menu of the last row can open below the page end, out of the viewport.
  await page.getByRole("menuitem", { name: action }).dispatchEvent("click");
}

/** Resumen: opens the folded "Ver más detalle" block (top services, payment methods, weekdays). */
export async function openSummaryMore(page: import("@playwright/test").Page) {
  const toggle = page.getByTestId("summary-more-toggle");
  await toggle.waitFor({ state: "visible" });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.getByTestId("summary-more").waitFor({ state: "visible" });
}

/**
 * Configuración (HU-81): opens one section from the grouped settings list. Every section (Business, Online
 * booking, Time off & closures, Shared devices, Timbrado, Taxes, SIFEN, Audit) is a link in that list, so this is
 * a single click on it (no «More» menu any more).
 */
export async function openSettingsSection(
  page: import("@playwright/test").Page,
  name: RegExp | string,
) {
  await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name }).click();
}

export type BookingSettingsTab = "catalog" | "rules" | "presentation" | "whatsapp" | "share";

/**
 * Configuración → Reservas online shows one topic at a time: «What can be booked» (default), «Rules»,
 * «Presentation and notices», «WhatsApp» (only with the flag) and «Share» (only once the salon has its address).
 * The status and the address above the tabs are always visible; everything else needs its tab open.
 */
export async function openBookingTab(page: Page, tab: BookingSettingsTab): Promise<void> {
  const trigger = page.getByTestId(`booking-tab-${tab}`);
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-selected", "true");
}

/** HU-87: the two sections inside «What can be booked». */
export type BookingCatalogSection = "services" | "professionals";

/** Opens «Services» or «Professionals» inside the «What can be booked» tab and waits until it is showing. */
export async function openCatalogSection(page: Page, section: BookingCatalogSection): Promise<void> {
  const trigger = page.getByTestId(`booking-catalog-tab-${section}`);
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-selected", "true");
}

/** HU-85: sections of the platform «Edit tenant» dialog (a left list; one section is showing at a time). */
export type TenantEditSection = "general" | "users" | "billing" | "booking" | "stock";

/** Opens a section of the «Edit tenant» dialog and waits until its content is showing. */
export async function openTenantEditSection(dialog: Locator, section: TenantEditSection): Promise<void> {
  await dialog.getByTestId(`tenant-edit-tab-${section}`).click();
  await expect(dialog.getByTestId(`tenant-edit-panel-${section}`)).toBeVisible();
}

/**
 * HU-93: the secondary actions of a place in «Share» (bio text, WhatsApp message, download QR, sign) live in
 * the «⋯» menu of its row. Opens that menu and chooses the item (its `data-testid` is the one the row used to have).
 */
export async function chooseShareAction(page: Page, origin: string, itemTestId: string): Promise<void> {
  await page.getByTestId(`booking-share-more-${origin}`).click();
  await page.getByTestId(itemTestId).click();
}

/**
 * Sets a design-system `Switch` (`<input type="checkbox" role="switch">` hidden inside a `<label>`):
 * its track covers the input, so `check()` / `uncheck()` time out; a click on the label works.
 */
export async function setSwitchChecked(input: Locator, on: boolean): Promise<void> {
  if ((await input.isChecked()) !== on) await input.locator("xpath=ancestor::label[1]").click();
  if (on) await expect(input).toBeChecked();
  else await expect(input).not.toBeChecked();
}

/**
 * HU-121: in the invoice detail who received a tip lives in a sheet that rises from the soft chip
 * («+ 10.000 tip ›»). Opens it (and does nothing when it is already open).
 */
export async function showTipsDetail(page: Page): Promise<void> {
  // Registering a tip closes its form and opens the sheet in one step: let that settle first, or
  // the chip would be clicked right before the sheet rises over it.
  await page.getByTestId("invoice-tips-form").waitFor({ state: "detached" });
  const sheet = page.getByTestId("invoice-panel-tips");
  if (!(await sheet.isVisible())) {
    await page.getByTestId("invoice-tips-chip").click();
  }
  await page.getByTestId("invoice-tips-list").waitFor({ state: "visible" });
}

/**
 * Closes the invoice detail with Escape. A sheet that is open over it (the tips' one, which comes
 * back after registering or voiding a tip) takes the first Escape; the detail takes the next.
 */
export async function closeInvoiceDetail(page: Page): Promise<void> {
  const sheet = page.getByTestId("invoice-panel-tips");
  if (await sheet.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  }
  await page.keyboard.press("Escape");
}
