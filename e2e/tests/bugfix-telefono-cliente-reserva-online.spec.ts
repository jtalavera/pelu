import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  API_BASE,
  apiPostJson,
  authHeaders,
  ensureValidSifenIssuerProfile,
  loginAsDemoApi,
  putProfessionalSchedules,
  seedCategoryServiceProfessional,
  setTenantFeatureFlag,
  type SeededSalon,
} from "../fixtures/api";
import { loginAsDemo } from "../fixtures/auth";
import { workingWeek } from "../fixtures/assistant";
import {
  ONLINE_BOOKING_FLAG,
  addDays,
  confirmBooking,
  getPublicDay,
  lastOtp,
  putBookingCatalogApi,
  putBookingSettingsApi,
  requestOtp,
  resetBookingSettings,
  salonToday,
  setBookingFlagGlobally,
  uniquePhone,
  uniqueSlug,
  type PublicSlot,
} from "../fixtures/booking";
import { enableWhatsAppFlags, resetFake, restoreWhatsAppFlags } from "../fixtures/whatsapp";

// Bugfix · el celular de una clienta creada desde la reserva online queda como lo acepta el formulario
// Antes se guardaba «+595982402579» y al editar la ficha salía «Ingresá los 10 dígitos del teléfono».
//
// Cobertura:
//  reserva online ... la ficha creada guarda «(0981) 123-456» y se edita y guarda sin error de teléfono
//  fichas antiguas .. una ficha que ya quedó en «+595…» se abre mostrando «(0982) 402-579» y también se guarda

const TENANT_ID = 1;
const LOCAL_PHONE = /^\(09\d{2}\) \d{3}-\d{3}$/;

test.describe.configure({ mode: "serial" });

test.describe("Bugfix · teléfono de la clienta de la reserva online", () => {
  let token: string;
  let salon: SeededSalon;
  let slug: string;

  test.beforeAll(async ({ request }) => {
    await setBookingFlagGlobally(request, true);
    await enableWhatsAppFlags(request);
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    token = await loginAsDemoApi(request);
    await resetBookingSettings(request, token);
    await resetFake(request, token);
    await ensureValidSifenIssuerProfile(request, token);
    salon = await seedCategoryServiceProfessional(request, token);
    await putProfessionalSchedules(request, token, salon.professionalId, workingWeek());
    const catalog = await putBookingCatalogApi(request, token, {
      serviceIds: [salon.serviceId],
      professionals: [{ id: salon.professionalId, bookable: true, serviceIds: [salon.serviceId] }],
    });
    expect(catalog.ok(), await catalog.text()).toBeTruthy();
    slug = uniqueSlug("tel");
    const res = await putBookingSettingsApi(request, token, {
      slug,
      minNoticeHours: 0,
      horizonDays: 30,
      stepMinutes: 30,
      allowAnyProfessional: false,
      requireApproval: false,
      approvalExpiryHours: 24,
      maxFutureAppointments: 20,
      cancelDeadlineHours: 2,
      notifyEmail: "telefono-reserva@example.com",
      acceptingBookings: true,
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    await resetBookingSettings(request, token);
    await putBookingCatalogApi(request, token, { serviceIds: [], professionals: [] });
    await setTenantFeatureFlag(request, TENANT_ID, ONLINE_BOOKING_FLAG, true);
    await restoreWhatsAppFlags(request);
    await setBookingFlagGlobally(request, false);
  });

  async function bookOnline(request: APIRequestContext, fullName: string) {
    const date = addDays(salonToday(), 4);
    const day = await getPublicDay(request, slug, { serviceId: salon.serviceId, professionalId: salon.professionalId, date });
    const at = ((await day.json()) as { slots: PublicSlot[] }).slots.find((s) => s.time === "11:00")!;
    const phone = uniquePhone();
    const otp = await requestOtp(request, slug, { phone });
    expect(otp.status(), await otp.text()).toBe(200);
    const res = await confirmBooking(request, slug, {
      serviceId: salon.serviceId,
      professionalId: salon.professionalId,
      startAt: at.startAt,
      fullName,
      phone,
      email: null,
      whatsappOptIn: false,
      code: (await lastOtp(request, token, phone)).code,
    });
    expect(res.status(), await res.text()).toBe(200);
    return phone;
  }

  async function findClient(request: APIRequestContext, name: string) {
    const res = await request.get(`${API_BASE}/api/clients?q=${encodeURIComponent(name)}`, { headers: authHeaders(token) });
    expect(res.ok(), await res.text()).toBeTruthy();
    const rows = (await res.json()) as Array<{ id: number; fullName: string; phone: string | null }>;
    const found = rows.find((c) => c.fullName.toUpperCase() === name.toUpperCase());
    expect(found, "the client created by the booking").toBeTruthy();
    return found!;
  }

  async function editAndSave(page: import("@playwright/test").Page, id: number, newName: string, expectedPhone: RegExp | string) {
    await loginAsDemo(page);
    await page.goto(`/app/clients/${id}`);
    const phoneInput = page.locator("#detail-phone");
    await expect(phoneInput).toBeVisible({ timeout: 25_000 });
    if (typeof expectedPhone === "string") await expect(phoneInput).toHaveValue(expectedPhone);
    else await expect(phoneInput).toHaveValue(expectedPhone);
    await page.locator("#detail-fullname").fill(newName);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator("#detail-phone-err")).toHaveCount(0);
    await expect(page.getByText("Client updated successfully.", { exact: true })).toHaveCount(1);
  }

  test("la ficha creada por la reserva online guarda el celular como «(0981) 123-456» y se puede editar", async ({ page, request }) => {
    test.setTimeout(120_000);
    const name = `Clienta Telefono ${Date.now()}`;
    await bookOnline(request, name);
    const client = await findClient(request, name);
    expect(client.phone).toMatch(LOCAL_PHONE);
    await editAndSave(page, client.id, `${name} editada`, LOCAL_PHONE);
  });

  test("una ficha antigua con «+595…» se abre en el formato del formulario y se puede guardar", async ({ page, request }) => {
    test.setTimeout(90_000);
    const name = `Clienta Antigua ${Date.now()}`;
    const legacy = await apiPostJson<{ id: number }>(request, token, "/api/clients", {
      fullName: name,
      phone: "+595982402579",
      email: null,
      ruc: null,
    });
    await editAndSave(page, legacy.id, `${name} editada`, "(0982) 402-579");
    // What was saved is the form's shape, the same number.
    const saved = await request.get(`${API_BASE}/api/clients/${legacy.id}`, { headers: authHeaders(token) });
    expect(((await saved.json()) as { phone: string }).phone).toBe("(0982) 402-579");
  });
});
