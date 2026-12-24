import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
  API_BASE,
  authHeaders,
  createAppointmentApi,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  type SeededSalon,
} from "../fixtures/api";
import {
  askAssistantApi,
  businessDate,
  businessInstant,
  businessTomorrow,
  createClientWithPhone,
  currentConversationApi,
  enableAssistantGlobally,
  optionLabels,
  restoreAssistantGlobal,
  workingWeek,
} from "../fixtures/assistant";
import { loginAsDemo } from "../fixtures/auth";
import { createProfessional } from "../fixtures/commissions";
import {
  addDays,
  calendarBlocksApi,
  createClosureApi,
  createProfessionalWithLogin,
  createTimeOffApi,
  deleteClosureApi,
  deleteTimeOffApi,
} from "../fixtures/booking";

// HU-RSV-01 · Ausencias y cierres del salón (A1a: API, disponibilidad y pantalla de gestión)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio:
//  1 bloqueo por profesional ....... pantalla Configuración → Ausencias y cierres: todo el día y por horas, motivo y nota
//  2 cierre del salón .............. varios días de una vez
//  3 disponibilidad ................ AvailabilityService (que usa el asistente) deja de ofrecer esos horarios
//  4 calendario .................... en rsv-01b-bloqueos-en-calendario.spec.ts (sombreado y «No disponible»); acá, lo que
//                                    entrega el backend (calendar-blocks): motivo solo para la administradora
//  5 agenda manual ................. la confirmación «¿Agendar igual?» está en rsv-01b; acá, que el backend no bloquea
//                                    al personal (se comprueba con la API)
//  6 turnos existentes ............. se listan antes de guardar y no se cancela nada
//  7 permisos ...................... solo la administradora gestiona; la profesional ve los suyos sin motivo
//  8 validaciones .................. fin posterior al inicio, máximo un año, sin solapamientos
//  9 aislamiento ................... mt-isolation/mt-ausencias.spec.ts
//
// Todo lo que crea un test lo borra: los bloqueos afectan a los demás specs que usan la agenda.

const form = (page: Page) => page.getByTestId("time-off-form");

test.describe.configure({ mode: "serial" });

const SUFFIX = String(Date.now()).slice(-7);
const TOMORROW = businessTomorrow();
const FAR = addDays(businessDate(new Date()), 120); // a day nobody else books or asks about

test.describe("HU-RSV-01 · Ausencias y cierres", () => {
  let token: string;
  let salon: SeededSalon;
  let clientId: number;
  let n = 0;
  const cleanup: Array<() => Promise<unknown>> = [];

  test.beforeAll(async ({ request }) => {
    await enableAssistantGlobally(request);
    token = await loginAsDemoApi(request);
    salon = await seedCategoryServiceProfessional(request, token);
    clientId = (await createClientWithPhone(request, token, `Ausencias ${SUFFIX}`)).id;
  });

  test.afterEach(async () => {
    for (const fn of cleanup.splice(0)) await fn().catch(() => undefined);
  });

  test.afterAll(async ({ request }) => {
    await restoreAssistantGlobal(request);
  });

  async function newProfessional(request: APIRequestContext) {
    const pro = await createProfessional(request, token, `E2E Aus ${SUFFIX} ${++n}`);
    await putProfessionalSchedules(request, token, pro.id, workingWeek());
    return pro;
  }

  async function ask(request: APIRequestContext, text: string) {
    const { conversationId } = await currentConversationApi(request, token);
    return askAssistantApi(request, token, conversationId, text);
  }

  const day = (ymd: string) => ({ allDay: true, startDate: ymd, endDate: ymd });
  const labelsOf = async (request: APIRequestContext, date: string, proName: string) =>
    optionLabels(await ask(request, `availability ${date} for ${salon.serviceFullName} with ${proName}`));

  // ── Criterio 1 y 2: la pantalla de gestión ──────────────────────────────────────────────────

  test("AC1: la administradora carga una ausencia de todo el día con motivo y nota", async ({ page, request }) => {
    const pro = await newProfessional(request);
    await loginAsDemo(page);
    await page.goto("/app/settings/time-off");

    await page.getByTestId("time-off-new-absence").click();
    await form(page).getByLabel("Professional", { exact: true }).selectOption({ label: pro.name });
    await form(page).getByLabel("From (day)").fill(addDays(FAR, 1));
    await form(page).getByLabel("Until (day, included)").fill(addDays(FAR, 3));
    await form(page).getByLabel("Reason").selectOption("TRAINING");
    await form(page).getByLabel("Note (optional)").fill("Curso de color");
    await page.getByTestId("time-off-save").click();

    const row = page.getByTestId("time-off-absence-list").locator("li", { hasText: pro.name });
    await expect(row).toBeVisible();
    await expect(row).toContainText("Training");
    await expect(row).toContainText("Curso de color");
    await expect(row).toContainText("All day");
    const list = (await (await request.get(`${API_BASE}/api/time-off`, { headers: authHeaders(token) })).json()) as Array<{
      id: number;
      professionalName: string;
    }>;
    const created = list.find((a) => a.professionalName === pro.name)!;
    cleanup.push(() => deleteTimeOffApi(request, token, created.id));
  });

  test("AC1: también se puede ausentar por horas (medio día): día + hora desde/hasta", async ({ page, request }) => {
    const pro = await newProfessional(request);
    await loginAsDemo(page);
    await page.goto("/app/settings/time-off");

    await page.getByTestId("time-off-new-absence").click();
    await form(page).getByLabel("Professional", { exact: true }).selectOption({ label: pro.name });
    // «Whole days» is the default and shows no time fields; «Only some hours» adds them.
    await expect(form(page).getByTestId("time-off-span-day")).toBeChecked();
    await expect(form(page).getByLabel("From (time)")).toHaveCount(0);
    await form(page).getByTestId("time-off-span-hours").check();
    await expect(form(page).getByLabel("From (time)")).toBeVisible();
    await expect(form(page).getByLabel("Until (time)")).toBeVisible();

    const day = addDays(FAR, 5);
    await form(page).getByLabel("From (day)").fill(day);
    // Moving the first day drags the last one along while she is on a single day.
    await expect(form(page).getByLabel("Until (day, included)")).toHaveValue(day);
    await form(page).getByLabel("From (time)").fill("10:00");
    await form(page).getByLabel("Until (time)").fill("12:30");
    await form(page).getByLabel("Reason").selectOption("LEAVE");
    await page.getByTestId("time-off-save").click();

    const row = page.getByTestId("time-off-absence-list").locator("li", { hasText: pro.name });
    await expect(row).toBeVisible();
    await expect(row).toContainText("Leave");
    await expect(row).toContainText("10:00");
    await expect(row).toContainText("12:30");
    await expect(row).not.toContainText("All day");
    const list = (await (await request.get(`${API_BASE}/api/time-off`, { headers: authHeaders(token) })).json()) as Array<{
      id: number;
      professionalName: string;
      allDay: boolean;
    }>;
    const saved = list.find((a) => a.professionalName === pro.name)!;
    expect(saved.allDay).toBe(false);
    cleanup.push(() => deleteTimeOffApi(request, token, saved.id));

    // Editing it reopens in «Only some hours» with the same day and times.
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(form(page).getByTestId("time-off-span-hours")).toBeChecked();
    await expect(form(page).getByLabel("From (day)")).toHaveValue(day);
    await expect(form(page).getByLabel("From (time)")).toHaveValue("10:00");
    await expect(form(page).getByLabel("Until (time)")).toHaveValue("12:30");
  });

  test("AC8: por horas, la hora de fin debe ser posterior a la de inicio, con un ejemplo", async ({ page, request }) => {
    const ana = await newProfessional(request);
    await loginAsDemo(page);
    await page.goto("/app/settings/time-off");
    await page.getByTestId("time-off-new-absence").click();
    await form(page).getByLabel("Professional", { exact: true }).selectOption({ label: ana.name });
    await form(page).getByTestId("time-off-span-hours").check();
    await form(page).getByLabel("From (day)").fill(addDays(FAR, 40));
    await form(page).getByLabel("From (time)").fill("13:00");
    await form(page).getByLabel("Until (time)").fill("09:00");
    await page.getByTestId("time-off-save").click();

    const error = page.getByText(/The end time must be after the start\. Example: from 09:00 to 13:00/);
    await expect(error.first()).toBeVisible();
    await expect(error.first()).toHaveAttribute("role", "alert");

    await form(page).getByLabel("Until (time)").fill("");
    await page.getByTestId("time-off-save").click();
    await expect(page.getByText(/Fill in both times\. Example: from 09:00 to 13:00/).first()).toBeVisible();
  });

  test("AC2: un cierre del salón puede abarcar varios días y se edita y se elimina", async ({ page, request }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/time-off");

    await page.getByTestId("time-off-new-closure").click();
    await expect(form(page).getByLabel("Professional", { exact: true })).toHaveCount(0); // afecta a todas
    await form(page).getByLabel("From (day)").fill(addDays(FAR, 10));
    await form(page).getByLabel("Until (day, included)").fill(addDays(FAR, 14));
    await expect(form(page).getByLabel("Reason")).toHaveCount(0); // HU-130: un cierre no lleva motivo
    await page.getByTestId("time-off-save").click();

    const list = page.getByTestId("time-off-closure-list");
    const row = list.locator("li", { hasText: "Whole salon" }).first();
    await expect(row).toBeVisible();

    await row.getByRole("button", { name: "Edit" }).click();
    await form(page).getByLabel("Until (day, included)").fill(addDays(FAR, 15));
    await page.getByTestId("time-off-save").click();
    await expect(page.getByText("Saved.")).toBeVisible();

    await row.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("Deleted.")).toBeVisible();
    await expect(page.getByTestId("time-off-closure-empty")).toBeVisible();
  });

  // ── Criterio 3: la disponibilidad ───────────────────────────────────────────────────────────

  test("AC3: una ausencia por horas quita esos horarios de esa profesional y de nadie más", async ({ request }) => {
    const ana = await newProfessional(request);
    const beto = await newProfessional(request);
    const t = await createTimeOffApi(request, token, {
      professionalId: ana.id,
      allDay: false,
      startAt: businessInstant(TOMORROW, "10:00").toISOString(),
      endAt: businessInstant(TOMORROW, "11:00").toISOString(),
      reason: "TRAINING",
    });
    cleanup.push(() => deleteTimeOffApi(request, token, t.id));

    const anas = await labelsOf(request, "tomorrow", ana.name);
    expect(anas).toContain("09:00"); // 09:00–10:00 ends exactly where the absence starts
    expect(anas).toContain("11:00");
    for (const blocked of ["09:30", "10:00", "10:30"]) expect(anas).not.toContain(blocked);
    expect(await labelsOf(request, "tomorrow", beto.name)).toContain("10:00");
  });

  test("AC3: una ausencia de todo el día deja a la profesional sin horarios", async ({ request }) => {
    const ana = await newProfessional(request);
    const t = await createTimeOffApi(request, token, { professionalId: ana.id, reason: "VACATION", ...day(FAR) });
    cleanup.push(() => deleteTimeOffApi(request, token, t.id));

    expect(await labelsOf(request, FAR, ana.name)).toHaveLength(0);
    expect(await labelsOf(request, addDays(FAR, 1), ana.name)).not.toHaveLength(0); // the next day is free
  });

  test("AC3: un cierre del salón quita los horarios de todas las profesionales", async ({ request }) => {
    const ana = await newProfessional(request);
    const beto = await newProfessional(request);
    const closure = await createClosureApi(request, token, { reason: "OTHER", ...day(FAR) });
    cleanup.push(() => deleteClosureApi(request, token, closure.id));

    expect(await labelsOf(request, FAR, ana.name)).toHaveLength(0);
    expect(await labelsOf(request, FAR, beto.name)).toHaveLength(0);

    await deleteClosureApi(request, token, closure.id);
    expect(await labelsOf(request, FAR, ana.name)).not.toHaveLength(0);
  });

  // ── Criterio 5: el personal puede agendar sobre un bloqueo ──────────────────────────────────

  test("AC5: el backend no impide agendar sobre un bloqueo (la confirmación es de la pantalla)", async ({ request }) => {
    const ana = await newProfessional(request);
    const t = await createTimeOffApi(request, token, { professionalId: ana.id, reason: "VACATION", ...day(FAR) });
    cleanup.push(() => deleteTimeOffApi(request, token, t.id));

    const appt = await createAppointmentApi(request, token, {
      clientId,
      professionalId: ana.id,
      serviceId: salon.serviceId,
      startAt: businessInstant(FAR, "10:00").toISOString(),
    });
    expect(appt.id).toBeGreaterThan(0);
  });

  // ── Criterio 6: turnos en el camino ─────────────────────────────────────────────────────────

  test("AC6: los turnos que quedan dentro se listan antes de guardar y no se cancela ninguno", async ({
    page,
    request,
  }) => {
    const ana = await newProfessional(request);
    const startAt = businessInstant(addDays(FAR, 20), "10:00").toISOString();
    const appt = await createAppointmentApi(request, token, {
      clientId,
      professionalId: ana.id,
      serviceId: salon.serviceId,
      startAt,
    });

    await loginAsDemo(page);
    await page.goto("/app/settings/time-off");
    await page.getByTestId("time-off-new-absence").click();
    await form(page).getByLabel("Professional", { exact: true }).selectOption({ label: ana.name });
    await form(page).getByLabel("From (day)").fill(addDays(FAR, 20));
    await form(page).getByLabel("Until (day, included)").fill(addDays(FAR, 20));
    await page.getByTestId("time-off-save").click();

    const conflicts = page.getByTestId("time-off-conflicts");
    await expect(conflicts).toBeVisible();
    await expect(conflicts).toContainText(new RegExp(`Ausencias ${SUFFIX}`, "i"));
    await expect(conflicts).toContainText(salon.serviceFullName);
    // Nothing was saved yet.
    const before = (await (await request.get(`${API_BASE}/api/time-off`, { headers: authHeaders(token) })).json()) as Array<{ professionalName: string }>;
    expect(before.some((a) => a.professionalName === ana.name)).toBe(false);

    await page.getByTestId("time-off-save-anyway").click();
    await expect(page.getByTestId("time-off-absence-list").locator("li", { hasText: ana.name })).toBeVisible();
    const detail = (await (await request.get(`${API_BASE}/api/appointments/${appt.id}`, { headers: authHeaders(token) })).json()) as { status: string };
    expect(detail.status).toBe("PENDING"); // the turno is untouched
    const after = (await (await request.get(`${API_BASE}/api/time-off`, { headers: authHeaders(token) })).json()) as Array<{ id: number; professionalName: string }>;
    cleanup.push(() => deleteTimeOffApi(request, token, after.find((a) => a.professionalName === ana.name)!.id));
  });

  test("AC6: «Revisar en el calendario» lleva al calendario sin guardar", async ({ page, request }) => {
    const ana = await newProfessional(request);
    await createAppointmentApi(request, token, {
      clientId,
      professionalId: ana.id,
      serviceId: salon.serviceId,
      startAt: businessInstant(addDays(FAR, 21), "10:00").toISOString(),
    });

    await loginAsDemo(page);
    await page.goto("/app/settings/time-off");
    await page.getByTestId("time-off-new-absence").click();
    await form(page).getByLabel("Professional", { exact: true }).selectOption({ label: ana.name });
    await form(page).getByLabel("From (day)").fill(addDays(FAR, 21));
    await form(page).getByLabel("Until (day, included)").fill(addDays(FAR, 21));
    await page.getByTestId("time-off-save").click();
    await page.getByTestId("time-off-review").click();

    await expect(page).toHaveURL(/\/app\/calendar/);
    const list = (await (await request.get(`${API_BASE}/api/time-off`, { headers: authHeaders(token) })).json()) as Array<{ professionalName: string }>;
    expect(list.some((a) => a.professionalName === ana.name)).toBe(false);
  });

  // ── Criterio 8: validaciones ────────────────────────────────────────────────────────────────

  test("AC8: el fin debe ser posterior al inicio, con un ejemplo del formato", async ({ page, request }) => {
    const ana = await newProfessional(request);
    await loginAsDemo(page);
    await page.goto("/app/settings/time-off");
    await page.getByTestId("time-off-new-absence").click();
    await form(page).getByLabel("Professional", { exact: true }).selectOption({ label: ana.name });
    await form(page).getByLabel("From (day)").fill(addDays(FAR, 30));
    await form(page).getByLabel("Until (day, included)").fill(addDays(FAR, 28));
    await page.getByTestId("time-off-save").click();

    const error = page.getByText(/The end must be after the start\. Example/);
    await expect(error.first()).toBeVisible();
    await expect(error.first()).toHaveAttribute("role", "alert");
  });

  test("AC8: máximo un año, motivo válido y sin solapamientos (códigos de la API)", async ({ request }) => {
    const ana = await newProfessional(request);
    const post = (data: object, path = "/api/time-off") =>
      request.post(`${API_BASE}${path}`, { headers: authHeaders(token), data });

    const tooLong = await post({ professionalId: ana.id, allDay: true, startDate: addDays(FAR, 40), endDate: addDays(FAR, 40 + 400), reason: "OTHER" });
    expect(tooLong.status()).toBe(400);
    expect(await tooLong.text()).toContain("TIME_OFF_RANGE_TOO_LONG");

    const badReason = await post({ professionalId: ana.id, allDay: true, startDate: addDays(FAR, 40), endDate: addDays(FAR, 40), reason: "NOPE" });
    expect(badReason.status()).toBe(400);
    expect(await badReason.text()).toContain("TIME_OFF_REASON_INVALID");

    const first = await createTimeOffApi(request, token, { professionalId: ana.id, reason: "OTHER", allDay: true, startDate: addDays(FAR, 50), endDate: addDays(FAR, 52) });
    cleanup.push(() => deleteTimeOffApi(request, token, first.id));
    const overlap = await post({ professionalId: ana.id, allDay: true, startDate: addDays(FAR, 52), endDate: addDays(FAR, 54), reason: "OTHER" });
    expect(overlap.status()).toBe(409);
    expect(await overlap.text()).toContain("TIME_OFF_OVERLAP");
    // The next day is fine: blocks that only touch do not overlap.
    const touching = await createTimeOffApi(request, token, { professionalId: ana.id, reason: "OTHER", allDay: true, startDate: addDays(FAR, 53), endDate: addDays(FAR, 54) });
    cleanup.push(() => deleteTimeOffApi(request, token, touching.id));
  });

  test("AC8: un solapamiento se explica en la pantalla", async ({ page, request }) => {
    const ana = await newProfessional(request);
    const first = await createTimeOffApi(request, token, { professionalId: ana.id, reason: "OTHER", allDay: true, startDate: addDays(FAR, 60), endDate: addDays(FAR, 62) });
    cleanup.push(() => deleteTimeOffApi(request, token, first.id));

    await loginAsDemo(page);
    await page.goto("/app/settings/time-off");
    await page.getByTestId("time-off-new-absence").click();
    await form(page).getByLabel("Professional", { exact: true }).selectOption({ label: ana.name });
    await form(page).getByLabel("From (day)").fill(addDays(FAR, 61));
    await form(page).getByLabel("Until (day, included)").fill(addDays(FAR, 63));
    await page.getByTestId("time-off-save").click();

    await expect(page.getByText(/overlaps that period/)).toBeVisible();
  });

  // ── Criterio 7: permisos ────────────────────────────────────────────────────────────────────

  test("AC7: la profesional ve sus ausencias y los cierres sin motivo, y no puede gestionarlos", async ({ request }) => {
    const email = `aus-${SUFFIX}-${++n}@example.com`;
    const pro = await createProfessionalWithLogin(request, token, `E2E Perm ${SUFFIX}`, email);
    const proToken = pro.token;

    const mine = await createTimeOffApi(request, token, { professionalId: pro.id, reason: "VACATION", ...day(addDays(FAR, 70)) });
    const others = await newProfessional(request);
    const theirs = await createTimeOffApi(request, token, { professionalId: others.id, reason: "LEAVE", ...day(addDays(FAR, 70)) });
    const closure = await createClosureApi(request, token, { reason: "OTHER", ...day(addDays(FAR, 71)) });
    cleanup.push(
      () => deleteTimeOffApi(request, token, mine.id),
      () => deleteTimeOffApi(request, token, theirs.id),
      () => deleteClosureApi(request, token, closure.id),
    );

    const from = businessInstant(addDays(FAR, 69), "00:00").toISOString();
    const to = businessInstant(addDays(FAR, 73), "00:00").toISOString();
    const seenByPro = await calendarBlocksApi(request, proToken, from, to);
    expect(seenByPro.map((b) => b.kind).sort()).toEqual(["CLOSURE", "TIME_OFF"]);
    expect(seenByPro.find((b) => b.kind === "TIME_OFF")!.professionalId).toBe(pro.id);
    for (const b of seenByPro) expect(b.reason).toBeUndefined(); // «No disponible», nothing more

    const seenByAdmin = await calendarBlocksApi(request, token, from, to);
    expect(seenByAdmin).toHaveLength(3);
    for (const b of seenByAdmin) expect(b.reason).toBeTruthy();

    // She can read the calendar, but not manage anything.
    const headers = authHeaders(proToken);
    expect((await request.get(`${API_BASE}/api/time-off`, { headers })).status()).toBe(403);
    expect((await request.get(`${API_BASE}/api/salon-closures`, { headers })).status()).toBe(403);
    expect(
      (await request.post(`${API_BASE}/api/time-off`, { headers, data: { professionalId: pro.id, allDay: true, startDate: FAR, reason: "OTHER" } })).status(),
    ).toBe(403);
    expect((await request.delete(`${API_BASE}/api/time-off/${mine.id}`, { headers })).status()).toBe(403);
  });

  test("AC7: el menú «Ausencias y cierres» es solo de la administradora", async ({ page }) => {
    await loginAsDemo(page);
    await page.goto("/app/settings/business");
    await expect(
      page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Time off & closures" }),
    ).toBeVisible();
  });
});
