import { expect, test, type Locator, type Page } from "@playwright/test";
import { loginAsDemo } from "../fixtures/auth";
import { professionalFormDialog, setSwitchChecked } from "../fixtures/ui";
import { goToCatalog, openProfessionalMoreOptions, openProfessionalPin } from "../fixtures/catalog";

/** Catalog redesign: one Save creates the professional and its default schedule, then closes. */
async function clickSaveAndCloseModal(page: Page, dlg: Locator) {
  await Promise.all([
    page.waitForResponse(
      (r) =>
        /\/api\/professionals\/\d+\/schedules/.test(new URL(r.url()).pathname) &&
        r.request().method() === "PUT",
      { timeout: 30_000 },
    ),
    dlg.getByTestId("prof-save").click(),
  ]);
  await expect(professionalFormDialog(page)).toBeHidden({ timeout: 15_000 });
}

test.describe("HU-22 · Asignar PIN a profesional", () => {
  test("HU-22 · 1 campo PIN visible en el formulario de detalles", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    // HU-101: the field appears when the «En el dispositivo del salón» switch is turned on.
    await openProfessionalMoreOptions(page);
    await expect(dlg.locator("#prof-pin-enabled")).not.toBeChecked();
    await expect(dlg.locator("#prof-pin")).toHaveCount(0);
    await openProfessionalPin(page);
    await expect(dlg.locator("#prof-pin")).toBeVisible();
  });

  test("HU-22 · 7 el campo PIN usa type password (se enmascaran los dígitos)", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await openProfessionalPin(page);
    await expect(dlg.locator("#prof-pin")).toHaveAttribute("type", "password");
  });

  test("HU-22 · 2 PIN no numérico es rechazado en frontend", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(`E2E PIN ${Date.now()}`);
    await openProfessionalPin(page);
    await dlg.locator("#prof-pin").fill("abcd");
    await dlg.getByTestId("prof-save").click();
    await expect(dlg.getByText(/PIN must be between 4 and 7 numeric digits/)).toBeVisible();
  });

  test("HU-22 · 3 PIN con menos de 4 dígitos es rechazado", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(`E2E PIN Short ${Date.now()}`);
    await openProfessionalPin(page);
    await dlg.locator("#prof-pin").fill("123");
    await dlg.getByTestId("prof-save").click();
    await expect(dlg.getByText(/PIN must be between 4 and 7 numeric digits/)).toBeVisible();
  });

  test("HU-22 · 3b PIN con más de 7 dígitos es rechazado", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(`E2E PIN Long ${Date.now()}`);
    await openProfessionalPin(page);
    await dlg.locator("#prof-pin").fill("12345678");
    await dlg.getByTestId("prof-save").click();
    await expect(dlg.getByText(/PIN must be between 4 and 7 numeric digits/)).toBeVisible();
  });

  test("HU-22 · guardado valores PIN 4 dígitos", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");
    const suffix = Date.now();
    const name = `E2E PIN4 ${suffix}`;
    const pin4 = String(suffix).slice(-4);
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(name);
    await openProfessionalPin(page);
    await dlg.locator("#prof-pin").fill(pin4);
    await clickSaveAndCloseModal(page, dlg);
  });

  test("HU-22 · guardado valores PIN 7 dígitos", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");
    const suffix = Date.now();
    const name = `E2E PIN7 ${suffix}`;
    const pin7 = String(suffix).slice(-7);
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(name);
    await openProfessionalPin(page);
    await dlg.locator("#prof-pin").fill(pin7);
    await clickSaveAndCloseModal(page, dlg);
  });

  test("HU-22 · 4 PIN duplicado dentro del mismo tenant es rechazado", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");

    const pin = String(Date.now()).slice(-6);

    const name1 = `E2E DupPin1 ${Date.now()}`;
    await page.getByRole("button", { name: "+ New professional" }).click();
    let dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(name1);
    await openProfessionalPin(page);
    await dlg.locator("#prof-pin").fill(pin);
    await clickSaveAndCloseModal(page, dlg);

    // Names are stored in UPPERCASE (issue #155 AC3), regardless of the case typed here.
    // (Search first: the list is long on a shared demo tenant and the new one may not be on page 1.)
    await page.locator("#professionals-inline-search").fill(name1);
    await expect(page.getByText(name1.toUpperCase(), { exact: true }).first()).toBeVisible();

    const name2 = `E2E DupPin2 ${Date.now()}`;
    await page.getByRole("button", { name: "+ New professional" }).click();
    dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(name2);
    await openProfessionalPin(page);
    await dlg.locator("#prof-pin").fill(pin);
    await dlg.getByTestId("prof-save").click();
    await expect(dlg.getByText(/already assigned/i)).toBeVisible();
    await dlg.getByRole("button", { name: "Cancel" }).click();
  });

  test("HU-22 · 5 PIN es opcional — profesional sin PIN se crea correctamente", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");
    const name = `E2E NoPin ${Date.now()}`;
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(name);
    await clickSaveAndCloseModal(page, dlg);
  });

  test("HU-22 · 8 PIN existente puede eliminarse apagando el interruptor del PIN", async ({ page }) => {
    await loginAsDemo(page);
    await goToCatalog(page, "professionals");
    const name = `E2E ClearPin ${Date.now()}`;

    await page.getByRole("button", { name: "+ New professional" }).click();
    let dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(name);
    await openProfessionalPin(page);
    await dlg.locator("#prof-pin").fill(String(Date.now()).slice(-6));
    await clickSaveAndCloseModal(page, dlg);

    // Names are stored in UPPERCASE (issue #155 AC3), regardless of the case typed here.
    await page.locator("#professionals-inline-search").fill(name);
    await expect(page.getByText(name.toUpperCase(), { exact: true }).first()).toBeVisible();

    const row = page.locator('[data-testid^="prof-row-"]').filter({ hasText: name }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();
    dlg = professionalFormDialog(page);
    await openProfessionalMoreOptions(page);
    // The saved PIN is there (masked) and the switch is on.
    await expect(dlg.locator("#prof-pin-enabled")).toBeChecked();
    await expect(dlg.locator("#prof-pin")).toHaveAttribute("type", "password");
    // Turning it off warns that saving deletes it, and saving deletes it.
    await setSwitchChecked(dlg.locator("#prof-pin-enabled"), false);
    await expect(dlg.getByTestId("prof-pin-off-warning")).toBeVisible();
    await dlg.getByTestId("prof-save").click();
    await expect(page.getByRole("alert").filter({ hasText: "Changes saved successfully." })).toBeVisible();
    await expect(dlg).toHaveCount(0);

    // Reopened from a fresh load (the list refreshes in the background after saving): no PIN any more.
    await goToCatalog(page, "professionals");
    await page.locator("#professionals-inline-search").fill(name);
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();
    dlg = professionalFormDialog(page);
    await openProfessionalMoreOptions(page);
    await expect(dlg.locator("#prof-pin-enabled")).not.toBeChecked();
    await expect(dlg.locator("#prof-pin")).toHaveCount(0);
  });
});
