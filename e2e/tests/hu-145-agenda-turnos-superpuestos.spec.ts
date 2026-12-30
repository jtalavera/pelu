import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  API_BASE,
  authHeaders,
  createAppointmentApi,
  freeWeekSlotIso,
  loginAsDemoApi,
  seedCategoryServiceProfessional,
  seedClient,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { ensureCalendarShowsAppointmentByTestId, ensureCalendarShowsLocator } from "../fixtures/ui";

/**
 * HU-145 · Agenda: turnos superpuestos que se leen bien.
 * requirements/user_stories/HU-145-agenda-turnos-superpuestos.md
 *
 * Cobertura por criterio:
 *  AC1  tarjeta angosta: estado y hora en la primera línea (estado primero), nombre debajo, estado completo dentro de la tarjeta
 *  AC2  la campana (aviso enviado) no se dibuja en la tarjeta angosta y sigue en el detalle al pasar el mouse
 *  AC3  la tarjeta de grupo cuenta los turnos por estado
 *  AC4  la franja izquierda del grupo tiene un tramo por profesional
 *  AC5  la lista del grupo empieza cada fila por el estado y luego la hora
 *  AC6  el alto y el reparto en dos carriles no cambian; tema oscuro
 *  Los puntos «Online» y el cumpleaños en la tarjeta angosta se prueban en CalendarPage.test.tsx (Vitest): un turno online o
 *  con cumpleaños no se puede sembrar barato desde Playwright.
 */
test.describe.configure({ mode: "serial" });

/** N turnos at `startAt`, each with her own client and professional; `statuses[i]` confirms the turno. */
async function turnosAt(request: APIRequestContext, token: string, startAt: string, count: number, confirmed: number[] = []) {
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    const seed = await seedCategoryServiceProfessional(request, token);
    const client = await seedClient(request, token, `Sup${i} Cliente ${Date.now()}`);
    const appt = await createAppointmentApi(request, token, {
      clientId: client.id,
      professionalId: seed.professionalId,
      serviceId: seed.serviceId,
      startAt,
    });
    if (confirmed.includes(i)) {
      const res = await request.patch(`${API_BASE}/api/appointments/${appt.id}/status`, {
        headers: authHeaders(token),
        data: { status: "CONFIRMED", cancelReason: null },
      });
      expect(res.ok(), await res.text()).toBeTruthy();
    }
    ids.push(appt.id);
  }
  return ids;
}

async function openWeekWith(page: Page, apptId: number) {
  await loginAsDemo(page);
  await page.goto("/app/calendar?view=week");
  await ensureCalendarShowsAppointmentByTestId(page, `calendar-appt-${apptId}`);
}

test("AC1/AC2 · dos turnos lado a lado: el estado se ve entero, primero y antes de la hora; el nombre va debajo; la campana sale de la tarjeta", async ({ page, request }) => {
  const token = await loginAsDemoApi(request);
  const startAt = await freeWeekSlotIso(request, token);
  const [confirmed, pending] = await turnosAt(request, token, startAt, 2, [0]);
  const mark = await request.post(`${API_BASE}/api/admin/appointment-test-support/${confirmed}/mark-reminder-sent`, {
    headers: authHeaders(token),
  });
  expect(mark.ok(), await mark.text()).toBeTruthy();

  await openWeekWith(page, confirmed);
  for (const [id, icon] of [
    [confirmed, `confirmed-check-${confirmed}`],
    [pending, `status-icon-${pending}`],
  ] as const) {
    const card = page.getByTestId(`calendar-appt-${id}`);
    await expect(card).toBeVisible();
    const cb = (await card.boundingBox())!;
    const ib = (await card.getByTestId(icon).boundingBox())!;
    const tb = (await card.getByText(/^\d\d:\d\d$/).boundingBox())!;
    const nb = (await card.getByTestId(`calendar-appt-name-${id}`).boundingBox())!;
    // The whole icon is inside the card (nothing is cut), first on the line, before the time.
    expect(ib.x).toBeGreaterThanOrEqual(cb.x);
    expect(ib.x + ib.width).toBeLessThanOrEqual(cb.x + cb.width - 1);
    expect(ib.width).toBeGreaterThanOrEqual(16);
    expect(tb.x).toBeGreaterThanOrEqual(ib.x + ib.width - 1);
    expect(Math.abs(tb.y + tb.height / 2 - (ib.y + ib.height / 2))).toBeLessThanOrEqual(6);
    // The name is on its own line, below the status and the time.
    expect(nb.y).toBeGreaterThanOrEqual(ib.y + ib.height - 2);
  }
  await expect(page.getByTestId(`calendar-appt-${pending}`).getByTestId(`status-icon-${pending}`)).toHaveAttribute("data-status", "PENDING");

  // The bell is not drawn on the narrow card; the hover detail still says the reminder was sent.
  const card = page.getByTestId(`calendar-appt-${confirmed}`);
  await expect(card.getByTestId(`reminder-sent-badge-${confirmed}`)).toHaveCount(0);
  await card.hover();
  await expect(page.getByTestId(`calendar-appt-tip-${confirmed}`)).toContainText("Reminder sent");
});

test("AC6 · el alto de la tarjeta y los dos carriles no cambian, también en tema oscuro", async ({ page, request }) => {
  const token = await loginAsDemoApi(request);
  const startAt = await freeWeekSlotIso(request, token);
  const [a, b] = await turnosAt(request, token, startAt, 2, [0, 1]);
  await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
  await openWeekWith(page, a);
  await expect(page.locator("html")).toHaveClass(/dark/);

  const [ba, bb] = [(await page.getByTestId(`calendar-appt-${a}`).boundingBox())!, (await page.getByTestId(`calendar-appt-${b}`).boundingBox())!];
  expect(Math.round(ba.height)).toBe(48); // 45 minutes of the 64 px/hour scale
  expect(Math.round(bb.height)).toBe(48);
  expect(Math.abs(ba.y - bb.y)).toBeLessThanOrEqual(1);
  expect(ba.x + ba.width).toBeLessThanOrEqual(bb.x + 1); // two lanes, side by side
  for (const id of [a, b]) {
    await expect(page.getByTestId(`calendar-appt-${id}`).getByTestId(`confirmed-check-${id}`)).toBeVisible();
  }
});

test("AC3/AC4/AC5 · tres o más: la tarjeta de grupo cuenta por estado, su franja tiene un tramo por profesional y la lista empieza por el estado", async ({ page, request }) => {
  const token = await loginAsDemoApi(request);
  const startAt = await freeWeekSlotIso(request, token);
  const ids = await turnosAt(request, token, startAt, 4, [0, 1]); // 2 confirmed, 2 pending, 4 professionals

  await loginAsDemo(page);
  await page.goto("/app/calendar?view=week");
  const chip = page.locator(`[data-testid="calendar-more-chip"][data-appt-ids*=",${ids[0]},"]`);
  await ensureCalendarShowsLocator(page, () => chip);
  await expect(chip).toContainText("4 appointments · ");
  expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // AC3 · the count per status (only the statuses that exist), no names.
  await expect(chip.getByTestId("calendar-group-count-CONFIRMED")).toContainText("2");
  await expect(chip.getByTestId("calendar-group-count-PENDING")).toContainText("2");
  await expect(chip.getByTestId("calendar-group-count-IN_PROGRESS")).toHaveCount(0);
  await expect(chip.getByTestId("calendar-group-count-COMPLETED_CHARGED")).toHaveCount(0);
  await expect(chip).not.toContainText("Sup0");
  // The count is readable by title and by assistive technology.
  await expect(chip.getByTestId("calendar-group-count-CONFIRMED")).toHaveAttribute("title", "Confirmed");
  await expect(chip.getByTestId("calendar-group-count-PENDING")).toHaveAttribute("title", "Pending");

  // AC4 · four professionals: a stripe with four segments of their colors (a gradient on the card's left edge).
  const stripe = chip.getByTestId("calendar-group-stripe");
  const background = await stripe.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(background).toContain("linear-gradient");
  expect((background.match(/rgb\(/g) ?? []).length).toBeGreaterThanOrEqual(8); // each segment has a start and an end stop
  const sb = (await stripe.boundingBox())!;
  const cb = (await chip.boundingBox())!;
  expect(sb.x - cb.x).toBeLessThanOrEqual(2);
  expect(sb.width).toBeGreaterThanOrEqual(3);

  // AC5 · the list: every row starts with the status, then the time.
  await chip.click();
  const pop = page.getByTestId("calendar-more-popover");
  await expect(pop).toBeVisible();
  for (const [i, id] of ids.entries()) {
    const row = pop.getByTestId(`calendar-more-row-${id}`);
    await expect(row).toBeVisible();
    const icon = row.getByTestId(i < 2 ? `confirmed-check-${id}` : `status-icon-${id}`);
    const ib = (await icon.boundingBox())!;
    const tb = (await row.getByText(/^\d\d:\d\d$/).boundingBox())!;
    expect(ib.x).toBeLessThan(tb.x);
  }
});
