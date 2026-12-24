import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  API_BASE,
  authHeaders,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  type SeededSalon,
} from "../fixtures/api";
import { businessTomorrow, workingWeek } from "../fixtures/assistant";
import { loginAs, loginAsDemo } from "../fixtures/auth";
import { createProfessional } from "../fixtures/commissions";
import {
  addDays,
  createClosureApi,
  createProfessionalWithLogin,
  createTimeOffApi,
  deleteClosureApi,
  deleteTimeOffApi,
} from "../fixtures/booking";
import {
  bookingAppointmentDialog,
  fillAppointmentDateIso,
  fillAppointmentTime,
  filterAgendaByProfessional,
  pickSearchableOption,
} from "../fixtures/ui";

// HU-RSV-01 · A1b: los bloqueos en el calendario
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (el resto está en rsv-01-ausencias-y-cierres.spec.ts):
//  1/2 «Bloquear horario» desde el calendario ... ausencia de una profesional o cierre del salón
//  4   calendario ........................... sombreado con su motivo (administradora) o «No disponible» (profesional)
//  5   agenda manual ........................ confirmación «¿Agendar igual?» al agendar sobre un bloqueo; sin bloqueo no pregunta
//  7   permisos ............................. el botón es solo de la administradora; la profesional ve solo lo suyo
//
// El navegador usa la zona del salón para que «mañana» sea el mismo día en pantalla y en el servidor.
// Todo bloqueo que crea un test se borra al terminar: afectan a los demás specs que usan la agenda.

test.use({ timezoneId: "America/Asuncion" });
test.describe.configure({ mode: "serial" });

const SUFFIX = String(Date.now()).slice(-7);
const TOMORROW = businessTomorrow();
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const TOMORROW_KEY = WEEKDAYS[new Date(`${TOMORROW}T12:00:00Z`).getUTCDay()];

test.describe("HU-RSV-01 · Bloqueos en el calendario", () => {
  let token: string;
  let salon: SeededSalon;
  let n = 0;
  const cleanup: Array<() => Promise<unknown>> = [];

  test.beforeAll(async ({ request }) => {
    token = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, token);
  });

  test.afterEach(async () => {
    for (const fn of cleanup.splice(0)) await fn().catch(() => undefined);
  });

  async function newProfessional(request: APIRequestContext) {
    const pro = await createProfessional(request, token, `E2E Cal ${SUFFIX} ${++n}`);
    await putProfessionalSchedules(request, token, pro.id, workingWeek());
    return pro;
  }

  /** Opens the week that has tomorrow and returns its column. */
  async function openWeekWithTomorrow(page: Page) {
    await page.goto("/app/calendar?view=week");
    const column = page.getByTestId(`calendar-day-col-${TOMORROW_KEY}`);
    const next = page.getByRole("button", { name: "Next week" });
    await expect(page.getByTestId("calendar-range-label")).toBeVisible();
    // Sunday's tomorrow is the next week's Monday.
    if (TOMORROW_KEY === "mon") await next.click();
    await expect(column).toBeVisible();
    return column;
  }

  // ── Criterio 4: el calendario sombrea los bloqueos ──────────────────────────────────────────

  test("AC4: la administradora ve la ausencia sombreada con su motivo al filtrar por la profesional", async ({
    page,
    request,
  }) => {
    const ana = await newProfessional(request);
    const t = await createTimeOffApi(request, token, {
      professionalId: ana.id,
      allDay: true,
      startDate: TOMORROW,
      endDate: TOMORROW,
      reason: "VACATION",
    });
    cleanup.push(() => deleteTimeOffApi(request, token, t.id));

    await loginAsDemo(page);
    await openWeekWithTomorrow(page);
    // Everyone: the absence is listed, but not shaded (the column mixes professionals).
    await expect(page.getByTestId(`calendar-block-absence-${t.id}`)).toContainText(ana.name);
    await expect(page.getByTestId(`calendar-block-absence-${t.id}`)).toContainText("Vacation");
    await expect(page.locator(`[data-testid^="calendar-block-shade-absence-${t.id}-"]`)).toHaveCount(0);

    await filterAgendaByProfessional(page, ana.name);
    const shade = page.getByTestId(`calendar-block-shade-absence-${t.id}-${TOMORROW_KEY}`);
    await expect(shade).toBeAttached();
    await expect(shade).toHaveAttribute("title", /Vacation/);
  });

  test("AC4: un cierre del salón se sombrea para todas las profesionales", async ({ page, request }) => {
    const closure = await createClosureApi(request, token, {
      allDay: true,
      startDate: TOMORROW,
      endDate: TOMORROW,
      reason: "OTHER",
    });
    cleanup.push(() => deleteClosureApi(request, token, closure.id));

    await loginAsDemo(page);
    await openWeekWithTomorrow(page);
    await expect(page.getByTestId(`calendar-block-closure-${closure.id}`)).toContainText("Whole salon");
    await expect(page.getByTestId(`calendar-block-shade-closure-${closure.id}-${TOMORROW_KEY}`)).toBeAttached();
  });

  test("AC4: en la vista del día los bloqueos aparecen arriba de la lista", async ({ page, request }) => {
    const ana = await newProfessional(request);
    const t = await createTimeOffApi(request, token, {
      professionalId: ana.id,
      allDay: false,
      startAt: new Date(`${TOMORROW}T13:00:00Z`).toISOString(), // 10:00 in Asunción
      endAt: new Date(`${TOMORROW}T15:30:00Z`).toISOString(),
      reason: "TRAINING",
    });
    cleanup.push(() => deleteTimeOffApi(request, token, t.id));

    await loginAsDemo(page);
    await page.goto("/app/calendar");
    await page.getByRole("button", { name: "Next day" }).click();
    const row = page.getByTestId(`calendar-block-absence-${t.id}`);
    await expect(row).toContainText("Training");
    await expect(row).toContainText(/10:00.*12:30/);
  });

  test("AC4+7: la profesional solo ve «No disponible» de lo suyo y de los cierres, sin motivo", async ({
    page,
    request,
  }) => {
    const email = `cal-${SUFFIX}-${++n}@example.com`;
    const pro = await createProfessionalWithLogin(request, token, `E2E CalPro ${SUFFIX}`, email);
    const other = await newProfessional(request);
    const mine = await createTimeOffApi(request, token, { professionalId: pro.id, allDay: true, startDate: TOMORROW, endDate: TOMORROW, reason: "VACATION" });
    const theirs = await createTimeOffApi(request, token, { professionalId: other.id, allDay: true, startDate: TOMORROW, endDate: TOMORROW, reason: "LEAVE" });
    const closure = await createClosureApi(request, token, { allDay: true, startDate: TOMORROW, endDate: TOMORROW, reason: "OTHER" });
    cleanup.push(
      () => deleteTimeOffApi(request, token, mine.id),
      () => deleteTimeOffApi(request, token, theirs.id),
      () => deleteClosureApi(request, token, closure.id),
    );

    await loginAs(page, pro.email, pro.password);
    await openWeekWithTomorrow(page);

    const own = page.getByTestId(`calendar-block-absence-${mine.id}`);
    await expect(own).toContainText("Not available");
    await expect(own).not.toContainText("Vacation");
    await expect(page.getByTestId(`calendar-block-closure-${closure.id}`)).toContainText("Not available");
    await expect(page.getByTestId(`calendar-block-absence-${theirs.id}`)).toHaveCount(0);
    await expect(page.getByTestId("calendar-block-time")).toHaveCount(0); // not hers to manage
  });

  // ── Criterios 1 y 2: «Bloquear horario» ─────────────────────────────────────────────────────

  test("AC1: «Bloquear horario» carga una ausencia desde el calendario y se ve al instante", async ({
    page,
    request,
  }) => {
    const ana = await newProfessional(request);
    await loginAsDemo(page);
    await openWeekWithTomorrow(page);
    await filterAgendaByProfessional(page, ana.name);

    await page.getByTestId("calendar-block-time").click();
    const dlg = page.getByTestId("time-off-form");
    // The professional chosen in the agenda comes preselected.
    await expect(dlg.getByLabel("Professional", { exact: true })).toHaveValue(/\d+/);
    await dlg.getByLabel("From (day)").fill(TOMORROW);
    await dlg.getByLabel("Until (day, included)").fill(TOMORROW);
    await dlg.getByLabel("Reason").selectOption("LEAVE");
    await page.getByTestId("time-off-save").click();

    await expect(page.getByTestId("calendar-block-saved")).toBeVisible();
    const shade = page.locator(`[data-testid^="calendar-block-shade-absence-"][data-testid$="-${TOMORROW_KEY}"]`);
    await expect(shade.first()).toBeAttached();
    const list = (await (await request.get(`${API_BASE}/api/time-off`, { headers: authHeaders(token) })).json()) as Array<{ id: number; professionalName: string }>;
    const created = list.find((a) => a.professionalName === ana.name)!;
    expect(created).toBeTruthy();
    cleanup.push(() => deleteTimeOffApi(request, token, created.id));
  });

  test("AC2: desde el calendario también se puede elegir «Todo el salón» (no pide profesional)", async ({
    page,
  }) => {
    await loginAsDemo(page);
    await page.goto("/app/calendar");
    await page.getByTestId("calendar-block-time").click();
    const dlg = page.getByTestId("time-off-form");
    await expect(dlg.getByLabel("Professional", { exact: true })).toBeVisible();
    await dlg.getByLabel("Applies to").selectOption("closure");
    await expect(dlg.getByLabel("Professional", { exact: true })).toHaveCount(0);
  });

  // ── Criterio 5: agendar sobre un bloqueo ────────────────────────────────────────────────────

  async function bookFromTheForm(page: Page, proName: string, hhmm: string) {
    await page.goto("/app/calendar?view=week");
    await page.getByRole("button", { name: "New appointment" }).first().click();
    const dlg = bookingAppointmentDialog(page);
    await fillAppointmentDateIso(dlg, TOMORROW);
    await fillAppointmentTime(dlg, hhmm);
    await pickSearchableOption(page, "Professional", proName.slice(0, 9), new RegExp(proName));
    await pickSearchableOption(page, "Service", salon.serviceFullName.slice(0, 9), new RegExp(salon.serviceFullName));
    await dlg.getByRole("button", { name: "Save" }).click();
    return dlg;
  }

  const appointmentsOf = async (request: APIRequestContext, professionalId: number) => {
    const from = new Date(`${addDays(TOMORROW, -1)}T00:00:00Z`).toISOString();
    const to = new Date(`${addDays(TOMORROW, 2)}T00:00:00Z`).toISOString();
    const res = await request.get(
      `${API_BASE}/api/appointments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&professionalId=${professionalId}`,
      { headers: authHeaders(token) },
    );
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()) as Array<{ id: number }>;
  };

  test("AC5: agendar sobre la ausencia de una profesional pide confirmar; «Volver» no agenda y «Agendar igual» sí", async ({
    page,
    request,
  }) => {
    const ana = await newProfessional(request);
    const t = await createTimeOffApi(request, token, { professionalId: ana.id, allDay: true, startDate: TOMORROW, endDate: TOMORROW, reason: "VACATION" });
    cleanup.push(() => deleteTimeOffApi(request, token, t.id));

    await loginAsDemo(page);
    const dlg = await bookFromTheForm(page, ana.name, "14:30");

    const confirm = page.getByRole("dialog").filter({ hasText: "Time not available" });
    await expect(confirm).toContainText("This professional is marked away: Vacation.");
    await expect(confirm).toContainText("Book anyway?");
    await confirm.getByRole("button", { name: "Go back" }).click();
    expect(await appointmentsOf(request, ana.id)).toHaveLength(0); // nothing was booked

    await dlg.getByRole("button", { name: "Save" }).click();
    await page.getByRole("dialog").filter({ hasText: "Time not available" }).getByRole("button", { name: "Book anyway" }).click();
    await expect(dlg).toBeHidden({ timeout: 15_000 });
    expect(await appointmentsOf(request, ana.id)).toHaveLength(1);
  });

  test("AC5: sobre un cierre del salón también pregunta, sin nombrar el motivo (HU-130)", async ({ page, request }) => {
    const ana = await newProfessional(request);
    const closure = await createClosureApi(request, token, { allDay: true, startDate: TOMORROW, endDate: TOMORROW, reason: "TRAINING" });
    cleanup.push(() => deleteClosureApi(request, token, closure.id));

    await loginAsDemo(page);
    await bookFromTheForm(page, ana.name, "11:00");
    await expect(page.getByRole("dialog").filter({ hasText: "Time not available" })).toContainText(
      "The salon is marked as not available at that time.",
    );
    await expect(page.getByRole("dialog").filter({ hasText: "Time not available" })).not.toContainText("Training");
  });

  test("AC5: fuera del bloqueo (otra hora u otra profesional) no pregunta nada", async ({ page, request }) => {
    const ana = await newProfessional(request);
    const beto = await newProfessional(request);
    const t = await createTimeOffApi(request, token, {
      professionalId: ana.id,
      allDay: false,
      startAt: new Date(`${TOMORROW}T13:00:00Z`).toISOString(), // 10:00–12:00 in Asunción
      endAt: new Date(`${TOMORROW}T15:00:00Z`).toISOString(),
      reason: "LEAVE",
    });
    cleanup.push(() => deleteTimeOffApi(request, token, t.id));

    await loginAsDemo(page);
    // Ana, but after her absence ends.
    let dlg = await bookFromTheForm(page, ana.name, "12:00");
    await expect(dlg).toBeHidden({ timeout: 15_000 });
    // Beto at the time Ana is away.
    dlg = await bookFromTheForm(page, beto.name, "10:30");
    await expect(dlg).toBeHidden({ timeout: 15_000 });
    expect(await appointmentsOf(request, ana.id)).toHaveLength(1);
    expect(await appointmentsOf(request, beto.id)).toHaveLength(1);
  });
});
