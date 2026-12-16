import { expect, test, type APIRequestContext } from "@playwright/test";

import { authHeaders, putProfessionalSchedules, setTenantFeatureFlag } from "../../fixtures/api";
import { workingWeek } from "../../fixtures/assistant";
import {
  NEUTRAL_PUBLIC_BOOKING,
  answerRequestApi,
  countOf,
  getShareApi,
  getShareQrApi,
  listRequestsApi,
  requestsCountApi,
  ONLINE_BOOKING_FLAG,
  addDays,
  cancelManage,
  confirmBooking,
  getManage,
  createClosureApi,
  deleteClosureApi,
  getPublicBooking,
  getPublicDay,
  getPublicDays,
  lastOtp,
  requestOtp,
  rescheduleManage,
  putBookingCatalogApi,
  putBookingSettingsApi,
  resetBookingSettings,
  salonToday,
  setBookingFlagGlobally,
  tokenOf,
  uniquePhone,
  uniqueSlug,
} from "../../fixtures/booking";
import { getMtWorld, mtLoginToken } from "../../fixtures/mt/world";

/**
 * mt-reservas-publico — RSV-03/04 (RT-02, RT-03): the public catalog and the free times of one salon
 * never mix with another's.
 *
 *  Two salons (A and B): the mt world's third tenant is suspended by design and cannot log in.
 *
 *  1. Each address lists only its own salon's services and professionals (even with services that
 *     share a name across the two salons).
 *  2. Another salon's service or professional is simply not found under this address.
 *  3. A closure of A empties A's free times and leaves B's untouched.
 *  4. Turning B's flag off makes only B's times neutral.
 *  5. The public SCREEN of each address shows only its own salon's services.
 *  6. A verification code belongs to the salon that sent it: it does not open a booking in another one,
 *     and a booking made at A's address exists only in A.
 *  7. The management link of A's turno opens it only under A's address: under B's address it is the same
 *     404 as a made-up link, and B can neither see, cancel nor move it.
 *  8. The online requests waiting for approval (RSV-07) of A are not in B's list nor in B's counter, and B
 *     can neither approve, reject nor propose another time for them (404): A's request stays pending.
 *  9. «Compartir» (RSV-10): each salon's link, QR and bookings by origin are its own — a booking that came
 *     from A's instagram link is counted in A and not in B.
 */

test.describe.configure({ mode: "serial" });

const world = getMtWorld();
const MT_API = process.env.MT_API_BASE ?? "http://127.0.0.1:8081";

test.describe("mt-reservas-publico · aislamiento del catálogo y los horarios públicos", () => {
  let tokenA: string;
  let tokenB: string;
  let slugA: string;
  let slugB: string;
  let tomorrow: string;
  const serviceA = world.tenantA.catalog.serviceIds[0];
  const serviceB = world.tenantB.catalog.serviceIds[0];
  const professionalA = world.tenantA.professionalIds[0];
  const professionalB = world.tenantB.professionalIds[0];

  const freeTimes = async (request: APIRequestContext, slug: string, serviceId: number, professionalId: number) => {
    const res = await getPublicDay(request, slug, { serviceId, professionalId, date: tomorrow }, MT_API);
    expect(res.status(), await res.text()).toBe(200);
    return ((await res.json()) as { slots: unknown[] }).slots.length;
  };

  async function configure(request: APIRequestContext, token: string, slug: string, serviceId: number, professionalId: number) {
    await putProfessionalSchedules(request, token, professionalId, workingWeek());
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [serviceId],
      professionals: [{ id: professionalId, bookable: true, serviceIds: [serviceId] }],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();
    const res = await putBookingSettingsApi(request, token, { slug, minNoticeHours: 0, horizonDays: 30, acceptingBookings: true });
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    for (const t of [world.tenantA, world.tenantB]) {
      await setTenantFeatureFlag(request, t.id, ONLINE_BOOKING_FLAG, true);
    }
    tokenA = await mtLoginToken(request, world.tenantA);
    tokenB = await mtLoginToken(request, world.tenantB);
    await resetBookingSettings(request, tokenA);
    await resetBookingSettings(request, tokenB);
    slugA = uniqueSlug("mt-pub-a");
    slugB = uniqueSlug("mt-pub-b");
    tomorrow = addDays(salonToday(), 1);
    await configure(request, tokenA, slugA, serviceA, professionalA);
    await configure(request, tokenB, slugB, serviceB, professionalB);
  });

  test.afterAll(async ({ request }) => {
    for (const [token, tenant] of [
      [tokenA, world.tenantA],
      [tokenB, world.tenantB],
    ] as const) {
      await resetBookingSettings(request, token);
      await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
      await setTenantFeatureFlag(request, tenant.id, ONLINE_BOOKING_FLAG, true);
    }
    await setBookingFlagGlobally(request, false);
  });

  test("cada dirección lista solo los servicios y profesionales de su propio salón", async ({ request }) => {
    const idsOf = async (slug: string) => {
      const body = (await (await getPublicBooking(request, slug, MT_API)).json()) as {
        categories: Array<{ services: Array<{ id: number; professionals: Array<{ id: number }> }> }>;
      };
      const services = body.categories.flatMap((c) => c.services);
      return { services: services.map((s) => s.id), professionals: services.flatMap((s) => s.professionals.map((p) => p.id)) };
    };
    const a = await idsOf(slugA);
    const b = await idsOf(slugB);
    expect(a.services).toEqual([serviceA]);
    expect(a.professionals).toEqual([professionalA]);
    expect(b.services).toEqual([serviceB]);
    expect(b.professionals).toEqual([professionalB]);
  });

  test("la foto de una profesional se sirve solo bajo la dirección de su propio salón", async ({ request }) => {
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const create = async (token: string, label: string) => {
      const res = await request.post(`${MT_API}/api/professionals`, {
        headers: authHeaders(token),
        data: { fullName: `MT Foto ${label} ${Date.now()}`, phone: null, email: null, photoDataUrl: PNG },
      });
      expect(res.status(), await res.text()).toBeLessThan(300);
      return ((await res.json()) as { id: number }).id;
    };
    const photoA = await create(tokenA, "A");
    const photoB = await create(tokenB, "B");
    await putProfessionalSchedules(request, tokenA, photoA, workingWeek());
    await putProfessionalSchedules(request, tokenB, photoB, workingWeek());
    const offer = async (token: string, serviceId: number, professionalId: number, extra: number[]) => {
      const res = await putBookingCatalogApi(request, token, {
        serviceIds: [serviceId],
        professionals: [professionalId, ...extra].map((id) => ({ id, bookable: true, serviceIds: [serviceId] })),
      });
      expect(res.ok(), await res.text()).toBeTruthy();
    };
    const photo = (slug: string, id: number) => request.get(`${MT_API}/api/public/booking/${slug}/professionals/${id}/photo`);
    await offer(tokenA, serviceA, professionalA, [photoA]);
    await offer(tokenB, serviceB, professionalB, [photoB]);
    try {
      expect((await photo(slugA, photoA)).status()).toBe(200);
      expect((await photo(slugB, photoB)).status()).toBe(200);
      // La de otro salón no existe bajo esta dirección: el mismo 404 vacío que una inexistente.
      for (const res of [await photo(slugA, photoB), await photo(slugB, photoA), await photo(slugA, 99999999)]) {
        expect(res.status()).toBe(404);
        expect((await res.body()).length).toBe(0);
      }
    } finally {
      await offer(tokenA, serviceA, professionalA, []);
      await offer(tokenB, serviceB, professionalB, []);
    }
  });

  test("el servicio o la profesional de otro salón no existen bajo esta dirección", async ({ request }) => {
    const otherService = await getPublicDay(request, slugA, { serviceId: serviceB, professionalId: professionalA, date: tomorrow }, MT_API);
    expect(otherService.status()).toBe(404);
    expect(await otherService.text()).toContain("BOOKING_SERVICE_NOT_FOUND");

    const otherProfessional = await getPublicDays(
      request,
      slugA,
      { serviceId: serviceA, professionalId: professionalB, from: tomorrow, to: tomorrow },
      MT_API,
    );
    expect(otherProfessional.status()).toBe(404);
    expect(await otherProfessional.text()).toContain("BOOKING_PROFESSIONAL_NOT_FOUND");
  });

  test("un cierre del salón A vacía sus horarios y no toca los de B", async ({ request }) => {
    const beforeB = await freeTimes(request, slugB, serviceB, professionalB);
    expect(beforeB).toBeGreaterThan(0);
    expect(await freeTimes(request, slugA, serviceA, professionalA)).toBeGreaterThan(0);

    const closure = await createClosureApi(
      request,
      tokenA,
      { allDay: true, startDate: tomorrow, endDate: tomorrow, reason: "OTHER" },
      MT_API,
    );
    try {
      expect(await freeTimes(request, slugA, serviceA, professionalA)).toBe(0);
      expect(await freeTimes(request, slugB, serviceB, professionalB)).toBe(beforeB);
    } finally {
      await deleteClosureApi(request, tokenA, closure.id, MT_API);
    }
  });

  test("la pantalla pública de cada dirección muestra solo los servicios de su salón", async ({ page }) => {
    const nameA = world.tenantA.catalog.serviceNames[0];
    const nameB = world.tenantB.catalog.serviceNames[0];

    await page.goto(`/r/${slugA}`);
    await expect(page.getByTestId(`public-booking-service-${serviceA}`)).toBeVisible();
    await expect(page.getByTestId(`public-booking-service-${serviceB}`)).toHaveCount(0);
    await expect(page.getByTestId("public-booking-picker")).toContainText(nameA);
    const nameOfA = await page.getByTestId("public-booking-name").innerText();

    await page.goto(`/r/${slugB}`);
    await expect(page.getByTestId(`public-booking-service-${serviceB}`)).toBeVisible();
    await expect(page.getByTestId(`public-booking-service-${serviceA}`)).toHaveCount(0);
    await expect(page.getByTestId("public-booking-picker")).toContainText(nameB);
    expect(await page.getByTestId("public-booking-name").innerText()).not.toBe(nameOfA);
  });

  test("un código es del salón que lo envió y un turno reservado en A existe solo en A", async ({ request }) => {
    const phone = uniquePhone();
    const email = "clienta-mt@example.com";
    const sent = await requestOtp(request, slugA, { phone, channel: "EMAIL", email }, MT_API);
    expect(sent.status(), await sent.text()).toBe(200);
    const { code } = await lastOtp(request, tokenA, phone, MT_API);
    const slotsRes = await getPublicDay(request, slugA, { serviceId: serviceA, professionalId: professionalA, date: tomorrow }, MT_API);
    const slot = ((await slotsRes.json()) as { slots: Array<{ startAt: string }> }).slots[0];
    const body = { serviceId: serviceA, professionalId: professionalA, startAt: slot.startAt, fullName: "Clienta Multi", phone, email, code };

    // B has no code for this phone: the code of A is worthless there (and B's service is not A's).
    const atB = await confirmBooking(request, slugB, { ...body, serviceId: serviceB, professionalId: professionalB }, MT_API);
    expect(atB.status()).toBe(400);
    expect(await atB.text()).toContain("OTP_INVALID");

    const atA = await confirmBooking(request, slugA, body, MT_API);
    expect(atA.status(), await atA.text()).toBe(200);

    const agenda = async (token: string) => {
      const res = await request.get(`${MT_API}/api/appointments?from=${tomorrow}T00:00:00Z&to=${addDays(tomorrow, 2)}T00:00:00Z`, { headers: authHeaders(token) });
      return (await res.json()) as Array<{ clientName: string }>;
    };
    expect((await agenda(tokenA)).some((a) => a.clientName === "CLIENTA MULTI")).toBe(true);
    expect((await agenda(tokenB)).some((a) => a.clientName === "CLIENTA MULTI")).toBe(false);
  });

  test("el enlace de gestión de un turno de A no abre nada bajo la dirección de B", async ({ request }) => {
    const phone = uniquePhone();
    const email = "enlace-mt@example.com";
    await requestOtp(request, slugA, { phone, channel: "EMAIL", email }, MT_API);
    const { code } = await lastOtp(request, tokenA, phone, MT_API);
    const day = (await (await getPublicDay(request, slugA, { serviceId: serviceA, professionalId: professionalA, date: addDays(tomorrow, 1) }, MT_API)).json()) as {
      slots: Array<{ startAt: string }>;
    };
    const booked = await confirmBooking(
      request,
      slugA,
      { serviceId: serviceA, professionalId: professionalA, startAt: day.slots[0].startAt, fullName: "Enlace Multi", phone, email, code },
      MT_API,
    );
    expect(booked.status(), await booked.text()).toBe(200);
    const link = tokenOf(((await booked.json()) as { manageUrl: string }).manageUrl);

    // Under A's address it opens; under B's it is the one neutral 404, whatever is done with it.
    const first = await getManage(request, slugA, link, MT_API);
    expect(first.status()).toBe(200);
    const initial = ((await first.json()) as { status: string; startAt: string });
    const view = await getManage(request, slugB, link, MT_API);
    expect(view.status()).toBe(404);
    expect(await view.json()).toEqual({ error: "MANAGE_LINK_NOT_FOUND" });
    expect((await cancelManage(request, slugB, link, {}, MT_API)).status()).toBe(404);
    expect((await rescheduleManage(request, slugB, link, day.slots[0].startAt, MT_API)).status()).toBe(404);

    // Nothing happened to A's turno meanwhile, and A can cancel it with its own link.
    const after = (await (await getManage(request, slugA, link, MT_API)).json()) as { status: string; startAt: string };
    expect(after).toMatchObject({ status: initial.status, startAt: initial.startAt });
    expect((await cancelManage(request, slugA, link, {}, MT_API)).status()).toBe(200);
  });

  test("las solicitudes de A no aparecen en la lista de B ni B puede responderlas", async ({ request }) => {
    expect((await putBookingSettingsApi(request, tokenA, { requireApproval: true })).ok()).toBeTruthy();
    try {
      const phone = uniquePhone();
      await requestOtp(request, slugA, { phone, channel: "EMAIL", email: "solicitud-mt@example.com" }, MT_API);
      const { code } = await lastOtp(request, tokenA, phone, MT_API);
      const day = (await (await getPublicDay(request, slugA, { serviceId: serviceA, professionalId: professionalA, date: addDays(tomorrow, 2) }, MT_API)).json()) as {
        slots: Array<{ startAt: string }>;
      };
      const booked = await confirmBooking(
        request,
        slugA,
        { serviceId: serviceA, professionalId: professionalA, startAt: day.slots[0].startAt, fullName: "Solicitud Multi", phone, email: "solicitud-mt@example.com", code },
        MT_API,
      );
      expect(booked.status(), await booked.text()).toBe(200);
      expect(((await booked.json()) as { status: string }).status).toBe("PENDING");

      const listOf = async (token: string) =>
        ((await (await listRequestsApi(request, token, MT_API)).json()) as { requests: Array<{ id: number; clientName: string }> }).requests;
      const mine = (await listOf(tokenA)).find((r) => r.clientName === "SOLICITUD MULTI");
      expect(mine, "A sees its own request").toBeTruthy();
      expect((await listOf(tokenB)).some((r) => r.clientName === "SOLICITUD MULTI")).toBe(false);
      const countB = (await (await requestsCountApi(request, tokenB, MT_API)).json()) as { pending: number };
      expect(countB.pending).toBe(0);

      for (const action of ["approve", "reject", "propose"] as const) {
        const res = await answerRequestApi(request, tokenB, mine!.id, action, { reason: "no es mía" }, MT_API);
        expect(res.status(), action).toBe(404);
        expect(await res.json()).toEqual({ error: "REQUEST_NOT_FOUND" });
      }
      expect((await listOf(tokenA)).some((r) => r.id === mine!.id)).toBe(true);

      // A answers its own request; the flag of B being off changes nothing for A.
      expect((await answerRequestApi(request, tokenA, mine!.id, "approve", undefined, MT_API)).status()).toBe(200);
    } finally {
      await putBookingSettingsApi(request, tokenA, { requireApproval: false });
    }
  });

  test("«Compartir»: el enlace, el QR y el conteo por origen de A no se mezclan con los de B", async ({ request }) => {
    const shareOf = async (token: string) => (await (await getShareApi(request, token, MT_API)).json()) as import("../../fixtures/booking").BookingShareApi;
    const beforeA = await shareOf(tokenA);
    const beforeB = await shareOf(tokenB);
    expect(beforeA.url).toMatch(new RegExp(`/r/${slugA}$`));
    expect(beforeB.url).toMatch(new RegExp(`/r/${slugB}$`));
    expect(beforeA.url).not.toBe(beforeB.url);

    const phone = uniquePhone();
    await requestOtp(request, slugA, { phone, channel: "EMAIL", email: "origen-mt@example.com" }, MT_API);
    const { code } = await lastOtp(request, tokenA, phone, MT_API);
    const day = (await (await getPublicDay(request, slugA, { serviceId: serviceA, professionalId: professionalA, date: addDays(tomorrow, 3) }, MT_API)).json()) as {
      slots: Array<{ startAt: string }>;
    };
    const booked = await confirmBooking(
      request,
      slugA,
      { serviceId: serviceA, professionalId: professionalA, startAt: day.slots[0].startAt, fullName: "Origen Multi", phone, email: "origen-mt@example.com", code, origin: "instagram" },
      MT_API,
    );
    expect(booked.status(), await booked.text()).toBe(200);

    const afterA = await shareOf(tokenA);
    const afterB = await shareOf(tokenB);
    expect(countOf(afterA, "instagram")).toBe(countOf(beforeA, "instagram") + 1);
    expect(countOf(afterB, "instagram")).toBe(countOf(beforeB, "instagram"));

    // Each QR is a PNG of its own salon.
    const qrA = await (await getShareQrApi(request, tokenA, "local", MT_API)).body();
    const qrB = await (await getShareQrApi(request, tokenB, "local", MT_API)).body();
    expect(qrA.equals(qrB)).toBe(false);
  });

  test("apagar el flag de B vuelve neutros solo los horarios de B", async ({ request }) => {
    await setTenantFeatureFlag(request, world.tenantB.id, ONLINE_BOOKING_FLAG, false);
    const neutral = await getPublicDay(request, slugB, { serviceId: serviceB, professionalId: professionalB, date: tomorrow }, MT_API);
    expect(await neutral.json()).toEqual(NEUTRAL_PUBLIC_BOOKING);
    expect(await freeTimes(request, slugA, serviceA, professionalA)).toBeGreaterThan(0);
    await setTenantFeatureFlag(request, world.tenantB.id, ONLINE_BOOKING_FLAG, true);
    expect(await freeTimes(request, slugB, serviceB, professionalB)).toBeGreaterThan(0);
  });
});
