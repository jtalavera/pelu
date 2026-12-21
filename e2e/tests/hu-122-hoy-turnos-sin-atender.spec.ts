import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { API_BASE, authHeaders, createAppointmentApi, seedClient } from "../fixtures/api";
import { loginAdminUi, provisionCommissionWorld, type CommissionWorld } from "../fixtures/commissions";

/**
 * HU-122 · «Hoy»: el número de «Turnos de hoy» coincide con el resumen y los cancelados / no asistió van aparte.
 * requirements/user_stories/HU-122-hoy-turnos-sin-atender.md
 *
 * Cobertura por criterio:
 *  AC1 el número junto a «Turnos de hoy» es el mismo que «N appointments today» (no cuenta cancelados ni no asistió)
 *  AC2 «Por atender o cobrar» muestra solo lo que falta atender o cobrar; los cancelados / no asistió esperan plegados en «Not attended»
 *  AC3 «Not attended» se despliega a pedido y muestra los turnos con su estado
 *  AC4 el buscador abre «Not attended» solo cuando lo que coincide es un turno cancelado, y el número no cambia
 *  AC5 móvil (360 px) y tema oscuro: el encabezado del grupo mide al menos 44 px y no hay desplazamiento horizontal
 */
let w: CommissionWorld;

test.beforeEach(async ({ request }) => {
  w = await provisionCommissionWorld(request, "Hoy sin atender", { commissionsEnabled: false });
});

const startAt = (minutes: number) => {
  const d = new Date(Date.now() + minutes * 60_000);
  d.setSeconds(0, 0);
  return d.toISOString();
};

async function makeAppointment(request: APIRequestContext, label: string, minutes: number) {
  const client = await seedClient(request, w.adminToken, `Hoy ${label} ${Date.now()}`);
  const appt = await createAppointmentApi(request, w.adminToken, {
    clientId: client.id,
    professionalId: w.ana.id,
    serviceId: w.service.id,
    startAt: startAt(minutes),
  });
  return { client, appt };
}

async function setStatus(request: APIRequestContext, id: number, status: "CANCELLED" | "NO_SHOW") {
  const res = await request.patch(`${API_BASE}/api/appointments/${id}/status`, {
    headers: authHeaders(w.adminToken),
    data: { status, cancelReason: null },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
}

/**
 * One active turno, two cancelled and one no-show. The three that are not attended share one slot
 * (a cancelled turno frees it), so everything stays within the next hour of today whatever the time.
 */
async function seedDay(request: APIRequestContext) {
  const cancelledA = await makeAppointment(request, "CancelA", 5);
  await setStatus(request, cancelledA.appt.id, "CANCELLED");
  const cancelledB = await makeAppointment(request, "CancelB", 5);
  await setStatus(request, cancelledB.appt.id, "CANCELLED");
  const noShow = await makeAppointment(request, "NoShow", 5);
  await setStatus(request, noShow.appt.id, "NO_SHOW");
  const active = await makeAppointment(request, "Activo", 75);
  return { active, cancelledA, cancelledB, noShow };
}

async function openHoy(page: Page) {
  await loginAdminUi(page, w);
  await page.goto("/app/hoy");
  await expect(page.getByTestId("dashboard-appointments-count")).toBeVisible({ timeout: 30_000 });
}

test("AC1+AC2: el número de «Turnos de hoy» es el del resumen (1) y «Por atender o cobrar» solo muestra lo activo", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const day = await seedDay(request);
  await openHoy(page);

  await expect(page.getByTestId("dashboard-summary-appointments")).toHaveText("1 appointment today");
  await expect(page.getByTestId("dashboard-appointments-count")).toHaveText("1");

  const rows = page.getByTestId("dashboard-appointment-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(day.active.client.fullName.toUpperCase());

  // The three that were not attended wait folded.
  const toggle = page.getByTestId("dashboard-appointments-unattended-toggle");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("dashboard-appointments-unattended-count")).toHaveText("3");
  await expect(page.getByTestId("dashboard-appointments-unattended-list")).toHaveCount(0);
});

test("AC3: «Not attended» se despliega y muestra los cancelados y el que no asistió con su estado", async ({ page, request }) => {
  test.setTimeout(120_000);
  const day = await seedDay(request);
  await openHoy(page);

  await page.getByTestId("dashboard-appointments-unattended-toggle").click();
  const list = page.getByTestId("dashboard-appointments-unattended-list");
  await expect(list).toBeVisible();
  await expect(list.getByTestId("dashboard-appointment-row")).toHaveCount(3);
  for (const c of [day.cancelledA.client, day.cancelledB.client, day.noShow.client]) {
    await expect(list).toContainText(c.fullName.toUpperCase());
  }
  await expect(list).toContainText("Cancelled");
  await expect(list).toContainText("No show");

  await page.getByTestId("dashboard-appointments-unattended-toggle").click();
  await expect(page.getByTestId("dashboard-appointments-unattended-list")).toHaveCount(0);
});

test("AC4: el buscador abre «Not attended» cuando lo que coincide es un turno cancelado y el número del título no cambia", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const day = await seedDay(request);
  await openHoy(page);

  await page.locator("#dashboard-appt-filter").fill(day.cancelledA.client.fullName.slice(0, 14));
  await expect(page.getByTestId("dashboard-appointments-unattended-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByTestId("dashboard-appointment-row").filter({ hasText: day.cancelledA.client.fullName.toUpperCase() }),
  ).toBeVisible();
  await expect(page.getByTestId("dashboard-appointments-count")).toHaveText("1");
});

test("AC5: en el móvil (360 px) y en tema oscuro el grupo «Not attended» se alcanza (≥ 44 px) y no hay desplazamiento horizontal", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await seedDay(request);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await openHoy(page);

  await expect(page.locator("html")).toHaveClass(/dark/);
  const toggle = page.getByTestId("dashboard-appointments-unattended-toggle");
  await expect(toggle).toBeVisible();
  const box = (await toggle.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(361);
  await toggle.click();
  await expect(page.getByTestId("dashboard-appointments-unattended-list")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
