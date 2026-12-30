import { expect, type APIRequestContext } from "@playwright/test";
import {
  DEMO_EMAIL,
  DEMO_PASSWORD,
  PLATFORM_ADMIN_EMAIL,
  PLATFORM_ADMIN_PASSWORD,
} from "./auth";

/**
 * Backend origin for Playwright `request` calls.
 * Default to IPv4 loopback — Node resolves `localhost` to `::1` first on macOS while some
 * dev servers bind only IPv4; that yields `ECONNREFUSED ::1:8080` before tests even start.
 */
export const API_BASE = process.env.PLAYWRIGHT_API_BASE_URL ?? "http://127.0.0.1:8080";

/** Function form of API_BASE for tests that call apiBaseUrl(). */
export function apiBaseUrl(): string {
  return API_BASE;
}

export async function loginAsDemoApi(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${API_BASE}/api/auth/login`, {
    data: { email: DEMO_EMAIL, password: DEMO_PASSWORD },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const json = (await res.json()) as { accessToken: string };
  return json.accessToken;
}

export function authHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

// HU-34: this identity is bootstrapped by PlatformAdminBootstrap (HU-57) on every boot with zero
// PLATFORM_ADMIN users, independent of femme.data-init.enabled — see
// application-e2e.properties' app.femme.platform-admin.* for the credentials. Credentials live in ./auth
// (PLATFORM_ADMIN_EMAIL/PASSWORD), shared with HU-35's browser-level login helper
// (loginAsPlatformAdmin). HU-36 retired the legacy tenant-bound SYSTEM_ADMIN role (and the
// loginSystemAdminApi helper that used to log in as it) — PLATFORM_ADMIN is now the only
// platform-operator identity, including for feature-flag administration (see
// setTenantFeatureFlag below).
export async function loginPlatformAdminApi(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${API_BASE}/api/auth/login`, {
    data: { email: PLATFORM_ADMIN_EMAIL, password: PLATFORM_ADMIN_PASSWORD },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const json = (await res.json()) as { accessToken: string };
  return json.accessToken;
}

/** Decodes a JWT's payload segment (no signature verification) — for asserting on claims in tests. */
export function decodeJwtPayload(token: string): Record<string, unknown> {
  const payload = token.split(".")[1] ?? "";
  const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
  const json = Buffer.from(normalized, "base64").toString("utf-8");
  return JSON.parse(json) as Record<string, unknown>;
}

/** Sets a tenant's override for a feature flag (e.g. SIFEN_ELECTRONIC_INVOICING) via the
 * Platform Admin endpoint — same write path as the toggle at /platform/feature-flags. */
export async function setTenantFeatureFlag(
  request: APIRequestContext,
  tenantId: number,
  flagKey: string,
  enabled: boolean,
): Promise<void> {
  const token = await loginPlatformAdminApi(request);
  const res = await request.put(`${API_BASE}/api/admin/feature-flags/tenants/${tenantId}/${flagKey}`, {
    headers: authHeaders(token),
    data: { enabled },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
}

export async function apiGetJson<T>(
  request: APIRequestContext,
  token: string,
  path: string,
): Promise<T> {
  const res = await request.get(`${API_BASE}${path}`, {
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return res.json() as Promise<T>;
}

export async function apiPostJson<T>(
  request: APIRequestContext,
  token: string,
  path: string,
  data: unknown,
): Promise<T> {
  const res = await request.post(`${API_BASE}${path}`, {
    headers: authHeaders(token),
    data,
  });
  if (!res.ok()) {
    throw new Error(`POST ${path} -> ${res.status()}: ${await res.text()}`);
  }
  return res.json() as Promise<T>;
}

/**
 * HU-82: the salon's fiscal data (RUC, taxpayer type, economic activity, department/city) is the
 * platform's, so `PUT /api/business-profile` only accepts changes to it from a Platform Admin working
 * inside the tenant (an impersonation session). Returns that session's tenant-bound ADMIN token.
 */
export async function impersonateTenantApi(
  request: APIRequestContext,
  tenantId = 1,
): Promise<string> {
  const platformToken = await loginPlatformAdminApi(request);
  const res = await request.post(`${API_BASE}/api/platform/tenants/${tenantId}/impersonation`, {
    headers: authHeaders(platformToken),
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { accessToken: string }).accessToken;
}

/**
 * Saves the demo tenant's business profile (fiscal data included) the way the platform does: through an
 * impersonation session. Specs that only need the fiscal profile in place use this instead of the
 * tenant admin's own token, which can no longer change it.
 */
export async function putBusinessProfileApi<T = unknown>(
  request: APIRequestContext,
  data: unknown,
  tenantId = 1,
): Promise<T> {
  const token = await impersonateTenantApi(request, tenantId);
  const res = await request.put(`${API_BASE}/api/business-profile`, {
    headers: authHeaders(token),
    data,
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return res.json() as Promise<T>;
}

export async function apiPutJson<T>(
  request: APIRequestContext,
  token: string,
  path: string,
  data: unknown,
): Promise<T> {
  const res = await request.put(`${API_BASE}${path}`, {
    headers: authHeaders(token),
    data,
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return res.json() as Promise<T>;
}

/**
 * Must match SifenInvoiceTestSupportController#FIXTURE_CERTIFICATE_RUC — the RUC embedded in the
 * fixture .p12 certificate `ensure-valid-certificate`/test-support helpers install.
 */
export const SIFEN_FIXTURE_CERT_RUC = "12345678-9";

/**
 * Fills in every field SifenInvoiceHeaderService#requireIssuerDataComplete checks before a SIFEN
 * invoice can be signed (address/taxpayer type/economic activity/contact info/department+city),
 * on top of a RUC matching the fixture certificate. Specs that create SIFEN invoices (with the
 * tenant flag already on) must call this themselves rather than relying on some other spec having
 * left the shared demo tenant's business profile in a complete state — many other specs
 * (traditional-invoicing ones especially) legitimately PUT /api/business-profile with address/
 * phone/contactEmail explicitly null, which would otherwise wipe this out for whoever runs next.
 */
export async function ensureValidSifenIssuerProfile(
  request: APIRequestContext,
  _token: string,
): Promise<void> {
  await putBusinessProfileApi(request, {
    businessName: "Peluqueria E2E SIFEN",
    ruc: SIFEN_FIXTURE_CERT_RUC,
    address: "Avda. Mcal. Lopez 1234",
    phone: "0981123456",
    contactEmail: "contacto@e2e-sifen.test",
    logoDataUrl: null,
    taxpayerType: "INDIVIDUAL",
    economicActivityCode: "96020",
    economicActivityDescription: "Peluqueria y otros tratamientos de belleza",
    sifenDepartmentCode: "12",
    sifenDepartmentName: "CENTRAL",
    sifenCityCode: "5044",
    sifenCityName: "FERNANDO DE LA MORA",
    sifenFantasyName: null,
    kudeFooterMessage: null,
  });
}

export async function apiPostJsonStatus(
  request: APIRequestContext,
  token: string,
  path: string,
  data: unknown,
): Promise<{ status: number; text: string }> {
  const res = await request.post(`${API_BASE}${path}`, {
    headers: authHeaders(token),
    data,
  });
  return { status: res.status(), text: await res.text() };
}

function padIsoPart(n: number): string {
  return String(n).padStart(2, "0");
}

/** `Instant.parse`-compatible ISO string preserving the local calendar wall clock + numeric offset (no UTC shift surprises). */
export function instantToOffsetIso(d: Date): string {
  const y = d.getFullYear();
  const mo = padIsoPart(d.getMonth() + 1);
  const day = padIsoPart(d.getDate());
  const h = padIsoPart(d.getHours());
  const mi = padIsoPart(d.getMinutes());
  const tzOffsetMinutes = -d.getTimezoneOffset();
  const sign = tzOffsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(tzOffsetMinutes);
  const oh = padIsoPart(Math.floor(abs / 60));
  const om = padIsoPart(abs % 60);
  return `${y}-${mo}-${day}T${h}:${mi}:00${sign}${oh}:${om}`;
}

/** Same Monday-first week boundaries as `/app/calendar` (`CalendarPage.startOfWeek`). */
function startOfMondayWeek(date: Date): Date {
  const d = new Date(date.getTime());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDaysDate(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * Next `{hour}:{minute}` strictly after now and strictly inside `[Mon 00:00, following Mon 00:00)` for some
 * calendar week reachable from today (checks this week plus up to two more). Seeds API appointments that must
 * show on the weekly grid **without** week navigation (“tomorrow” on Sunday skips out of the current view).
 */
export function calendarVisibleWeekSlotIso(hour: number, minute: number): string {
  const nowMs = Date.now();
  for (let w = 0; w < 3; w++) {
    const anchor = addDaysDate(new Date(nowMs), w * 7);
    const weekStart = startOfMondayWeek(anchor);
    const weekEndMs = addDaysDate(weekStart, 7).getTime();
    for (let offset = 0; offset < 7; offset++) {
      const base = addDaysDate(weekStart, offset);
      const slot = new Date(
        base.getFullYear(),
        base.getMonth(),
        base.getDate(),
        hour,
        minute,
        0,
        0,
      );
      const t = slot.getTime();
      if (t > nowMs && t < weekEndMs) {
        return instantToOffsetIso(slot);
      }
    }
  }
  const d = new Date(nowMs);
  d.setDate(d.getDate() + 1);
  d.setHours(hour, minute, 0, 0);
  return instantToOffsetIso(d);
}

/** Returns an ISO-8601 instant for **calendar tomorrow** at the given local hour/minute (runner TZ). */
export function tomorrowLocalIso(hour: number, minute: number): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, minute, 0, 0);
  return instantToOffsetIso(d);
}

export type SeededSalon = {
  categoryId: number;
  /** Name of the seeded category (it holds only the seeded service): its tile in «What can be booked». */
  categoryName: string;
  serviceId: number;
  professionalId: number;
  /** Exact full name of the seeded professional (required when multiple "E2E Prof …" exist in DB). */
  professionalFullName: string;
  /** Exact service name for searchable selects. */
  serviceFullName: string;
};

export async function seedCategoryServiceProfessional(
  request: APIRequestContext,
  token: string,
): Promise<SeededSalon> {
  const suffix = Date.now();
  const categoryName = `E2E Cat ${suffix}`;
  const cat = await apiPostJson<{ id: number }>(request, token, "/api/service-categories", {
    name: categoryName,
    accentKey: "stone",
  });
  const serviceFullName = `E2E Svc ${suffix}`;
  const svc = await apiPostJson<{ id: number }>(request, token, "/api/services", {
    name: serviceFullName,
    categoryId: cat.id,
    priceMinor: 50000,
    durationMinutes: 60,
  });
  const prof = await apiPostJson<{ id: number; fullName: string }>(
    request,
    token,
    "/api/professionals",
    {
      fullName: `E2E Prof ${suffix}`,
      phone: null,
      email: null,
      photoDataUrl: null,
    },
  );
  return {
    categoryId: cat.id,
    categoryName,
    serviceId: svc.id,
    professionalId: prof.id,
    // Names are stored in UPPERCASE (issue #155 AC3) — return what's actually displayed,
    // not the mixed-case string sent above.
    professionalFullName: prof.fullName,
    serviceFullName,
  };
}

export async function seedClient(
  request: APIRequestContext,
  token: string,
  fullName: string,
  phone?: string,
  ruc?: string,
  /** HU-144: the CI the ficha is filed with (with the phone it makes her «the same person»). */
  ci?: string,
): Promise<{ id: number }> {
  return apiPostJson<{ id: number }>(request, token, "/api/clients", {
    fullName,
    phone: phone ?? null,
    email: null,
    ruc: ruc ?? null,
    ...(ci ? { identityDocumentNumber: ci, identityDocumentType: "CEDULA_PARAGUAYA" } : {}),
  });
}

export async function createAppointmentApi(
  request: APIRequestContext,
  token: string,
  body: { clientId: number | null; professionalId: number; serviceId: number; startAt: string },
): Promise<{ id: number; status: string }> {
  return apiPostJson<{ id: number; status: string }>(request, token, "/api/appointments", body);
}

/** Opens the cash register via API if none is open (for seeding invoices in e2e). */
export async function ensureCashSessionOpenApi(
  request: APIRequestContext,
  token: string,
): Promise<void> {
  const res = await request.get(`${API_BASE}/api/cash-sessions/current`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status() === 200) {
    return;
  }
  const open = await request.post(`${API_BASE}/api/cash-sessions/open`, {
    headers: authHeaders(token),
    data: { openingCashAmount: 50_000 },
  });
  expect(open.ok(), await open.text()).toBeTruthy();
}

export type FiscalStampDto = {
  id: number;
  stampNumber: string;
  validFrom: string;
  /** Optional (issue #290). */
  validUntil: string | null;
  rangeFrom: number;
  /** Optional (issue #290). */
  rangeTo: number | null;
  nextEmissionNumber: number;
  active: boolean;
  lockedAfterInvoice: boolean;
  establishment: number;
  expeditionPoint: number;
  hasInvoices: boolean;
};

export async function listFiscalStamps(
  request: APIRequestContext,
  token: string,
): Promise<FiscalStampDto[]> {
  return apiGetJson<FiscalStampDto[]>(request, token, "/api/fiscal-stamps");
}

/**
 * Ensures an active fiscal stamp valid for today AND with enough unused numbers left, so invoice
 * issuance does not fail with FISCAL_STAMP_NOT_VALID or FISCAL_STAMP_RANGE_EXHAUSTED.
 *
 * The headroom check matters because the suite shares one backend: specs like HU-02b's "less than
 * 10% of the range remains" alert deliberately drive the active stamp to near-exhaustion. Without
 * it, this helper would treat that wrecked stamp as usable and hand the next spec a stamp that
 * 409s (FISCAL_STAMP_RANGE_EXHAUSTED) — or 400s a number-voiding as EMISSION_OUT_OF_RANGE — after a
 * handful of invoices.
 */
export async function ensureActiveFiscalStampForInvoices(
  request: APIRequestContext,
  token: string,
): Promise<void> {
  const stamps = await listFiscalStamps(request, token);
  const today = new Date();
  const todayStr = isoDateLocal(today);
  /** Unused numbers a stamp must still have left to be considered usable by this helper. */
  const RANGE_HEADROOM = 1000;
  const hasHeadroom = (s: FiscalStampDto) =>
    s.rangeTo === null || s.rangeTo - (s.nextEmissionNumber ?? 0) > RANGE_HEADROOM;
  const isUsable = (s: FiscalStampDto) => {
    if (!s.active) return false;
    if (s.validFrom > todayStr || (s.validUntil !== null && s.validUntil < todayStr)) return false;
    return hasHeadroom(s);
  };
  if (stamps.some(isUsable)) return;

  for (const s of stamps) {
    await request.post(`${API_BASE}/api/fiscal-stamps/${s.id}/deactivate`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }
  const nextYear = new Date(today);
  nextYear.setFullYear(nextYear.getFullYear() + 1);
  // Only healthy stamps inform the starting number — a near-exhausted one (the reason we are
  // rotating) would otherwise push the fresh stamp to the top of its own range too.
  const maxNext = Math.max(
    100,
    ...stamps.filter(hasHeadroom).map((s) => s.nextEmissionNumber ?? 0),
  );
  const created = await apiPostJson<{ id: number }>(request, token, "/api/fiscal-stamps", {
    stampNumber: `7${Date.now().toString().slice(-7)}`,
    validFrom: todayStr,
    validUntil: isoDateLocal(nextYear),
    rangeFrom: 1,
    rangeTo: 9_999_999,
    initialEmissionNumber: maxNext,
  });
  await apiPostJson(request, token, `/api/fiscal-stamps/${created.id}/activate`, {});
}

export function isoDateLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * A start time a few minutes ahead that is still *today* in the browser's local day, so the turno
 * shows in Inicio's «de hoy» list and the API does not reject it as past. Plain `now + 5 min` lands
 * on tomorrow when the suite runs just before midnight (CI runs in UTC).
 */
export function soonTodaySlot(): Date {
  const now = Date.now();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const ahead = Math.max(90_000, Math.min(5 * 60_000, midnight.getTime() - now - 60_000));
  const slot = new Date(now + ahead);
  slot.setSeconds(0, 0);
  return slot;
}

/** Weekly schedule rows for `PUT /api/professionals/{id}/schedules` (Monday=1 … Sunday=7). */
export async function putProfessionalSchedules(
  request: APIRequestContext,
  token: string,
  professionalId: number,
  schedules: Array<{ dayOfWeek: number; startTime: string; endTime: string }>,
): Promise<{ id: number; fullName: string; active: boolean }> {
  return apiPutJson(request, token, `/api/professionals/${professionalId}/schedules`, schedules);
}

/**
 * Today as `YYYY-MM-DD` on the SALON's calendar (America/Asuncion, the zone the backend validates
 * against), not the UTC date of the machine: from 21:00 to midnight in Asunción the UTC date is
 * already tomorrow's, and the backend rejects it as a future date.
 */
export function salonTodayYmd(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * A visible-week hour that no other turno overlaps, so a test that needs exactly N turnos at one hour (or one turno on a
 * full-width card) is not folded into a narrow card or a group by turnos other specs left behind.
 */
export async function freeWeekSlotIso(request: APIRequestContext, token: string): Promise<string> {
  for (const hour of [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8]) {
    const first = new Date(calendarVisibleWeekSlotIso(hour, 0));
    // The same hour on each later day of that same visible week, too: a shared database fills up over many runs.
    for (let d = 0; d < 7; d++) {
      const cand = addDaysDate(first, d);
      if (startOfMondayWeek(cand).getTime() !== startOfMondayWeek(first).getTime()) break;
      const start = cand.getTime();
      const end = start + 60 * 60_000;
      const around = await apiGetJson<Array<{ startAt: string; endAt: string; status: string }>>(
        request,
        token,
        `/api/appointments?from=${encodeURIComponent(new Date(start - 8 * 3600_000).toISOString())}&to=${encodeURIComponent(new Date(end + 8 * 3600_000).toISOString())}`,
      );
      if (!around.some((a) => a.status !== "CANCELLED" && new Date(a.startAt).getTime() < end && new Date(a.endAt).getTime() > start)) {
        return instantToOffsetIso(cand);
      }
    }
  }
  throw new Error("no free hour left in the visible week");
}
