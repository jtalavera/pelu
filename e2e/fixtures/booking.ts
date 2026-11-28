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
