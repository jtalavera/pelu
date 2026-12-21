import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  apiPostJson,
  createAppointmentApi,
  ensureActiveFiscalStampForInvoices,
  ensureCashSessionOpenApi,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
  soonTodaySlot,
  API_BASE,
  authHeaders,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { revealAppointmentRow } from "../fixtures/dashboard";

/**
 * HU-124 · «Turnos de hoy» más alineados: cada turno es una fila con columnas fijas — hora, cliente
 * (con «servicio · profesional» debajo), UNA pastilla de estado y la acción —, todos los botones miden
 * lo mismo y la flecha de «Cobrados» cae sobre el borde derecho de los botones. En el celular el
 * turno se apila siempre en el mismo orden y el nombre nunca se corta.
 */
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
let pendingName = "";
let unchargedName = "";
let chargedName = "";

async function box(l: Locator) {
  const b = await l.boundingBox();
  expect(b, "element has a box").not.toBeNull();
  return b!;
}

function rowOf(page: Page, name: string) {
  return page.getByTestId("dashboard-appointment-row").filter({ hasText: name.toUpperCase() }).first();
}

test.describe("HU-124 · Turnos de hoy alineados", () => {
  test.beforeAll(async ({ request }) => {
    const token = await loginAsDemoApi(request);
    await ensureCashSessionOpenApi(request, token);
    await ensureActiveFiscalStampForInvoices(request, token);
    const slot = soonTodaySlot().toISOString();
    const book = async (label: string) => {
      const seed = await seedCategoryServiceProfessional(request, token);
      const client = await seedClient(request, token, `E2E HU124 ${label} ${stamp}`);
      const turno = await createAppointmentApi(request, token, {
        clientId: client.id,
        professionalId: seed.professionalId,
        serviceId: seed.serviceId,
        startAt: slot,
      });
      return { seed, client, turno };
    };
    const pending = await book("Pend");
    pendingName = pending.client.fullName;
    const uncharged = await book("SinCobrar");
    unchargedName = uncharged.client.fullName;
    const res = await request.patch(`${API_BASE}/api/appointments/${uncharged.turno.id}/status`, {
      headers: authHeaders(token),
      data: { status: "COMPLETED", cancelReason: null },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    const charged = await book("Cobrado");
    chargedName = charged.client.fullName;
    const ficha = await apiPostJson<{ id: number }>(request, token, `/api/appointments/${charged.turno.id}/service-record`, {});
    await apiPostJson(request, token, "/api/invoices", {
      clientId: charged.client.id,
      clientDisplayName: null,
      clientRucOverride: null,
      discountType: null,
      discountValue: null,
      lines: [{ serviceId: charged.seed.serviceId, description: "E2E HU124", quantity: 1, unitPrice: 50_000, discountType: null, discountValue: null }],
      payments: [{ method: "CASH", amount: 50_000 }],
      serviceRecordId: ficha.id,
      tipsAmount: 0,
    });
  });

  test("AC-01 el estado es UNA pastilla por turno (no se repite pegado al nombre ni en la segunda línea)", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAsDemo(page);
    await page.goto("/app/hoy");
    const pending = rowOf(page, pendingName);
    const uncharged = rowOf(page, unchargedName);
    await expect(pending).toBeVisible({ timeout: 20_000 });
    const charged = await revealAppointmentRow(page, (all) => all.filter({ hasText: chargedName.toUpperCase() }));

    for (const [row, text] of [
      [pending, "Pending"],
      [uncharged, "Completed · not charged"],
      [charged, "Charged"],
    ] as const) {
      await expect(row.getByTestId("dashboard-appointment-status")).toHaveCount(1);
      await expect(row.getByTestId("dashboard-appointment-status")).toContainText(text);
    }
    // The second line is only «service · professional»: it no longer starts with the state.
    const secondLine = uncharged.locator('[title*=" · "]').first();
    await expect(secondLine).not.toContainText("Completed");
    // «Completed» appears once in the whole row.
    expect(((await uncharged.innerText()).match(/Completed/g) ?? []).length).toBe(1);
  });

  test("AC-02 las columnas caen en el mismo lugar en todas las filas (hora, nombre y pastilla)", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAsDemo(page);
    await page.goto("/app/hoy");
    const pending = rowOf(page, pendingName);
    await expect(pending).toBeVisible({ timeout: 20_000 });
    const uncharged = rowOf(page, unchargedName);
    const charged = await revealAppointmentRow(page, (all) => all.filter({ hasText: chargedName.toUpperCase() }));

    const xs = async (row: Locator) => ({
      name: (await box(row.locator("button").first())).x,
      pill: (await box(row.getByTestId("dashboard-appointment-status").locator("[data-status-tone]"))).x,
    });
    const a = await xs(pending);
    const b = await xs(uncharged);
    const c = await xs(charged);
    expect(Math.abs(a.name - b.name)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.name - c.name)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.pill - b.pill)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.pill - c.pill)).toBeLessThanOrEqual(1);
  });

  test("AC-03 todos los botones miden lo mismo, su borde derecho coincide y la flecha de «Cobrados» cae sobre él", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginAsDemo(page);
    await page.goto("/app/hoy");
    const pending = rowOf(page, pendingName);
    await expect(pending).toBeVisible({ timeout: 20_000 });
    const charged = await revealAppointmentRow(page, (all) => all.filter({ hasText: chargedName.toUpperCase() }));

    const create = pending.getByTestId("dashboard-appointment-ficha-create-or-assign");
    const go = charged.getByTestId("dashboard-appointment-ficha-go");
    await expect(create).toBeVisible();
    await expect(go).toBeVisible();
    const bc = await box(create);
    const bg = await box(go);
    expect(Math.abs(bc.width - bg.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(bc.x + bc.width - (bg.x + bg.width))).toBeLessThanOrEqual(1);
    // Same height too, and the longest label fits without being cut.
    expect(Math.abs(bc.height - bg.height)).toBeLessThanOrEqual(1);
    expect(await create.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // The folded group's arrow sits over the right edge of the buttons.
    const chev = await box(page.getByTestId("dashboard-appointments-charged-chevron"));
    expect(Math.abs(chev.x + chev.width - (bc.x + bc.width))).toBeLessThanOrEqual(4);
  });

  test("AC-04 en el celular (390 px) cada turno se apila en el mismo orden: nombre, pastilla, «servicio · profesional» y botón; el nombre no se corta", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsDemo(page);
    await page.goto("/app/hoy");
    const pending = rowOf(page, pendingName);
    await expect(pending).toBeVisible({ timeout: 20_000 });

    const name = pending.locator("button").first();
    const pill = pending.getByTestId("dashboard-appointment-status");
    const info = pending.locator('[title*=" · "]').first();
    const action = pending.getByTestId("dashboard-appointment-action");
    const ys = [await box(name), await box(pill), await box(info), await box(action)].map((b) => b.y);
    expect(ys[0]).toBeLessThan(ys[1]);
    expect(ys[1]).toBeLessThan(ys[2]);
    expect(ys[2]).toBeLessThan(ys[3]);
    // The name is whole (not cut with «…»), and nothing scrolls sideways.
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    // The button takes the full width of the text column and stays a 44 px target.
    const btn = await box(pending.getByTestId("dashboard-appointment-ficha-create-or-assign"));
    const col = await box(name);
    expect(Math.abs(btn.width - col.width)).toBeLessThanOrEqual(2);
    expect(btn.height).toBeGreaterThanOrEqual(44);
  });
});
