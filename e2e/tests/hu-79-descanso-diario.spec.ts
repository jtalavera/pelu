import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

import {
  API_BASE,
  apiGetJson,
  apiPutJson,
  authHeaders,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import {
  askAssistantApi,
  businessTomorrow,
  currentConversationApi,
  enableAssistantGlobally,
  isoWeekday,
  optionLabels,
  restoreAssistantGlobal,
  workingWeek,
} from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import {
  ONLINE_BOOKING_FLAG,
  addDays,
  getPublicDay,
  putBookingCatalogApi,
  putBookingSettingsApi,
  resetBookingSettings,
  setBookingFlagGlobally,
  uniqueSlug,
  type PublicSlot,
} from "../fixtures/booking";
import { createProfessional } from "../fixtures/commissions";
import { openProfessionalSchedule } from "../fixtures/catalog";
import {
  bookingAppointmentDialog,
  fillAppointmentDateIso,
  fillAppointmentTime,
  filterAgendaByProfessional,
  pickSearchableOption,
  professionalFormDialog,
} from "../fixtures/ui";

// HU-79 · Descanso diario dentro del horario de trabajo de una profesional
// requirements/user_stories/HU-79-descanso-diario-de-profesionales.md
//
// Cobertura por criterio:
//  1 bloque «Descanso diario» ....... interruptor, desde/hasta, nombre y días; al activarlo propone 12:00–13:00 de lunes a viernes
//  2 validación ..................... hasta > desde, al menos un día, nombre ≤ 40 (pantalla y API), con ejemplo en el mensaje
//  3 se guarda y se recarga ......... al reabrir se ve igual; con el interruptor apagado se elimina
//  4 resumen del horario ............ «… · Lunch 12:00–13:00»
//  5 reserva online ................. sin horarios que se solapen con el descanso (uno que termina justo al empezar sí), solo en sus días
//  6 asistente ...................... `availability …` tampoco ofrece horarios dentro del descanso
//  7 calendario ..................... franja rayada con el nombre, solo con la profesional elegida y en sus días
//  8 agendar dentro del descanso .... aviso, pero se puede guardar
//  9 es/en, oscuro, móvil ........... textos en español, tema oscuro y controles de al menos 44 px en móvil
//
// El navegador usa la zona del salón para que «mañana» sea el mismo día en pantalla y en el servidor.

test.use({ timezoneId: "America/Asuncion" });
test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
const SUFFIX = String(Date.now()).slice(-7);
const TOMORROW = businessTomorrow();
const AFTER_TOMORROW = addDays(TOMORROW, 1);
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const dayKeyOf = (ymd: string) => WEEKDAYS[new Date(`${ymd}T12:00:00Z`).getUTCDay()];
const TOMORROW_KEY = dayKeyOf(TOMORROW);

/** The real checkbox is visually hidden (sr-only): a user's click lands on the wrapping label. */
async function setSwitch(input: Locator, on: boolean): Promise<void> {
  if ((await input.isChecked()) !== on) await input.locator("xpath=ancestor::label").click();
  if (on) await expect(input).toBeChecked();
  else await expect(input).not.toBeChecked();
}

type BreakDto = { startTime: string; endTime: string; label: string | null; days: number[] } | null;
type ProfessionalDto = { id: number; fullName: string; dailyBreak: BreakDto };

test.describe("HU-79 · Descanso diario de las profesionales", () => {
  let token: string;
  let salon: SeededSalon;
  let slug: string;
  let n = 0;

  test.beforeAll(async ({ request }) => {
    await enableAssistantGlobally(request);
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);
    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    // The salon must have something bookable before it can accept bookings.
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();
    slug = uniqueSlug("hu79");
    const res = await putBookingSettingsApi(request, token, {
      slug,
      minNoticeHours: 0,
      horizonDays: 30,
      stepMinutes: 30,
      allowAnyProfessional: false,
      showAddress: false,
      showPhone: false,
      acceptingBookings: true,
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setBookingFlagGlobally(request, false);
    await restoreAssistantGlobal(request);
  });

  /** A professional with the 09:00–17:00 week who does the seeded service (online and in the assistant). */
  async function newProfessional(request: APIRequestContext) {
    const pro = await createProfessional(request, token, `E2E Desc ${SUFFIX} ${++n}`);
    await putProfessionalSchedules(request, token, pro.id, workingWeek());
    return pro;
  }

  async function enableOnline(request: APIRequestContext, professionalId: number) {
    const res = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  const putBreak = (
    request: APIRequestContext,
    professionalId: number,
    body: Record<string, unknown>,
  ): Promise<ProfessionalDto> => apiPutJson(request, token, `/api/professionals/${professionalId}/break`, body);

  const lunch = (days: number[], extra: Record<string, unknown> = {}) => ({
    enabled: true,
    startTime: "12:00",
    endTime: "13:00",
    label: "Lunch",
    days,
    ...extra,
  });

  const professionalOf = async (request: APIRequestContext, id: number) => {
    const all = await apiGetJson<ProfessionalDto[]>(request, token, "/api/professionals");
    return all.find((p) => p.id === id)!;
  };

  const times = (slots: PublicSlot[]) => slots.map((s) => s.time);

  async function publicDay(request: APIRequestContext, professionalId: number, date: string) {
    const res = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId, date });
    expect(res.status(), await res.text()).toBe(200);
    return ((await res.json()) as { slots: PublicSlot[] }).slots;
  }

  async function ask(request: APIRequestContext, text: string) {
    const { conversationId } = await currentConversationApi(request, token);
    return askAssistantApi(request, token, conversationId, text);
  }

  // ── Criterio 1: el bloque «Descanso diario» ──────────────────────────────────────────────────

  test("AC1: el bloque tiene interruptor, desde/hasta, nombre y días; al activarlo propone 12:00–13:00 de lunes a viernes", async ({
    page,
  }) => {
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await openProfessionalSchedule(page);

    const block = dlg.getByTestId("prof-break-block");
    await expect(block).toContainText("Daily break");
    const toggle = dlg.getByTestId("prof-break-switch");
    await expect(toggle).not.toBeChecked();
    await expect(dlg.getByTestId("prof-break-start")).toHaveCount(0); // nothing to fill while it is off

    await setSwitch(toggle, true);
    await expect(dlg.getByTestId("prof-break-start")).toHaveValue("12:00");
    await expect(dlg.getByTestId("prof-break-end")).toHaveValue("13:00");
    await expect(dlg.getByTestId("prof-break-name")).toHaveValue("");
    for (const d of ["mon", "tue", "wed", "thu", "fri"]) {
      await expect(dlg.getByTestId(`prof-break-day-${d}`)).toHaveAttribute("aria-pressed", "true");
    }
    for (const d of ["sat", "sun"]) {
      await expect(dlg.getByTestId(`prof-break-day-${d}`)).toHaveAttribute("aria-pressed", "false");
    }
  });

  // ── Criterio 2: validación ───────────────────────────────────────────────────────────────────

  test("AC2: la pantalla pide hasta > desde, al menos un día y un nombre de hasta 40 caracteres, con ejemplo", async ({
    page,
  }) => {
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(`E2E Valida ${SUFFIX}`);
    await openProfessionalSchedule(page);
    await setSwitch(dlg.getByTestId("prof-break-switch"), true);

    // End before start.
    await dlg.getByTestId("prof-break-end").fill("11:00");
    await dlg.getByTestId("prof-save").click();
    const timeErr = dlg.locator("#prof-break-time-err");
    await expect(timeErr).toBeVisible();
    await expect(timeErr).toHaveAttribute("role", "alert");
    await expect(timeErr).toContainText("end time must be after the start time");
    await expect(timeErr).toContainText("12:00 to 13:00");
    await expect(dlg.getByTestId("prof-break-end")).toHaveAttribute("aria-invalid", "true");
    await dlg.getByTestId("prof-break-end").fill("13:00");

    // No day picked.
    for (const d of ["mon", "tue", "wed", "thu", "fri"]) await dlg.getByTestId(`prof-break-day-${d}`).click();
    await dlg.getByTestId("prof-save").click();
    await expect(dlg.locator("#prof-break-days-err")).toContainText("at least one day");
    await expect(dlg.locator("#prof-break-days-err")).toContainText("Monday to Friday");
    await dlg.getByTestId("prof-break-day-mon").click();

    // A name over 40 characters.
    await dlg.getByTestId("prof-break-name").fill("x".repeat(41));
    await dlg.getByTestId("prof-save").click();
    await expect(dlg.locator("#prof-break-name-err")).toContainText("up to 40 characters");
    await expect(dlg.locator("#prof-break-name-err")).toContainText("Lunch");
    await expect(dlg).toBeVisible(); // nothing was saved
  });

  test("AC2: el servidor rechaza un descanso inválido con su código", async ({ request }) => {
    const pro = await newProfessional(request);
    const put = (body: Record<string, unknown>) =>
      request.put(`${API_BASE}/api/professionals/${pro.id}/break`, { headers: authHeaders(token), data: body });
    const codeOf = async (res: Awaited<ReturnType<typeof put>>) => {
      expect(res.status()).toBe(400);
      return JSON.stringify(await res.json());
    };

    expect(await codeOf(await put(lunch([1], { startTime: "13:00", endTime: "12:00" })))).toContain("INVALID_BREAK_RANGE");
    expect(await codeOf(await put(lunch([1], { startTime: "12:00", endTime: "12:00" })))).toContain("INVALID_BREAK_RANGE");
    expect(await codeOf(await put(lunch([])))).toContain("BREAK_DAYS_REQUIRED");
    expect(await codeOf(await put(lunch([8])))).toContain("INVALID_DAY_OF_WEEK");
    expect(await codeOf(await put(lunch([1], { label: "x".repeat(41) })))).toContain("BREAK_LABEL_TOO_LONG");
    expect((await professionalOf(request, pro.id)).dailyBreak).toBeNull(); // nothing was stored
  });

  // ── Criterio 3: se guarda, se vuelve a cargar y se elimina ───────────────────────────────────

  test("AC3: el descanso se guarda con la profesional, se ve igual al reabrir y apagado se elimina", async ({
    page,
    request,
  }) => {
    const name = `E2E Guarda ${SUFFIX}`;
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    await page.getByRole("button", { name: "+ New professional" }).click();
    let dlg = professionalFormDialog(page);
    await dlg.getByLabel("Full name").fill(name);
    await openProfessionalSchedule(page);
    await setSwitch(dlg.getByTestId("prof-break-switch"), true);
    await dlg.getByTestId("prof-break-start").fill("12:30");
    await dlg.getByTestId("prof-break-end").fill("13:30");
    await dlg.getByTestId("prof-break-name").fill("Lunch");
    await dlg.getByTestId("prof-break-day-fri").click(); // Monday to Thursday
    await dlg.getByTestId("prof-break-day-sat").click(); // + Saturday
    await dlg.getByTestId("prof-save").click();
    await expect(dlg).toBeHidden({ timeout: 20_000 });

    const all = await apiGetJson<ProfessionalDto[]>(request, token, "/api/professionals");
    const saved = all.find((p) => p.fullName === name.toUpperCase())!;
    expect(saved.dailyBreak).toMatchObject({ label: "Lunch", days: [1, 2, 3, 4, 6] });
    expect(saved.dailyBreak!.startTime.slice(0, 5)).toBe("12:30");
    expect(saved.dailyBreak!.endTime.slice(0, 5)).toBe("13:30");

    // Reopen: the same break.
    await page.locator("#professionals-inline-search").fill(name);
    await page.getByTestId(`prof-row-${saved.id}`).click();
    dlg = professionalFormDialog(page);
    await openProfessionalSchedule(page);
    await expect(dlg.getByTestId("prof-break-switch")).toBeChecked();
    await expect(dlg.getByTestId("prof-break-start")).toHaveValue("12:30");
    await expect(dlg.getByTestId("prof-break-end")).toHaveValue("13:30");
    await expect(dlg.getByTestId("prof-break-name")).toHaveValue("Lunch");
    await expect(dlg.getByTestId("prof-break-day-sat")).toHaveAttribute("aria-pressed", "true");
    await expect(dlg.getByTestId("prof-break-day-fri")).toHaveAttribute("aria-pressed", "false");

    // Switch it off: it is removed.
    await setSwitch(dlg.getByTestId("prof-break-switch"), false);
    await dlg.getByTestId("prof-save").click();
    await expect(dlg).toBeHidden({ timeout: 20_000 });
    expect((await professionalOf(request, saved.id)).dailyBreak).toBeNull();
  });

  // ── Criterio 4: el resumen del horario ───────────────────────────────────────────────────────

  test("AC4: el resumen del horario muestra el descanso", async ({ page, request }) => {
    const pro = await newProfessional(request);
    await putBreak(request, pro.id, lunch([1, 2, 3, 4, 5]));
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    await page.locator("#professionals-inline-search").fill(pro.name);
    await page.getByTestId(`prof-row-${pro.id}`).click();
    const dlg = professionalFormDialog(page);
    await expect(dlg.getByTestId("prof-schedule-summary")).toContainText("Lunch 12:00–13:00");

    // Without a name the summary falls back to «Break».
    await openProfessionalSchedule(page);
    await dlg.getByTestId("prof-break-name").fill("");
    await expect(dlg.getByTestId("prof-schedule-summary")).toContainText("Break 12:00–13:00");
    await setSwitch(dlg.getByTestId("prof-break-switch"), false);
    await expect(dlg.getByTestId("prof-schedule-summary")).not.toContainText("12:00–13:00");
  });

  // ── Criterio 5: la reserva online ────────────────────────────────────────────────────────────

  test("AC5: la reserva online no ofrece horarios que se solapen con el descanso, solo en sus días", async ({
    request,
  }) => {
    const pro = await newProfessional(request);
    await enableOnline(request, pro.id);
    // The break repeats only on tomorrow's weekday.
    await putBreak(request, pro.id, lunch([isoWeekday(TOMORROW)]));

    const withBreak = times(await publicDay(request, pro.id, TOMORROW));
    // The 60-minute service starting 11:00 ends exactly when the break starts: still offered.
    expect(withBreak).toContain("11:00");
    expect(withBreak).toContain("13:00"); // starts exactly when the break ends
    for (const blocked of ["11:30", "12:00", "12:30"]) expect(withBreak).not.toContain(blocked);

    // The next day is another weekday: nothing changes there.
    const other = times(await publicDay(request, pro.id, AFTER_TOMORROW));
    for (const free of ["11:30", "12:00", "12:30"]) expect(other).toContain(free);

    // Removing the break gives the times back.
    await putBreak(request, pro.id, { enabled: false });
    expect(times(await publicDay(request, pro.id, TOMORROW))).toContain("12:00");
  });

  // ── Criterio 6: el asistente ─────────────────────────────────────────────────────────────────

  test("AC6: el asistente tampoco ofrece horarios dentro del descanso", async ({ request }) => {
    const pro = await newProfessional(request);
    await putBreak(request, pro.id, lunch([isoWeekday(TOMORROW)]));

    const morning = optionLabels(
      await ask(request, `availability tomorrow morning for ${salon.serviceFullName} with ${pro.name}`),
    );
    expect(morning).toContain("11:00");
    expect(morning).not.toContain("11:30");

    const afternoon = optionLabels(
      await ask(request, `availability tomorrow afternoon for ${salon.serviceFullName} with ${pro.name}`),
    );
    expect(afternoon).toContain("13:00");
    for (const blocked of ["12:00", "12:30"]) expect(afternoon).not.toContain(blocked);
  });

  // ── Criterio 7: el calendario ────────────────────────────────────────────────────────────────

  /** Opens the week that has tomorrow and returns its column. */
  async function openWeekWithTomorrow(page: Page) {
    await page.goto("/app/calendar?view=week");
    const column = page.getByTestId(`calendar-day-col-${TOMORROW_KEY}`);
    await expect(page.getByTestId("calendar-range-label")).toBeVisible();
    // Sunday's tomorrow is the next week's Monday.
    if (TOMORROW_KEY === "mon") await page.getByRole("button", { name: "Next week" }).click();
    await expect(column).toBeVisible();
    return column;
  }

  test("AC7: el calendario muestra una franja rayada con el nombre solo con la profesional elegida y en sus días", async ({
    page,
    request,
  }) => {
    const ana = await newProfessional(request);
    await putBreak(request, ana.id, lunch([isoWeekday(TOMORROW)]));

    await loginAsDemo(page);
    await openWeekWithTomorrow(page);
    // Everyone: the columns mix professionals, so no strip.
    await expect(page.locator('[data-testid^="calendar-break-"]')).toHaveCount(0);

    await filterAgendaByProfessional(page, ana.name);
    const strip = page.getByTestId(`calendar-break-${TOMORROW_KEY}`);
    await expect(strip).toBeAttached();
    await expect(strip).toHaveAttribute("title", "Lunch");
    await expect(strip).toContainText("Lunch");
    // Only on the weekday it repeats on.
    await expect(page.locator('[data-testid^="calendar-break-"]')).toHaveCount(1);

    // Without a name the strip is called «Break».
    await putBreak(request, ana.id, lunch([isoWeekday(TOMORROW)], { label: null }));
    await page.reload();
    await filterAgendaByProfessional(page, ana.name);
    await expect(page.getByTestId(`calendar-break-${TOMORROW_KEY}`)).toHaveAttribute("title", "Break");
  });

  // ── Criterio 8: agendar dentro del descanso desde el calendario ──────────────────────────────

  test("AC8: agendar dentro del descanso avisa, pero se puede guardar", async ({ page, request }) => {
    const ana = await newProfessional(request);
    await putBreak(request, ana.id, lunch([isoWeekday(TOMORROW)]));

    await loginAsDemo(page);
    await page.goto("/app/calendar?view=week");
    await page.getByRole("button", { name: "New appointment" }).first().click();
    const dlg = bookingAppointmentDialog(page);
    await fillAppointmentDateIso(dlg, TOMORROW);
    await fillAppointmentTime(dlg, "12:30");
    await pickSearchableOption(page, "Professional", ana.name.slice(0, 9), new RegExp(ana.name));
    await pickSearchableOption(page, "Service", salon.serviceFullName.slice(0, 9), new RegExp(salon.serviceFullName));

    await expect(dlg.getByTestId("availability-warning")).toContainText("inside the professional's break");
    await expect(dlg.getByTestId("availability-warning")).toContainText("Lunch 12:00–13:00");
    // A time outside the break shows no such warning.
    await fillAppointmentTime(dlg, "14:00");
    await expect(dlg.getByTestId("availability-warning")).toHaveCount(0);

    // Back inside the break: it still saves.
    await fillAppointmentTime(dlg, "12:30");
    await dlg.getByRole("button", { name: "Save" }).click();
    await expect(dlg).toBeHidden({ timeout: 15_000 });
    const from = new Date(`${addDays(TOMORROW, -1)}T00:00:00Z`).toISOString();
    const to = new Date(`${addDays(TOMORROW, 2)}T00:00:00Z`).toISOString();
    const res = await request.get(
      `${API_BASE}/api/appointments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&professionalId=${ana.id}`,
      { headers: authHeaders(token) },
    );
    expect(res.ok(), await res.text()).toBeTruthy();
    expect(await res.json()).toHaveLength(1);
  });

  // ── Criterio 9: español, tema oscuro y móvil ─────────────────────────────────────────────────

  test("AC9: el bloque está en español con ejemplos en los mensajes", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    // The login helper forces English on every load, so switch with the app's own language buttons.
    await page.getByRole("group", { name: "Language" }).first().getByRole("button", { name: /^es$/i }).click();
    await page.getByTestId("catalog-new-button").click();
    await page.locator("#prof-name").fill(`E2E Es ${SUFFIX}`);
    await page.getByTestId("prof-schedule-toggle").click();

    const block = page.getByTestId("prof-break-block");
    await expect(block).toContainText("Descanso diario");
    await setSwitch(page.getByTestId("prof-break-switch"), true);
    await expect(block).toContainText("Descanso desde");
    await expect(block).toContainText("Se repite los días");
    await expect(page.getByTestId("prof-break-day-mon")).toHaveText("L");
    await page.getByTestId("prof-break-end").fill("11:00");
    await page.getByTestId("prof-save").click();
    await expect(page.locator("#prof-break-time-err")).toContainText("12:00 a 13:00");
  });

  test("AC9: en el tema oscuro el bloque se ve y se maneja igual", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("femme-theme", "dark"));
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    await page.getByRole("button", { name: "+ New professional" }).click();
    const dlg = professionalFormDialog(page);
    await openProfessionalSchedule(page);
    await setSwitch(dlg.getByTestId("prof-break-switch"), true);
    const monday = dlg.getByTestId("prof-break-day-mon");
    const saturday = dlg.getByTestId("prof-break-day-sat");
    await expect(monday).toBeVisible();
    // A pressed day and an unpressed one must look different (background changes with the state).
    const bg = (l: ReturnType<Page["getByTestId"]>) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await bg(monday)).not.toBe(await bg(saturday));
    await saturday.click();
    await expect(saturday).toHaveAttribute("aria-pressed", "true");
  });

  test("AC9: en el móvil los controles miden al menos 44 px y no hay desbordes horizontales", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await loginAsDemo(page);
    await page.goto("/app/professionals");
    await page.getByTestId("catalog-new-button").click();
    const dlg = professionalFormDialog(page);
    await openProfessionalSchedule(page);
    await setSwitch(dlg.getByTestId("prof-break-switch"), true);

    for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) {
      const box = (await dlg.getByTestId(`prof-break-day-${d}`).boundingBox())!;
      expect(box.width, d).toBeGreaterThanOrEqual(44);
      expect(box.height, d).toBeGreaterThanOrEqual(44);
    }
    const block = dlg.getByTestId("prof-break-block");
    await block.scrollIntoViewIfNeeded();
    const overflow = await block.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const blockBox = (await block.boundingBox())!;
    expect(blockBox.x + blockBox.width).toBeLessThanOrEqual(375);
  });
});
