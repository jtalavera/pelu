import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { apiPostJson, loginAsDemoApi } from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { professionalFormDialog, setSwitchChecked } from "../fixtures/ui";

// HU-103 · Las tres pestañas de «Editar profesional» con la misma tarjeta
//
//  1  Datos, Horario y Acceso abren con una línea de explicación y se arman con tarjetas iguales (ícono, título, descripción)
//  2  Datos: datos personales, foto y horario en tarjetas propias; «Edit» lleva a la pestaña Horario
//  3  Horario: cada día con su interruptor y sus horas; el descanso es una tarjeta con interruptor
//  4  Acceso más compacta: rótulo y campo en la misma línea, una fila «Status» y sin lista de pasos
//  5  celular: sin scroll horizontal en las tres pestañas y tema oscuro legible

const SUFFIX = `${Date.now() % 100000}`;

test.describe("HU-103 · Pestañas con la misma tarjeta", () => {
  let token: string;
  let n = 0;

  test.beforeAll(async ({ request }) => {
    token = await loginAsDemoApi(request);
  });

  async function newPro(request: APIRequestContext, extra: Record<string, unknown> = {}) {
    const name = `E2E Tarjeta ${SUFFIX} ${++n}`;
    const created = await apiPostJson<{ id: number; fullName: string }>(request, token, "/api/professionals", {
      fullName: name,
      phone: null,
      email: `i103.${SUFFIX}.${n}@example.com`,
      photoDataUrl: null,
      ...extra,
    });
    return { id: created.id, name: created.fullName };
  }

  async function openEdit(page: Page, proId: number, name: string) {
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    await page.locator("#professionals-inline-search").fill(name);
    await page.getByTestId(`prof-row-${proId}`).click();
    const dlg = professionalFormDialog(page);
    await expect(dlg).toBeVisible();
    return dlg;
  }

  const CARDS: Record<"data" | "schedule" | "access", { lead: string; cards: string[] }> = {
    data: { lead: "prof-data-lead", cards: ["prof-personal-card", "prof-photo-card", "prof-schedule-block"] },
    schedule: { lead: "prof-schedule-lead", cards: ["prof-days-card", "prof-break-block"] },
    access: { lead: "prof-access-lead", cards: ["prof-pin-card", "prof-access-card"] },
  };

  test("AC1: las tres pestañas abren con una línea de explicación y se arman con la misma tarjeta", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    for (const tab of ["data", "schedule", "access"] as const) {
      await dlg.getByTestId(`prof-tab-${tab}`).click();
      await expect(dlg.getByTestId(CARDS[tab].lead)).toBeVisible();
      for (const id of CARDS[tab].cards) {
        const card = dlg.getByTestId(id);
        await expect(card, `${tab}: ${id}`).toBeVisible();
        await expect(card.getByRole("heading").first()).toBeVisible();
        await expect(card.locator("svg").first(), `${id}: ícono`).toBeVisible();
        const radius = await card.evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
        expect(parseFloat(radius), `${id}: mismo radio en todas las tarjetas`).toBe(16);
      }
    }
  });

  test("AC2: Datos tiene datos personales, foto y horario en tarjetas; «Edit» abre la pestaña Horario", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await dlg.getByTestId("prof-tab-data").click();

    const personal = dlg.getByTestId("prof-personal-card");
    await expect(personal.getByRole("heading", { name: "Personal details" })).toBeVisible();
    await expect(personal.locator("#prof-name")).toBeVisible();
    await expect(personal.locator("#prof-nickname")).toBeVisible();
    await expect(personal.locator("#prof-phone")).toBeVisible();

    const photo = dlg.getByTestId("prof-photo-card");
    await expect(photo.locator("#prof-photo-file")).toBeAttached();
    await expect(photo.locator("button", { hasText: /choose image/i })).toBeVisible();

    const schedule = dlg.getByTestId("prof-schedule-block");
    await expect(schedule.getByTestId("prof-schedule-summary")).toBeVisible();
    await schedule.getByTestId("prof-schedule-toggle").click();
    await expect(dlg.getByTestId("prof-schedule-panel")).toBeVisible();
  });

  test("AC3: Horario con un interruptor por día, horas solo si el día está prendido y el descanso en su tarjeta", async ({ page, request }) => {
    const pro = await newPro(request);
    const dlg = await openEdit(page, pro.id, pro.name);
    await dlg.getByTestId("prof-tab-schedule").click();

    const days = dlg.getByTestId("prof-days-card");
    const mon = days.getByTestId("prof-day-mon-active");
    await expect(mon).toHaveAttribute("role", "switch");
    await setSwitchChecked(mon, true);
    await expect(days.getByTestId("prof-day-mon-start")).toBeVisible();
    await expect(days.getByTestId("prof-day-mon-end")).toBeVisible();
    await setSwitchChecked(mon, false);
    await expect(days.getByTestId("prof-day-mon-start")).toHaveCount(0);
    await expect(days.getByTestId("prof-day-mon-row")).toContainText("Day off");

    const brk = dlg.getByTestId("prof-break-block");
    await expect(brk.getByRole("heading", { name: "Daily break" })).toBeVisible();
    await expect(brk).toHaveAttribute("data-on", "false");
    await expect(brk.getByTestId("prof-break-start")).toHaveCount(0);
    await setSwitchChecked(brk.getByTestId("prof-break-switch"), true);
    await expect(brk).toHaveAttribute("data-on", "true");
    await expect(brk.getByTestId("prof-break-start")).toBeVisible();
  });

  test("AC4: Acceso más compacta: rótulo y campo en una línea, fila «Status» y sin lista de pasos", async ({ page, request }) => {
    const pro = await newPro(request, { pin: String(Date.now()).slice(-6) });
    const dlg = await openEdit(page, pro.id, pro.name);
    await dlg.getByTestId("prof-tab-access").click();
    await setSwitchChecked(dlg.locator("#prof-system-access"), true);
    await dlg.getByTestId("prof-save").click();
    await expect(page.getByRole("alert").filter({ hasText: "Changes saved successfully." })).toBeVisible();

    const dlg2 = await openEdit(page, pro.id, pro.name);
    await dlg2.getByTestId("prof-tab-access").click();
    await expect(dlg2.locator("#prof-pin")).toBeVisible();
    await expect(dlg2.locator("#prof-email")).toBeVisible();

    for (const [label, field] of [
      ["PIN", "#prof-pin"],
      ["Email", "#prof-email"],
    ] as const) {
      const l = (await dlg2.locator(`label[for="${field.slice(1)}"]`).boundingBox())!;
      const f = (await dlg2.locator(field).boundingBox())!;
      expect(f.x, `${label}: el campo va a la derecha del rótulo`).toBeGreaterThan(l.x + l.width - 1);
      expect(Math.abs(l.y + l.height / 2 - (f.y + f.height / 2)), `${label}: rótulo y campo en la misma línea`).toBeLessThan(6);
    }

    const status = dlg2.getByTestId("prof-access-status");
    await expect(status).toContainText("Status");
    await expect(status.getByTestId("prof-access-status-text")).toContainText("Invitation sent");
    await expect(dlg2.getByTestId("prof-access-steps")).toHaveCount(0);
    await expect(dlg2.getByTestId("prof-access-resend")).toBeVisible();

    const panel = (await dlg2.getByTestId("prof-access-panel").boundingBox())!;
    expect(panel.height, "la pestaña Acceso con las dos formas prendidas es baja").toBeLessThan(600);
  });

  test("AC5: en el celular no hay scroll horizontal en ninguna pestaña y en tema oscuro se lee", async ({ page, request }) => {
    const pro = await newPro(request);
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await page.setViewportSize({ width: 390, height: 800 });
    const dlg = await openEdit(page, pro.id, pro.name);
    await expect(page.locator("html")).toHaveClass(/dark/);

    for (const tab of ["data", "schedule", "access"] as const) {
      await dlg.getByTestId(`prof-tab-${tab}`).click();
      await expect(dlg.getByTestId(CARDS[tab].cards[0])).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        `${tab}: sin scroll horizontal`,
      ).toBe(true);
      for (const id of CARDS[tab].cards) {
        const card = dlg.getByTestId(id);
        const box = (await card.boundingBox())!;
        expect(box.x + box.width, `${id}: la tarjeta cabe en el ancho`).toBeLessThanOrEqual(390);
        const color = await card.getByRole("heading").first().evaluate((el) => getComputedStyle(el).color);
        const [r, g, b] = color.match(/\d+/g)!.map(Number);
        expect(Math.max(r, g, b), `${id}: el título se lee sobre fondo oscuro`).toBeGreaterThan(150);
      }
    }
    await expect(dlg.getByTestId("prof-save")).toBeVisible();
  });
});
