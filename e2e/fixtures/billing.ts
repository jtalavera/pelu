import { expect, type Page } from "@playwright/test";

/**
 * Billing redesign: Facturación is one home screen (status chip, today's total, "New invoice")
 * plus two screens reached from it — the new-invoice flow and the history.
 *
 * Returns to the home screen from whichever billing screen is showing. A no-op when already home.
 */
export async function goToBillingHome(page: Page) {
  const back = page
    .getByTestId("billing-history-back")
    .or(page.getByTestId("billing-invoice-back"))
    .or(page.getByTestId("billing-success-back"))
    .filter({ visible: true });
  if ((await back.count()) > 0) await back.first().click();
  await expect(page.getByTestId("billing-cash-chip")).toBeVisible({ timeout: 30_000 });
}

/**
 * Opens the history (invoices view). From the home it expands "Today's invoices" when needed and
 * follows "View full history"; from any other billing screen it goes through the home first.
 */
export async function goToInvoiceHistory(page: Page) {
  if (!(await page.getByTestId("billing-history-back").isVisible())) {
    await goToBillingHome(page);
    const toggle = page.getByTestId("billing-today-toggle");
    if ((await toggle.count()) > 0 && (await toggle.getAttribute("aria-expanded")) === "false") {
      await toggle.click();
    }
    await page.getByTestId("billing-view-history").click();
  }
  const view = page.getByTestId("billing-history-view-invoices");
  if ((await view.getAttribute("aria-pressed")) !== "true") await view.click();
  await expect(view).toHaveAttribute("aria-pressed", "true");
}

/** Opens the cash-session history view (the "Cash sessions" side of the history screen). */
export async function goToCashHistory(page: Page) {
  if (!(await page.getByTestId("billing-history-back").isVisible())) {
    await goToBillingHome(page);
    await page.getByTestId("billing-cash-chip").click();
    await page.getByTestId("billing-view-cash-history").click();
  }
  const view = page.getByTestId("billing-history-view-cash");
  if ((await view.getAttribute("aria-pressed")) !== "true") await view.click();
  await expect(view).toHaveAttribute("aria-pressed", "true");
}

/** Applies a text search in the invoice history (typing + Enter, like the app's other searches). */
export async function searchInvoiceHistory(page: Page, query: string) {
  const input = page.locator("#invoice-history-text-filter");
  await input.fill(query);
  await input.press("Enter");
}

/** Opens the cash-register panel behind the status chip (movements, closing, cash history). */
export async function openCashPanel(page: Page) {
  await goToBillingHome(page);
  await page.getByTestId("billing-cash-chip").click();
  await expect(page.getByTestId("billing-cash-panel")).toBeVisible();
}

/**
 * Chooses the payment method of a payment row. A single payment uses the method buttons; once the
 * payment is split (rows with a select) the select of that row is used instead.
 */
export async function choosePaymentMethod(page: Page, method: string, idx = 0) {
  const select = page.locator(`select#pay-method-${idx}`);
  if (await select.count()) {
    await select.selectOption(method);
    return;
  }
  await page.locator(`#pay-method-${method}`).click();
}

/**
 * Makes the amount of the payment rows visible. A single payment pays the whole total and has no
 * amount input; the inputs appear once the payment is split ("Split payment").
 */
export async function showPaymentAmounts(page: Page) {
  if ((await page.locator("#pay-amount-0").count()) === 0) {
    await page.getByTestId("billing-split-payment").click();
  }
  await expect(page.locator("#pay-amount-0")).toBeVisible();
}

/** Types an amount in the first payment row (partial payments, amounts differing from the total). */
export async function fillPaymentAmount(page: Page, amount: string) {
  await showPaymentAmounts(page);
  await page.locator("#pay-amount-0").fill(amount);
}

/** Splits the payment (if it is not yet) and adds one more payment row. */
export async function addPaymentMethodRow(page: Page) {
  const add = page.getByRole("button", { name: "Add payment method" });
  if (!(await add.isVisible())) await page.getByTestId("billing-split-payment").click();
  await add.click();
}

/** Opens the "More options" section of the new-invoice screen (the global discount; tips and professionals are always visible). */
export async function openMoreOptions(page: Page) {
  const more = page.getByTestId("billing-more-options");
  if ((await more.getAttribute("open")) === null) await more.locator("summary").click();
  await expect(more).toHaveAttribute("open", "");
}

/**
 * Makes sure a cash register is open: opens one with 50.000 when none is. Leaves the page on the
 * billing home.
 */
export async function ensureCashSessionOpen(page: Page) {
  await page.goto("/app/billing");
  await goToBillingHome(page).catch(() => undefined);
  const openBtn = page.getByRole("button", { name: "Open cash register" });
  if (await openBtn.isVisible()) {
    await page.getByLabel("Initial cash amount").fill("50000");
    await openBtn.click();
    await expect(page.getByTestId("billing-cash-chip")).toHaveText(/Cash register is open/, {
      timeout: 30_000,
    });
  }
  await expect(page.getByTestId("billing-cash-chip")).toBeVisible();
}

/**
 * Billing redesign: the invoice detail is one view. Its secondary actions live behind the "⋯" menu
 * (void, cancel in SIFEN, revalidate, identify client, assign professionals, sample KuDE,
 * technical detail) and "Share" is its own button.
 *
 * Opens the "⋯" menu of the open invoice detail and picks the item with this test id.
 */
export async function clickInvoiceMenuItem(page: Page, testId: string) {
  const dialog = page.getByRole("dialog").last();
  await dialog.getByTestId("invoice-more-actions-button").click();
  // The menu is a floating panel in a portal, outside the dialog.
  await page.getByTestId(testId).click();
}

/**
 * Opens one panel of the invoice detail: "share" (KuDE by email / WhatsApp, its own button), or one
 * of the options behind "⋯": "tech" (technical detail: SIFEN status, control number, history),
 * "revalidate", "cancel", "identify" or "void". Only one panel is open at a time — opening one
 * replaces the previous one — and picking the open one again closes it, so this does nothing when
 * the panel is already showing.
 */
export type InvoicePanel = "share" | "tech" | "revalidate" | "cancel" | "identify" | "void";

const PANEL_MENU_ITEM: Record<Exclude<InvoicePanel, "share">, string> = {
  tech: "invoice-menu-technical-detail",
  revalidate: "invoice-menu-revalidate",
  cancel: "invoice-menu-cancel-sifen",
  identify: "invoice-menu-identify",
  void: "invoice-menu-void",
};

export async function openInvoicePanel(page: Page, panel: InvoicePanel) {
  const dialog = page.getByRole("dialog").last();
  await expect(dialog.getByTestId("invoice-detail-view")).toBeVisible();
  const frame = dialog.getByTestId(`invoice-panel-${panel}`);
  if (await frame.isVisible()) return;
  // HU-120: a panel is a sheet over the dialog; another one still open would cover the buttons.
  const scrim = dialog.getByTestId("invoice-panel-scrim");
  if (await scrim.isVisible()) await scrim.click({ position: { x: 5, y: 5 } });
  if (panel === "share") {
    await dialog.getByTestId("invoice-share-button").click();
  } else {
    await dialog.getByTestId("invoice-more-actions-button").click();
    // The menu is a floating panel in a portal, outside the dialog.
    await page.getByTestId(PANEL_MENU_ITEM[panel]).click();
  }
  await expect(frame).toBeVisible();
}

/** Closes the open panel of the invoice detail through its ✕ button. */
export async function closeInvoicePanel(page: Page, panel: InvoicePanel) {
  const dialog = page.getByRole("dialog").last();
  await dialog.getByTestId(`invoice-panel-close-${panel}`).click();
  await expect(dialog.getByTestId(`invoice-panel-${panel}`)).toHaveCount(0);
}

/** Opens the technical detail (the SIFEN status lives there). Kept for the SIFEN specs. */
export async function openInvoiceSifenTab(page: Page) {
  await openInvoicePanel(page, "tech");
  const dialog = page.getByRole("dialog").last();
  await expect(dialog.getByTestId("sifen-tab-status")).toBeVisible();
}

/**
 * The invoice detail has a single view: this checks it is the one showing and, HU-120, closes the
 * panel sheet that may still be over it (the sheet's scrim would block the detail's own buttons).
 */
export async function openInvoiceMainTab(page: Page) {
  await expect(page.getByTestId("invoice-detail-view")).toBeVisible();
  const scrim = page.getByRole("dialog").last().getByTestId("invoice-panel-scrim");
  if (await scrim.isVisible()) {
    await scrim.click({ position: { x: 5, y: 5 } });
    await expect(scrim).toHaveCount(0);
  }
}

/** Opens the per-service «Item discount» section of a line of the new invoice (the professional is always visible). */
export async function openLineMoreOptions(page: Page, idx: number) {
  const toggle = page.getByTestId(`billing-line-more-${idx}`);
  // The page header and the bottom total bar are sticky: centre the toggle so neither covers it.
  await toggle.evaluate((el) => el.scrollIntoView({ block: "center" }));
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(page.locator(`#line-disc-toggle-${idx}`)).toBeVisible();
}

/** Picks the professional of an invoice line by typing in the searchable combobox (always visible on the line). */
export async function pickInvoiceLineProfessional(page: Page, idx: number, fullName: string) {
  const input = page.locator(`#line-professional-${idx}`);
  await input.click();
  await input.fill(fullName);
  await page
    .locator(`#line-professional-${idx}-listbox`)
    .getByRole("button", { name: fullName, exact: false })
    .first()
    .click();
  await expect(input).toHaveValue(fullName);
}

/** The thousands-separated form of a RUC / cédula shown in the invoice form ("80000005-6" → "80.000.005-6"). */
export function withThousands(documentNumber: string): string {
  const [body, check] = documentNumber.split("-");
  const grouped = body.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return check === undefined ? grouped : `${grouped}-${check}`;
}
