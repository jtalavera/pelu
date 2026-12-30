import { expect, type APIRequestContext } from "@playwright/test";

import { API_BASE, authHeaders } from "./api";
import { setGlobalFlag } from "./commissions";

export const ONLINE_BOOKING_FLAG = "ONLINE_BOOKING";

/** The neutral answer of the public API: identical for every way a salon can be unavailable (RT-01). */
export const NEUTRAL_PUBLIC_BOOKING = { available: false };

/** Turns the platform-wide booking flag on or off (the effective value is global ∧ tier ∧ tenant). */
export async function setBookingFlagGlobally(request: APIRequestContext, enabled: boolean) {
  await setGlobalFlag(request, ONLINE_BOOKING_FLAG, enabled);
}

/**
 * Sets the caller's salon address and «Aceptar reservas» switch with the e2e-only support endpoint,
 * until the real configuration screen exists (RSV-02, A2).
 */
export async function setBookingSettings(
  request: APIRequestContext,
  token: string,
  settings: { slug?: string; accepting?: boolean },
  apiBase: string = API_BASE,
) {
  const res = await request.post(`${apiBase}/api/admin/booking-test-support/settings`, {
    headers: authHeaders(token),
    data: settings,
  });
  expect(res.ok(), await res.text()).toBeTruthy();
}

let slugSeq = 0;
/** A valid address no other test uses. */
export function uniqueSlug(prefix = "e2e") {
  return `${prefix}-${Date.now().toString(36)}-${++slugSeq}`;
}

/** The public API as a stranger sees it: no credentials at all. */
export async function getPublicBooking(
  request: APIRequestContext,
  slug: string,
  apiBase: string = API_BASE,
) {
  return request.get(`${apiBase}/api/public/booking/${encodeURIComponent(slug)}`);
}

export type PublicSlot = { date: string; time: string; startAt: string; professionalId: number; professionalName: string };

/** `GET …/availability` as a stranger: days of a range with their free times. */
export async function getPublicDays(
  request: APIRequestContext,
  slug: string,
  q: { serviceId: number; professionalId?: number | null; from: string; to: string },
  apiBase: string = API_BASE,
) {
  const p = new URLSearchParams({ serviceId: String(q.serviceId), from: q.from, to: q.to });
  if (q.professionalId != null) p.set("professionalId", String(q.professionalId));
  return request.get(`${apiBase}/api/public/booking/${encodeURIComponent(slug)}/availability?${p}`);
}

/** `GET …/availability/day` as a stranger: the free times of one day. */
export async function getPublicDay(
  request: APIRequestContext,
  slug: string,
  q: { serviceId: number; professionalId?: number | null; date: string },
  apiBase: string = API_BASE,
) {
  const p = new URLSearchParams({ serviceId: String(q.serviceId), date: q.date });
  if (q.professionalId != null) p.set("professionalId", String(q.professionalId));
  return request.get(`${apiBase}/api/public/booking/${encodeURIComponent(slug)}/availability/day?${p}`);
}

/** Today's date in the salon's time zone (`yyyy-MM-dd`). */
export function salonToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(new Date());
}

// ── RSV-05: the verification code and the confirmation ───────────────────────────────────────

/** `POST …/otp` as a stranger (no credentials). `extra` can carry the honeypot `website`. */
export async function requestOtp(
  request: APIRequestContext,
  slug: string,
  body: { phone: string; email?: string | null; channel?: "WHATSAPP" | "EMAIL"; website?: string },
  apiBase: string = API_BASE,
) {
  return request.post(`${apiBase}/api/public/booking/${encodeURIComponent(slug)}/otp`, { data: body });
}

export type ConfirmBody = {
  serviceId: number;
  professionalId?: number | null;
  startAt: string;
  fullName: string;
  phone: string;
  /** HU-144: the CI or RUC (required by the server); `confirmBooking` fills a fresh one when a test does not care. */
  document?: string;
  email?: string | null;
  note?: string | null;
  whatsappOptIn?: boolean;
  termsAccepted?: boolean;
  code: string;
  website?: string;
  /** RSV-10: the `?c=` of the link the person came from. */
  origin?: string | null;
};

const usedDocuments = new Set<string>();
/** A CI no other test uses (7 digits), so two bookings never turn out to be the same person by accident. */
export function uniqueDocument(): string {
  for (;;) {
    const ci = String(1000000 + Math.floor(Math.random() * 8999999));
    if (!usedDocuments.has(ci)) {
      usedDocuments.add(ci);
      return ci;
    }
  }
}

/** `POST …/confirm` as a stranger. Terms are accepted unless the test says otherwise. */
export async function confirmBooking(
  request: APIRequestContext,
  slug: string,
  body: ConfirmBody,
  apiBase: string = API_BASE,
) {
  return request.post(`${apiBase}/api/public/booking/${encodeURIComponent(slug)}/confirm`, {
    data: { termsAccepted: true, whatsappOptIn: false, document: uniqueDocument(), ...body },
  });
}

/** e2e support: the last code «sent» to a phone of the caller's salon (nothing leaves the server). */
export async function lastOtp(
  request: APIRequestContext,
  token: string,
  phone: string,
  apiBase: string = API_BASE,
): Promise<{ code: string; channel: string }> {
  const res = await request.get(`${apiBase}/api/admin/booking-test-support/otp?phone=${encodeURIComponent(phone)}`, {
    headers: authHeaders(token),
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as { code: string; channel: string };
}

const usedPhones = new Set<string>();
/** A mobile phone no other test uses, written the usual way (`0981 123 456`). */
export function uniquePhone(): string {
  for (;;) {
    const digits = String(100000 + Math.floor(Math.random() * 900000));
    if (!usedPhones.has(digits)) {
      usedPhones.add(digits);
      return `0981 ${digits.slice(0, 3)} ${digits.slice(3)}`;
    }
  }
}

// ── RSV-06: the management link of a turno ───────────────────────────────────────────────────

/** The token at the end of a management link (`…/r/<slug>/turno/<token>` or `<slug>/turno/<token>`). */
export function tokenOf(link: string): string {
  const i = link.indexOf("/turno/");
  expect(i, `no /turno/ in ${link}`).toBeGreaterThan(-1);
  return link.slice(i + "/turno/".length).split(/[?#]/)[0];
}

const manageBase = (apiBase: string, slug: string, token: string) =>
  `${apiBase}/api/public/booking/${encodeURIComponent(slug)}/manage/${encodeURIComponent(token)}`;

/** `GET …/manage/{token}` as a stranger who holds the link. */
export async function getManage(request: APIRequestContext, slug: string, token: string, apiBase: string = API_BASE) {
  return request.get(manageBase(apiBase, slug, token));
}

/** HU-104: `POST …/manage/{token}/confirm`, the «Confirmar mi turno» of the reminder link. */
export async function confirmManage(request: APIRequestContext, slug: string, token: string, apiBase: string = API_BASE) {
  return request.post(`${manageBase(apiBase, slug, token)}/confirm`, { data: {} });
}

export async function cancelManage(
  request: APIRequestContext,
  slug: string,
  token: string,
  body: { reason?: string } = {},
  apiBase: string = API_BASE,
) {
  return request.post(`${manageBase(apiBase, slug, token)}/cancel`, { data: body });
}

export async function manageDays(
  request: APIRequestContext,
  slug: string,
  token: string,
  q: { from: string; to: string },
  apiBase: string = API_BASE,
) {
  return request.get(`${manageBase(apiBase, slug, token)}/availability?from=${q.from}&to=${q.to}`);
}

export async function manageDay(
  request: APIRequestContext,
  slug: string,
  token: string,
  date: string,
  apiBase: string = API_BASE,
) {
  return request.get(`${manageBase(apiBase, slug, token)}/availability/day?date=${date}`);
}

export async function rescheduleManage(
  request: APIRequestContext,
  slug: string,
  token: string,
  startAt: string,
  apiBase: string = API_BASE,
) {
  return request.post(`${manageBase(apiBase, slug, token)}/reschedule`, { data: { startAt } });
}

// ── RSV-01: absences and closures ─────────────────────────────────────────────────────────────

export type TimeOffApi = {
  id: number;
  professionalId: number | null;
  professionalName: string | null;
  allDay: boolean;
  startAt: string;
  endAt: string;
  reason: string;
  note: string | null;
};

export type TimeOffBody = {
  professionalId?: number | null;
  allDay: boolean;
  startDate?: string;
  endDate?: string;
  startAt?: string;
  endAt?: string;
  reason: string;
  note?: string | null;
};

/** `yyyy-MM-dd` shifted by `days`. */
export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days, 12)).toISOString().slice(0, 10);
}

export async function createTimeOffApi(
  request: APIRequestContext,
  token: string,
  body: TimeOffBody,
  apiBase: string = API_BASE,
): Promise<TimeOffApi> {
  const res = await request.post(`${apiBase}/api/time-off`, { headers: authHeaders(token), data: body });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as TimeOffApi;
}

export async function createClosureApi(
  request: APIRequestContext,
  token: string,
  body: TimeOffBody,
  apiBase: string = API_BASE,
): Promise<TimeOffApi> {
  const res = await request.post(`${apiBase}/api/salon-closures`, { headers: authHeaders(token), data: body });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as TimeOffApi;
}

export async function deleteTimeOffApi(
  request: APIRequestContext,
  token: string,
  id: number,
  apiBase: string = API_BASE,
) {
  return request.delete(`${apiBase}/api/time-off/${id}`, { headers: authHeaders(token) });
}

export async function deleteClosureApi(
  request: APIRequestContext,
  token: string,
  id: number,
  apiBase: string = API_BASE,
) {
  return request.delete(`${apiBase}/api/salon-closures/${id}`, { headers: authHeaders(token) });
}

export async function calendarBlocksApi(
  request: APIRequestContext,
  token: string,
  fromIso: string,
  toIso: string,
  apiBase: string = API_BASE,
) {
  const res = await request.get(
    `${apiBase}/api/calendar-blocks?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
    { headers: authHeaders(token) },
  );
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as Array<{
    kind: string;
    id: number;
    professionalId?: number;
    startAt: string;
    endAt: string;
    allDay: boolean;
    reason?: string;
  }>;
}

/** A professional with system access: created, invited, activated and logged in. */
export async function createProfessionalWithLogin(
  request: APIRequestContext,
  adminToken: string,
  fullName: string,
  email: string,
  apiBase: string = API_BASE,
): Promise<{ id: number; email: string; password: string; token: string }> {
  const created = await request.post(`${apiBase}/api/professionals`, {
    headers: authHeaders(adminToken),
    data: { fullName, email, systemAccessAllowed: true },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const pro = (await created.json()) as { id: number };
  const grant = await request.post(`${apiBase}/api/professionals/${pro.id}/grant-access`, {
    headers: authHeaders(adminToken),
  });
  expect(grant.ok(), await grant.text()).toBeTruthy();
  const { rawToken } = (await grant.json()) as { rawToken: string };
  const password = "Prof-Pass-2026!";
  const act = await request.post(`${apiBase}/api/auth/activate`, {
    data: { token: rawToken, password, confirmPassword: password },
  });
  expect(act.ok(), await act.text()).toBeTruthy();
  const login = await request.post(`${apiBase}/api/auth/login`, { data: { email, password } });
  expect(login.ok(), await login.text()).toBeTruthy();
  const token = ((await login.json()) as { accessToken: string }).accessToken;
  return { id: pro.id, email, password, token };
}

// ── RSV-02: «Reservas online» configuration ───────────────────────────────────────────────────

export type BookingSettingsApi = {
  slug: string | null;
  publicUrl: string | null;
  acceptingBookings: boolean;
  serverConfigured: boolean;
  readiness: { ready: boolean; missing: string[] };
  welcomeMessage: string | null;
  showAddress: boolean;
  showPhone: boolean;
  minNoticeHours: number;
  horizonDays: number;
  stepMinutes: number;
  maxFutureAppointments: number;
  allowAnyProfessional: boolean;
  requireApproval: boolean;
  approvalExpiryHours: number;
  cancelDeadlineHours: number;
  cancelPolicyText: string | null;
  notifyEmail: string | null;
  defaultNotifyEmail: string | null;
  whatsapp: {
    available: boolean;
    platformConfigured: boolean;
    bookingConfirmations: boolean;
    reminders: boolean;
    replyButtons: boolean;
    showSalonPhone: boolean;
    salonPhoneAvailable: boolean;
    consentCount: number;
    clientCount: number;
  };
};

export type BookingCatalogApi = {
  services: Array<{ id: number; name: string; categoryName: string | null; durationMinutes: number; bookable: boolean }>;
  professionals: Array<{ id: number; name: string; bookable: boolean; serviceIds: number[]; hasSchedule: boolean }>;
};

export async function getBookingSettingsApi(
  request: APIRequestContext,
  token: string,
  apiBase: string = API_BASE,
) {
  return request.get(`${apiBase}/api/booking/settings`, { headers: authHeaders(token) });
}

/**
 * PUT as the salon's own administrator, exactly as the real API answers (a `slug` is refused with
 * 403 `BOOKING_SLUG_PLATFORM_ONLY`: the address belongs to the platform, RSV-02e).
 */
export async function putBookingSettingsRawApi(
  request: APIRequestContext,
  token: string,
  changes: Record<string, unknown>,
  apiBase: string = API_BASE,
) {
  return request.put(`${apiBase}/api/booking/settings`, { headers: authHeaders(token), data: changes });
}

/**
 * PUT with only the fields to change (everything else is left as it is). The address is not the
 * salon's to change any more, so when `changes.slug` is given it is seeded for the caller's salon
 * with the e2e support endpoint first, and the rest goes through the real API. Tests that assert
 * who may set the address use {@link putBookingSettingsRawApi} and {@link putBookingAddressApi}.
 */
export async function putBookingSettingsApi(
  request: APIRequestContext,
  token: string,
  changes: Record<string, unknown>,
  apiBase: string = API_BASE,
) {
  const { slug, ...rest } = changes;
  if (slug !== undefined && slug !== null) {
    await setBookingSettings(request, token, { slug: String(slug) }, apiBase);
  }
  return putBookingSettingsRawApi(request, token, rest, apiBase);
}

/** The Platform Admin reads a salon's public booking address (RSV-02e). */
export async function getBookingAddressApi(
  request: APIRequestContext,
  platformToken: string,
  tenantId: number,
  apiBase: string = API_BASE,
) {
  return request.get(`${apiBase}/api/platform/tenants/${tenantId}/booking-address`, {
    headers: authHeaders(platformToken),
  });
}

/** The Platform Admin sets a salon's public booking address (RSV-02e): the only way to change it. */
export async function putBookingAddressApi(
  request: APIRequestContext,
  platformToken: string,
  tenantId: number,
  slug: string,
  apiBase: string = API_BASE,
) {
  return request.put(`${apiBase}/api/platform/tenants/${tenantId}/booking-address`, {
    headers: authHeaders(platformToken),
    data: { slug },
  });
}

export async function getBookingCatalogApi(
  request: APIRequestContext,
  token: string,
  apiBase: string = API_BASE,
) {
  return request.get(`${apiBase}/api/booking/catalog`, { headers: authHeaders(token) });
}

export async function putBookingCatalogApi(
  request: APIRequestContext,
  token: string,
  body: {
    serviceIds: number[];
    professionals: Array<{ id: number; bookable: boolean; serviceIds: number[] }>;
  },
  apiBase: string = API_BASE,
) {
  return request.put(`${apiBase}/api/booking/catalog`, { headers: authHeaders(token), data: body });
}

/** The salon back to «never configured» (e2e support): the settings row is removed. */
export async function resetBookingSettings(
  request: APIRequestContext,
  token: string,
  apiBase: string = API_BASE,
) {
  const res = await request.delete(`${apiBase}/api/admin/booking-test-support/settings`, {
    headers: authHeaders(token),
  });
  expect(res.ok(), await res.text()).toBeTruthy();
}

// ── RSV-07: the salon's online requests ───────────────────────────────────────────────────────

export type RequestItemApi = {
  id: number;
  status: string;
  clientName: string | null;
  clientPhone: string | null;
  serviceName: string;
  professionalName: string;
  startAt: string;
  requestedAt: string | null;
  expiresAt: string | null;
  note: string | null;
  proposalSent: boolean;
  lastNotice: { event: string; status: string; emailFallbackSent: boolean } | null;
};

export async function listRequestsApi(
  request: APIRequestContext,
  token: string,
  apiBase: string = API_BASE,
) {
  return request.get(`${apiBase}/api/booking/requests`, { headers: authHeaders(token) });
}

export async function requestsCountApi(
  request: APIRequestContext,
  token: string,
  apiBase: string = API_BASE,
) {
  return request.get(`${apiBase}/api/booking/requests/count`, { headers: authHeaders(token) });
}

export async function answerRequestApi(
  request: APIRequestContext,
  token: string,
  id: number,
  action: "approve" | "reject" | "propose",
  body?: { reason?: string },
  apiBase: string = API_BASE,
) {
  return request.post(`${apiBase}/api/booking/requests/${id}/${action}`, {
    headers: authHeaders(token),
    data: body ?? {},
  });
}

/** e2e support: runs the expiry job as if it were `now`. */
export async function runRequestExpiry(
  request: APIRequestContext,
  token: string,
  now: Date,
  apiBase: string = API_BASE,
) {
  const res = await request.post(
    `${apiBase}/api/admin/booking-test-support/run-request-expiry?now=${encodeURIComponent(now.toISOString())}`,
    { headers: authHeaders(token) },
  );
  expect(res.ok(), await res.text()).toBeTruthy();
}

// ── RSV-10: share, QR and origin ──────────────────────────────────────────────────────────────

export type BookingShareApi = {
  salonName: string;
  url: string;
  instagramText: string;
  whatsappText: string;
  links: Array<{ origin: string; url: string }>;
  counts: Array<{ origin: string; count: number }>;
  days: number;
};

export async function getShareApi(request: APIRequestContext, token: string, apiBase: string = API_BASE) {
  return request.get(`${apiBase}/api/booking/share`, { headers: authHeaders(token) });
}

export async function getShareQrApi(
  request: APIRequestContext,
  token: string,
  origin?: string,
  apiBase: string = API_BASE,
) {
  const q = origin === undefined ? "" : `?c=${encodeURIComponent(origin)}`;
  return request.get(`${apiBase}/api/booking/share/qr${q}`, { headers: authHeaders(token) });
}

export const countOf = (share: BookingShareApi, origin: string) =>
  share.counts.find((c) => c.origin === origin)?.count ?? 0;
