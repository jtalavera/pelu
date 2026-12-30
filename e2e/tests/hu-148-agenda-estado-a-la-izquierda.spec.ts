import { expect, test } from "@playwright/test";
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
import { ensureCalendarShowsAppointmentByTestId } from "../fixtures/ui";

/**
 * HU-148 · Agenda: el estado va a la izquierda en todas las tarjetas.
 * requirements/user_stories/HU-148-agenda-estado-a-la-izquierda.md
 *
 * Cobertura por criterio:
 *  AC1  tarjeta de ancho completo: estado, luego hora, luego nombre (en la tarjeta angosta de HU-145 ya era así)
 *  AC2  la campana (aviso enviado) queda a la derecha del nombre, dentro de la tarjeta
 *  AC3  el alto de la tarjeta no cambia y la tarjeta angosta de HU-145 sigue empezando por el estado (hu-145 lo prueba)
 *  El cumpleaños (🎂) a la derecha se prueba en CalendarPage.test.tsx (Vitest): sembrarlo desde Playwright es caro.
 */
test.describe.configure({ mode: "serial" });

async function turno(
  request: Parameters<typeof seedCategoryServiceProfessional>[0],
  token: string,
  startAt: string,
  opts: { confirmed: boolean; reminder: boolean },
) {
  const seed = await seedCategoryServiceProfessional(request, token);
  const client = await seedClient(request, token, `Izq Cliente ${Date.now()}`);
  const appt = await createAppointmentApi(request, token, {
    clientId: client.id,
    professionalId: seed.professionalId,
    serviceId: seed.serviceId,
    startAt,
  });
  if (opts.confirmed) {
    const res = await request.patch(`${API_BASE}/api/appointments/${appt.id}/status`, {
      headers: authHeaders(token),
      data: { status: "CONFIRMED", cancelReason: null },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  if (opts.reminder) {
    const mark = await request.post(`${API_BASE}/api/admin/appointment-test-support/${appt.id}/mark-reminder-sent`, {
      headers: authHeaders(token),
    });
    expect(mark.ok(), await mark.text()).toBeTruthy();
  }
  return appt.id;
}

test("AC1/AC2/AC3 · un turno solo: estado, hora y nombre en ese orden; la campana a la derecha del nombre", async ({ page, request }) => {
  const token = await loginAsDemoApi(request);
  const startAt = await freeWeekSlotIso(request, token);
  const confirmed = await turno(request, token, startAt, { confirmed: true, reminder: true });
  const startAt2 = await freeWeekSlotIso(request, token);
  const pending = await turno(request, token, startAt2, { confirmed: false, reminder: false });

  await loginAsDemo(page);
  await page.goto("/app/calendar?view=week");
  await ensureCalendarShowsAppointmentByTestId(page, `calendar-appt-${confirmed}`);
  await ensureCalendarShowsAppointmentByTestId(page, `calendar-appt-${pending}`);

  for (const [id, icon] of [
    [confirmed, `confirmed-check-${confirmed}`],
    [pending, `status-icon-${pending}`],
  ] as const) {
    const card = page.getByTestId(`calendar-appt-${id}`);
    const cb = (await card.boundingBox())!;
    const ib = (await card.getByTestId(icon).boundingBox())!;
    const tb = (await card.getByText(/^\d\d:\d\d$/).boundingBox())!;
    const nb = (await card.getByTestId(`calendar-appt-name-${id}`).boundingBox())!;
    // Full-width card (one turno in its slot) at the normal 45-minute height.
    expect(cb.width).toBeGreaterThan(110);
    expect(Math.round(cb.height)).toBe(48);
    // Status first (left), then the time, then the name, all on the same line.
    expect(ib.x).toBeGreaterThanOrEqual(cb.x);
    expect(ib.x).toBeLessThanOrEqual(cb.x + 14);
    expect(ib.width).toBeGreaterThanOrEqual(16);
    expect(tb.x).toBeGreaterThanOrEqual(ib.x + ib.width - 1);
    expect(nb.x).toBeGreaterThanOrEqual(tb.x + tb.width - 1);
    expect(Math.abs(tb.y + tb.height / 2 - (ib.y + ib.height / 2))).toBeLessThanOrEqual(6);
    expect(Math.abs(nb.y + nb.height / 2 - (ib.y + ib.height / 2))).toBeLessThanOrEqual(8);
  }
  await expect(page.getByTestId(`calendar-appt-${pending}`).getByTestId(`status-icon-${pending}`)).toHaveAttribute("data-status", "PENDING");

  // The bell stays at the right end of the line: after the name, inside the card.
  const card = page.getByTestId(`calendar-appt-${confirmed}`);
  const cb = (await card.boundingBox())!;
  const bell = (await card.getByTestId(`reminder-sent-badge-${confirmed}`).boundingBox())!;
  const nb = (await card.getByTestId(`calendar-appt-name-${confirmed}`).boundingBox())!;
  const ib = (await card.getByTestId(`confirmed-check-${confirmed}`).boundingBox())!;
  expect(bell.x).toBeGreaterThanOrEqual(nb.x + nb.width - 1);
  expect(bell.x + bell.width).toBeLessThanOrEqual(cb.x + cb.width);
  expect(bell.x).toBeGreaterThan(ib.x + ib.width); // never on the status side
});
