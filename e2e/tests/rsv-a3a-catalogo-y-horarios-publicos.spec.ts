import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
  createAppointmentApi,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { workingWeek } from "../fixtures/assistant";
import {
  NEUTRAL_PUBLIC_BOOKING,
  ONLINE_BOOKING_FLAG,
  addDays,
  createClosureApi,
  createTimeOffApi,
  deleteClosureApi,
  deleteTimeOffApi,
  getPublicBooking,
  getPublicDay,
  getPublicDays,
  putBookingCatalogApi,
  putBookingSettingsApi,
  resetBookingSettings,
  salonToday,
  setBookingFlagGlobally,
  uniqueSlug,
  type PublicSlot,
} from "../fixtures/booking";

// HU-RSV-03 y HU-RSV-04 · Página pública: catálogo y horarios (A3a: API; la pantalla llega con A3b)
// requirements/user_stories/Especificacion_Reserva_Online_y_Ficha_Tecnica.md
//
// Cobertura por criterio (el API se llama SIN sesión, como una clienta):
// RSV-03
//  3 servicios ........... agrupados por categoría, solo los reservables; por ahora solo el NOMBRE (sin precio ni duración)
//  4 profesionales ....... solo las que hacen ese servicio y están habilitadas; «Cualquiera» según el salón (sin foto por ahora)
//  5 sin datos sensibles . lista blanca de campos; dirección y teléfono solo si el salón los muestra
//  6 estados neutros ..... los horarios de un salón no disponible responden igual que la dirección inexistente
//  (1, 2, 7, 8 son de la pantalla: A3b)
//  Seguridad: sin caché; el límite de tasa por IP se prueba en JUnit (PublicBookingRateLimitIntegrationTest), porque
//  el e2e comparte una sola IP y lo tiene levantado.
// RSV-04
//  1 días del rango ...... máximo 14 días, con su cantidad de horarios libres
//  2 horarios del día .... duración del servicio, paso, anticipación mínima, horizonte, turnos, ausencias y cierres
//  3 lo antes posible .... `earliest` en la respuesta de días
//  4 «Cualquiera» ........ asigna a la profesional libre con menos turnos ese día (D6) y la informa en cada horario
//  5 sin horarios ........ `nextWithSlots`: el siguiente día con disponibilidad
//  6 eficiencia .......... la carga única de turnos está en JUnit (AvailabilityServiceTest); acá se mide el tiempo
//  7 zona horaria ........ `startAt` ISO y `time` en hora local del salón

test.describe.configure({ mode: "serial" });

const TENANT_ID = 1;
// Seeded service lasts 60 minutes; working week 09:00-17:00 every day → starts 09:00 … 16:00 (15 at step 30).
const SLOTS_PER_DAY_STEP_30 = 15;

test.describe("HU-RSV-03/04 · Catálogo y horarios públicos", () => {
  let token: string;
  let salon: SeededSalon;
  let otherProfessionalId: number;
  let notBookableServiceId: number;
  let slug: string;
  let tomorrow: string;

  const put = (request: APIRequestContext, changes: Record<string, unknown>) =>
    putBookingSettingsApi(request, token, changes);

  const day = async (request: APIRequestContext, q: { professionalId?: number | null; date: string; serviceId?: number }) => {
    const res = await getPublicDay(request, slug, { serviceId: q.serviceId ?? salon.serviceId, ...q });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as { available: boolean; date: string; slots: PublicSlot[]; nextWithSlots?: PublicSlot };
  };
  const days = async (request: APIRequestContext, q: { professionalId?: number | null; from: string; to: string }) => {
    const res = await getPublicDays(request, slug, { serviceId: salon.serviceId, ...q });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as { available: boolean; days: Array<{ date: string; freeSlots: number }>; earliest?: PublicSlot };
  };

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);

    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    // A second professional who does the same service, and a service that is NOT offered online.
    const other = await apiPostJson<{ id: number }>(request, token, "/api/professionals", {
      fullName: `E2E Otra ${Date.now()}`,
      phone: null,
      email: null,
      photoDataUrl: null,
    });
    otherProfessionalId = other.id;
    await putProfessionalSchedules(request, token, otherProfessionalId, workingWeek());
    const hidden = await apiPostJson<{ id: number }>(request, token, "/api/services", {
      name: `E2E Oculto ${Date.now()}`,
      categoryId: salon.categoryId,
      priceMinor: 70000,
      durationMinutes: 30,
    });
    notBookableServiceId = hidden.id;

    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [
        { id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] },
        { id: otherProfessionalId, bookable: true, serviceIds: [salon.serviceId] },
      ],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();

    slug = uniqueSlug("pub");
    const res = await put(request, {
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
    tomorrow = addDays(salonToday(), 1);
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await setBookingFlagGlobally(request, false);
  });

  // ── RSV-03 ─────────────────────────────────────────────────────────────────────────────────

  test("RSV-03 AC3/4: el catálogo agrupa por categoría, ofrece solo lo reservable y las profesionales que lo hacen", async ({
    request,
  }) => {
    const res = await getPublicBooking(request, slug);
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = (await res.json()) as {
      categories: Array<{ name: string; services: Array<{ id: number; name: string; professionals: Array<{ id: number; name: string }> }> }>;
    };

    const mine = body.categories.find((c) => c.services.some((s) => s.id === salon.serviceId));
    expect(mine, "la categoría del servicio reservable").toBeTruthy();
    const ids = body.categories.flatMap((c) => c.services.map((s) => s.id));
    expect(ids).toContain(salon.serviceId);
    expect(ids).not.toContain(notBookableServiceId); // no marcado como reservable online

    const svc = mine!.services.find((s) => s.id === salon.serviceId)!;
    expect(svc.name).toBe(salon.serviceFullName);
    expect(svc.professionals.map((p) => p.id).sort()).toEqual([salon.professionalId, otherProfessionalId].sort());
  });

  test("RSV-03 AC4: «Cualquiera» sigue al interruptor del salón", async ({ request }) => {
    const before = (await (await getPublicBooking(request, slug)).json()) as { anyProfessionalAllowed: boolean };
    expect(before.anyProfessionalAllowed).toBe(false);
    expect((await put(request, { allowAnyProfessional: true })).ok()).toBeTruthy();
    const after = (await (await getPublicBooking(request, slug)).json()) as { anyProfessionalAllowed: boolean };
    expect(after.anyProfessionalAllowed).toBe(true);
    await put(request, { allowAnyProfessional: false });
  });

  test("RSV-03 AC4: una profesional apagada para la reserva online o sin ese servicio no se ofrece", async ({ request }) => {
    const res = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [
        { id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] },
        { id: otherProfessionalId, bookable: false, serviceIds: [] },
      ],
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    const body = (await (await getPublicBooking(request, slug)).json()) as {
      categories: Array<{ services: Array<{ id: number; professionals: Array<{ id: number }> }> }>;
    };
    const svc = body.categories.flatMap((c) => c.services).find((s) => s.id === salon.serviceId)!;
    expect(svc.professionals.map((p) => p.id)).toEqual([salon.professionalId]);

    // Pedir horarios de la que no se ofrece: no existe para la página pública.
    const q = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: otherProfessionalId, date: tomorrow });
    expect(q.status()).toBe(404);
    expect(await q.text()).toContain("BOOKING_PROFESSIONAL_NOT_FOUND");

    await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [
        { id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] },
        { id: otherProfessionalId, bookable: true, serviceIds: [salon.serviceId] },
      ],
    });
  });

  test("RSV-03 AC3: un servicio no reservable o inexistente no tiene horarios", async ({ request }) => {
    for (const serviceId of [notBookableServiceId, 999_999_999]) {
      const res = await getPublicDay(request, slug, { serviceId, professionalId: salon.professionalId, date: tomorrow });
      expect(res.status(), String(serviceId)).toBe(404);
      expect(await res.text()).toContain("BOOKING_SERVICE_NOT_FOUND");
    }
  });

  test("RSV-03 AC5: sin dirección ni teléfono ni precios ni duración, salvo que el salón los muestre", async ({ request }) => {
    const raw = await (await getPublicBooking(request, slug)).text();
    const body = JSON.parse(raw) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["anyProfessionalAllowed", "available", "businessName", "categories", "horizonDays", "today", "whatsappNotices"]);
    for (const forbidden of ["price", "duration", "commission", "photo", "logo", "email", "ruc"]) {
      expect(raw.toLowerCase(), forbidden).not.toContain(forbidden);
    }

    // Con «mostrar dirección y teléfono» aparecen (solo esos dos campos nuevos).
    const profile = await request.get(`${API_BASE}/api/business-profile`, { headers: authHeaders(token) });
    const hasAddress = profile.ok() && Boolean(((await profile.json()) as { address?: string | null }).address);
    expect((await put(request, { showAddress: true, showPhone: true })).ok()).toBeTruthy();
    const shown = (await (await getPublicBooking(request, slug)).json()) as Record<string, unknown>;
    if (hasAddress) {
      expect(typeof shown.address).toBe("string");
    }
    expect(Object.keys(shown).every((k) => ["address", "phone", "anyProfessionalAllowed", "available", "businessName", "categories", "horizonDays", "today", "welcomeMessage", "whatsappNotices", "cancelPolicyText"].includes(k))).toBe(true);
    await put(request, { showAddress: false, showPhone: false });
  });

  test("RSV-03 AC6 (RT-01): los horarios de un salón no disponible responden igual que una dirección inexistente", async ({
    request,
  }) => {
    const ghost = await getPublicDays(request, "no-existe-este-salon", { serviceId: salon.serviceId, from: tomorrow, to: tomorrow });
    expect(ghost.status()).toBe(200);
    expect(await ghost.json()).toEqual(NEUTRAL_PUBLIC_BOOKING);
    const ghostDay = await getPublicDay(request, "no-existe-este-salon", { serviceId: salon.serviceId, date: tomorrow });
    expect(await ghostDay.json()).toEqual(NEUTRAL_PUBLIC_BOOKING);

    expect((await put(request, { acceptingBookings: false })).ok()).toBeTruthy();
    const closed = await getPublicDays(request, slug, { serviceId: salon.serviceId, from: tomorrow, to: tomorrow });
    expect(closed.status()).toBe(200);
    expect(await closed.json()).toEqual(NEUTRAL_PUBLIC_BOOKING);
    const closedDay = await getPublicDay(request, slug, { serviceId: salon.serviceId, date: tomorrow });
    expect(await closedDay.json()).toEqual(NEUTRAL_PUBLIC_BOOKING);
    expect((await put(request, { acceptingBookings: true })).ok()).toBeTruthy();
  });

  // ── RSV-04 ─────────────────────────────────────────────────────────────────────────────────

  test("RSV-04 AC1: los días del rango traen su cantidad de horarios libres, sin sesión y sin caché", async ({ request }) => {
    const res = await getPublicDays(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      from: tomorrow,
      to: addDays(tomorrow, 2),
    });
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = (await res.json()) as { days: Array<{ date: string; freeSlots: number }> };
    expect(body.days.map((d) => d.date)).toEqual([tomorrow, addDays(tomorrow, 1), addDays(tomorrow, 2)]);
    expect(body.days.every((d) => d.freeSlots === SLOTS_PER_DAY_STEP_30)).toBe(true);
  });

  test("RSV-04 AC1: el rango admite como máximo 14 días", async ({ request }) => {
    const ok = await getPublicDays(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, from: tomorrow, to: addDays(tomorrow, 13) });
    expect(ok.status()).toBe(200);
    expect(((await ok.json()) as { days: unknown[] }).days).toHaveLength(14);

    for (const to of [addDays(tomorrow, 14), addDays(tomorrow, -1)]) {
      const bad = await getPublicDays(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, from: tomorrow, to });
      expect(bad.status(), to).toBe(400);
      expect(await bad.text()).toContain("BOOKING_INVALID_RANGE");
    }
  });

  test("RSV-04 AC2: los horarios del día usan la duración del servicio (60 min en una jornada 09:00-17:00)", async ({ request }) => {
    const r = await day(request, { professionalId: salon.professionalId, date: tomorrow });
    const times = r.slots.map((s) => s.time);
    expect(times[0]).toBe("09:00");
    expect(times[times.length - 1]).toBe("16:00"); // la última que entra entera
    expect(times).toHaveLength(SLOTS_PER_DAY_STEP_30);
    expect(r.slots.every((s) => s.professionalId === salon.professionalId)).toBe(true);
  });

  test("RSV-04 AC2: el paso del salón cambia la grilla", async ({ request }) => {
    expect((await put(request, { stepMinutes: 60 })).ok()).toBeTruthy();
    const hourly = await day(request, { professionalId: salon.professionalId, date: tomorrow });
    expect(hourly.slots.map((s) => s.time)).toEqual(["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]);
    expect((await put(request, { stepMinutes: 15 })).ok()).toBeTruthy();
    const quarter = await day(request, { professionalId: salon.professionalId, date: tomorrow });
    expect(quarter.slots.slice(0, 3).map((s) => s.time)).toEqual(["09:00", "09:15", "09:30"]);
    expect((await put(request, { stepMinutes: 30 })).ok()).toBeTruthy();
  });

  test("RSV-04 AC2: la anticipación mínima y el horizonte recortan lo que se ofrece", async ({ request }) => {
    expect((await put(request, { minNoticeHours: 168, horizonDays: 3 })).ok()).toBeTruthy();
    const res = await days(request, { professionalId: salon.professionalId, from: salonToday(), to: addDays(salonToday(), 10) });
    // Horizonte de 3 días: hoy y los 3 siguientes; con 7 días de anticipación no hay ningún horario.
    expect(res.days).toHaveLength(4);
    expect(res.days.every((d) => d.freeSlots === 0)).toBe(true);
    expect(res.earliest).toBeUndefined();

    // Un día fuera del horizonte tampoco ofrece nada.
    const far = await day(request, { professionalId: salon.professionalId, date: addDays(salonToday(), 20) });
    expect(far.slots).toEqual([]);

    expect((await put(request, { minNoticeHours: 0, horizonDays: 30 })).ok()).toBeTruthy();
  });

  test("RSV-04 AC2: un turno ocupado le quita sus horarios solo a esa profesional", async ({ request }) => {
    const free = await day(request, { professionalId: salon.professionalId, date: tomorrow });
    const first = free.slots[2]; // 10:00
    await createAppointmentApi(request, token, {
      clientId: null,
      professionalId: salon.professionalId,
      serviceId: salon.serviceId,
      startAt: first.startAt,
    });

    const busy = await day(request, { professionalId: salon.professionalId, date: tomorrow });
    const times = busy.slots.map((s) => s.time);
    // El turno de 60 min a las 10:00 ocupa 10:00-11:00: se caen 09:30, 10:00 y 10:30.
    expect(times).not.toContain("09:30");
    expect(times).not.toContain("10:00");
    expect(times).not.toContain("10:30");
    expect(times).toContain("09:00");
    expect(times).toContain("11:00");

    const other = await day(request, { professionalId: otherProfessionalId, date: tomorrow });
    expect(other.slots.map((s) => s.time)).toContain("10:00");
  });

  test("RSV-04 AC2: una ausencia y un cierre del salón quitan horarios (RSV-01)", async ({ request }) => {
    const target = addDays(tomorrow, 1);
    const away = await createTimeOffApi(request, token, {
      professionalId: otherProfessionalId,
      allDay: true,
      startDate: target,
      endDate: target,
      reason: "VACATION",
    });
    try {
      const gone = await day(request, { professionalId: otherProfessionalId, date: target });
      expect(gone.slots).toEqual([]);
      const still = await day(request, { professionalId: salon.professionalId, date: target });
      expect(still.slots.length).toBeGreaterThan(0);
    } finally {
      await deleteTimeOffApi(request, token, away.id);
    }

    const closure = await createClosureApi(request, token, { allDay: true, startDate: target, endDate: target, reason: "OTHER" });
    try {
      for (const professionalId of [salon.professionalId, otherProfessionalId]) {
        expect((await day(request, { professionalId, date: target })).slots, String(professionalId)).toEqual([]);
      }
    } finally {
      await deleteClosureApi(request, token, closure.id);
    }
  });

  test("RSV-04 AC3: «lo antes posible» es el primer horario libre", async ({ request }) => {
    const res = await days(request, { professionalId: salon.professionalId, from: tomorrow, to: addDays(tomorrow, 1) });
    expect(res.earliest).toBeDefined();
    expect(res.earliest!.professionalId).toBe(salon.professionalId);
    const all = await day(request, { professionalId: salon.professionalId, date: res.earliest!.date });
    expect(res.earliest!.startAt).toBe(all.slots[0].startAt);
  });

  test("RSV-04 AC4 (D6): «Cualquiera» exige que el salón lo permita y asigna a la profesional con menos turnos ese día", async ({
    request,
  }) => {
    const refused = await getPublicDay(request, slug, { serviceId: salon.serviceId, date: tomorrow });
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toContain("BOOKING_PROFESSIONAL_REQUIRED");

    expect((await put(request, { allowAnyProfessional: true })).ok()).toBeTruthy();
    // El día de mañana la primera ya tiene un turno (test anterior): a las 09:00 gana la otra, que tiene 0.
    const any = await day(request, { date: tomorrow });
    const nine = any.slots.find((s) => s.time === "09:00")!;
    expect(nine.professionalId).toBe(otherProfessionalId);
    expect(nine.professionalName.length).toBeGreaterThan(0);
    // Cada hora aparece una sola vez.
    expect(new Set(any.slots.map((s) => s.startAt)).size).toBe(any.slots.length);

    // Un día sin turnos: empatan en 0 y gana el id más bajo.
    const empty = await day(request, { date: addDays(tomorrow, 3) });
    expect(empty.slots[0].professionalId).toBe(Math.min(salon.professionalId, otherProfessionalId));
    expect((await put(request, { allowAnyProfessional: false })).ok()).toBeTruthy();
  });

  test("RSV-04 AC5: un día sin horarios indica el siguiente día con disponibilidad", async ({ request }) => {
    const target = addDays(tomorrow, 1);
    const closure = await createClosureApi(request, token, { allDay: true, startDate: target, endDate: target, reason: "OTHER" });
    try {
      const r = await day(request, { professionalId: salon.professionalId, date: target });
      expect(r.slots).toEqual([]);
      expect(r.nextWithSlots).toBeDefined();
      expect(r.nextWithSlots!.date).toBe(addDays(target, 1));
    } finally {
      await deleteClosureApi(request, token, closure.id);
    }
  });

  test("RSV-04 AC6: 14 días con varias profesionales responden en pocos segundos", async ({ request }) => {
    expect((await put(request, { allowAnyProfessional: true })).ok()).toBeTruthy();
    const started = Date.now();
    const res = await getPublicDays(request, slug, { serviceId: salon.serviceId, from: tomorrow, to: addDays(tomorrow, 13) });
    const elapsed = Date.now() - started;
    expect(res.status()).toBe(200);
    expect(elapsed, `tardó ${elapsed} ms`).toBeLessThan(3000);
    expect((await put(request, { allowAnyProfessional: false })).ok()).toBeTruthy();
  });

  test("RSV-04 AC7: `startAt` es un instante ISO y `time` la hora local del salón (America/Asuncion)", async ({ request }) => {
    const r = await day(request, { professionalId: salon.professionalId, date: addDays(tomorrow, 4) });
    for (const s of r.slots.slice(0, 5)) {
      expect(s.startAt).toMatch(/Z$/);
      const local = new Intl.DateTimeFormat("en-GB", {
        timeZone: "America/Asuncion",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(s.startAt));
      expect(local).toBe(s.time);
    }
  });
});
