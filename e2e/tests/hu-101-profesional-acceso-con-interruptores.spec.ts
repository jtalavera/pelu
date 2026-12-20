import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { apiGetJson, apiPostJson, loginAsDemoApi } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { openProfessionalMoreOptions } from "../fixtures/catalog";
import { professionalFormDialog, setSwitchChecked } from "../fixtures/ui";

// HU-101 · Acceso de la profesional: dos formas de ingresar, cada una con su interruptor
//
//  1  dos tarjetas con ícono, título, interruptor y descripción
//  2  el PIN se prende y se apaga; sin PIN no hay campo
//  3  PIN guardado: interruptor prendido, campo enmascarado y se mantiene al guardar
//  4  apagar el PIN avisa y al guardar lo borra
//  5  PIN prendido y vacío: error con ejemplo y no guarda
//  6  acceso propio: email dentro de la tarjeta, interruptor bloqueado sin email y estado de la invitación (HU-103: una fila «Estado»)
//  7  la foto está en «Datos», no en «Acceso»
//  8  celular: sin scroll horizontal, interruptor en la línea del título; tema oscuro legible

const SUFFIX = `${Date.now() % 100000}`;
type Pro = { id: number; fullName: string; hasPinSet: boolean };

test.describe("HU-101 · Acceso con interruptores", () => {
  let token: string;
  let n = 0;

  test.beforeAll(async ({ request }) => {
    token = await loginAsDemoApi(request);
  });

  async function newPro(request: APIRequestContext, extra: Record<string, unknown> = {}) {
    const name = `E2E Acceso ${SUFFIX} ${++n}`;
    const created = await apiPostJson<{ id: number; fullName: string }>(request, token, "/api/professionals", {
      fullName: name,
      phone: null,
      email: null,
      photoDataUrl: null,
      ...extra,
    });
    return { id: created.id, name: created.fullName };
  }

  async function savedPro(request: APIRequestContext, id: number): Promise<Pro> {
    const all = await apiGetJson<Pro[]>(request, token, "/api/professionals");
    return all.find((p) => p.id === id)!;
  }

  async function openEdit(page: Page, proId: number, name: string) {
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    await page.locator("#professionals-inline-search").fill(name);
    await page.getByTestId(`prof-row-${proId}`).click();
    const dlg = professionalFormDialog(page);
    await expect(dlg).toBeVisible();
    await openProfessionalMoreOptions(page);
    return dlg;
  }

  test("AC1: dos tarjetas, cada una con ícono, título, interruptor y descripción", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(dlg.getByTestId("prof-access-lead")).toContainText("two ways to sign in");

    const pinCard = dlg.getByTestId("prof-pin-card");
    await expect(pinCard.getByRole("heading", { name: "On the salon's device" })).toBeVisible();
    await expect(pinCard).toContainText("With a PIN, on the reception tablet or computer");
    await expect(pinCard.getByRole("switch")).toBeAttached();
    await expect(pinCard.locator("svg").first()).toBeVisible();

    const accCard = dlg.getByTestId("prof-access-card");
    await expect(accCard.getByRole("heading", { name: "From her own phone or computer" })).toBeVisible();
    await expect(accCard).toContainText("With her email and password");
    await expect(accCard.getByRole("switch")).toBeAttached();
    await expect(accCard.locator("svg").first()).toBeVisible();
  });

  test("AC2: el PIN se prende y se apaga; sin PIN no hay campo", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    const sw = dlg.locator("#prof-pin-enabled");
    await expect(sw).not.toBeChecked();
    await expect(dlg.locator("#prof-pin")).toHaveCount(0);
    await expect(dlg.getByTestId("prof-pin-card")).toHaveAttribute("data-on", "false");

    await setSwitchChecked(sw, true);
    await expect(dlg.locator("#prof-pin")).toBeVisible();
    await expect(dlg.locator("#prof-pin")).toHaveAttribute("type", "password");
    await expect(dlg.getByTestId("prof-pin-card")).toHaveAttribute("data-on", "true");

    await setSwitchChecked(sw, false);
    await expect(dlg.locator("#prof-pin")).toHaveCount(0);
  });

  test("AC3: con PIN guardado el interruptor está prendido, el campo enmascarado y guardar sin tocar lo mantiene", async ({ page, request }) => {
    const pin = String(Date.now()).slice(-6);
    const pro = await newPro(request, { pin });
    expect((await savedPro(request, pro.id)).hasPinSet).toBe(true);

    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(dlg.locator("#prof-pin-enabled")).toBeChecked();
    await expect(dlg.locator("#prof-pin")).toHaveAttribute("placeholder", "••••••");
    await expect(dlg.locator("#prof-pin")).toHaveValue("");
    await dlg.getByTestId("prof-save").click();
    await expect(page.getByRole("alert").filter({ hasText: "Changes saved successfully." })).toBeVisible();
    expect((await savedPro(request, pro.id)).hasPinSet).toBe(true);
  });

  test("AC4: apagar el PIN avisa que se borra y al guardar la profesional queda sin PIN", async ({ page, request }) => {
    const pro = await newPro(request, { pin: String(Date.now()).slice(-6) });
    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(dlg.getByTestId("prof-pin-off-warning")).toHaveCount(0);
    await setSwitchChecked(dlg.locator("#prof-pin-enabled"), false);
    await expect(dlg.getByTestId("prof-pin-off-warning")).toContainText("Saving deletes the PIN");
    await dlg.getByTestId("prof-save").click();
    await expect(page.getByRole("alert").filter({ hasText: "Changes saved successfully." })).toBeVisible();
    expect((await savedPro(request, pro.id)).hasPinSet).toBe(false);

    const dlg2 = await openEdit(page, pro.id, pro.name);
    await expect(dlg2.locator("#prof-pin-enabled")).not.toBeChecked();
    await expect(dlg2.getByTestId("prof-pin-off-warning")).toHaveCount(0);
  });

  test("AC5: PIN prendido y vacío no guarda y el error trae un ejemplo", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await setSwitchChecked(dlg.locator("#prof-pin-enabled"), true);
    await dlg.getByTestId("prof-save").click();
    await expect(dlg.locator("#prof-pin-err")).toContainText("Enter a PIN of 4 to 7 digits, e.g. 4821");
    await expect(dlg.locator("#prof-pin")).toHaveAttribute("aria-invalid", "true");
    await expect(dlg).toBeVisible();
    expect((await savedPro(request, pro.id)).hasPinSet).toBe(false);
  });

  test("AC6: acceso propio con el email dentro de la tarjeta, interruptor bloqueado sin email y avance de la invitación", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    const card = dlg.getByTestId("prof-access-card");
    await expect(card.locator("#prof-email")).toBeVisible();
    await expect(card.locator("#prof-system-access")).toBeDisabled();
    await expect(card.getByText(/to enable system access/i)).toBeVisible();
    await expect(card.getByTestId("prof-access-status-text")).toHaveText("No access");
    await expect(card.getByTestId("prof-access-status")).toHaveAttribute("data-step", "-1");

    await card.locator("#prof-email").fill(`i101.${SUFFIX}.${n}@example.com`);
    await expect(card.locator("#prof-system-access")).toBeEnabled();
    await setSwitchChecked(card.locator("#prof-system-access"), true);
    await expect(card.getByTestId("prof-access-status")).toHaveAttribute("data-status", "PENDING_SAVE");
    await dlg.getByTestId("prof-save").click();
    await expect(page.getByRole("alert").filter({ hasText: "Changes saved successfully." })).toBeVisible();

    // Reopened with the invitation sent: step 2 of 3 and the resend button.
    const dlg2 = await openEdit(page, pro.id, pro.name);
    const status = dlg2.getByTestId("prof-access-status");
    await expect(status).toHaveAttribute("data-step", "1");
    await expect(status.getByTestId("prof-access-status-text")).toContainText("Invitation sent");
    await expect(dlg2.getByTestId("prof-access-resend")).toBeVisible();
  });

  test("AC7: la foto está en «Details» y ya no en «Access»", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(dlg.locator("#prof-photo-file")).toHaveCount(0);
    await dlg.getByTestId("prof-tab-data").click();
    await expect(dlg.locator("#prof-photo-file")).toBeAttached();
    await expect(dlg.locator("button", { hasText: /choose image/i })).toBeVisible();
  });

  test("AC8: en el celular no hay scroll horizontal, el interruptor va en la línea del título y en tema oscuro se lee", async ({ page, request }) => {
    const pro = await newPro(request, { pin: String(Date.now()).slice(-6) });
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await page.setViewportSize({ width: 390, height: 800 });
    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    for (const [card, sw] of [
      ["prof-pin-card", "#prof-pin-enabled"],
      ["prof-access-card", "#prof-system-access"],
    ] as const) {
      const c = dlg.getByTestId(card);
      const title = (await c.getByRole("heading").boundingBox())!;
      const toggle = (await c.locator(sw).boundingBox())!;
      const desc = (await c.locator("p").first().boundingBox())!;
      // HU-103: the header is icon | title + description | switch, so the switch sits beside the title block.
      expect(toggle.y + toggle.height / 2, `${card}: interruptor en el encabezado, al lado del título`).toBeGreaterThan(title.y);
      expect(toggle.y + toggle.height / 2, `${card}: interruptor en el encabezado, al lado del título`).toBeLessThan(desc.y + desc.height);
      expect(toggle.x, `${card}: el interruptor queda a la derecha del título`).toBeGreaterThan(title.x + title.width - 1);
      expect(desc.y, `${card}: la descripción va debajo del título`).toBeGreaterThan(title.y + title.height - 1);
      const color = await c.getByRole("heading").evaluate((el) => getComputedStyle(el).color);
      const [r, g, b] = color.match(/\d+/g)!.map(Number);
      expect(Math.max(r, g, b), `${card}: el título se lee sobre fondo oscuro`).toBeGreaterThan(150);
    }
    await expect(dlg.getByTestId("prof-save")).toBeVisible();
  });
});
