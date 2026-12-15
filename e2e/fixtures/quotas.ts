import { expect, type APIRequestContext } from "@playwright/test";

import { API_BASE, authHeaders } from "./api";

/** Monthly quotas per salon (Platform → Cupos mensuales). */
export type QuotaDefaults = { whatsappMonthlyPerSalon: number; invoicesMonthlyPerSalon: number; warnPercent: number };

export type SalonQuota = {
  tenantId: number;
  tenantName: string;
  whatsappOverride: number | null;
  invoicesOverride: number | null;
  whatsappLimit: number;
  invoicesLimit: number;
  whatsappUsed: number;
  invoicesUsed: number;
};

export type QuotaScreen = {
  overview: { month: string; defaults: QuotaDefaults; salons: SalonQuota[] };
  alerts: Array<{ id: number; category: string; subject: string; detail: string | null }>;
};

const QUOTAS = `${API_BASE}/api/platform/quotas`;

/** Every quota out of the way (0 = none), as the e2e backend starts. */
export const NO_QUOTAS: QuotaDefaults = { whatsappMonthlyPerSalon: 0, invoicesMonthlyPerSalon: 0, warnPercent: 80 };

export async function getQuotasApi(request: APIRequestContext, platformToken: string, month?: string): Promise<QuotaScreen> {
  const q = month ? `?month=${encodeURIComponent(month)}` : "";
  const res = await request.get(`${QUOTAS}${q}`, { headers: authHeaders(platformToken) });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as QuotaScreen;
}

export async function putQuotaDefaults(request: APIRequestContext, platformToken: string, defaults: QuotaDefaults) {
  return request.put(`${QUOTAS}/defaults`, { headers: authHeaders(platformToken), data: defaults });
}

/** Both `null` removes the salon's own quota. */
export async function putSalonQuota(
  request: APIRequestContext,
  platformToken: string,
  tenantId: number,
  whatsappMonthlyLimit: number | null,
  invoicesMonthlyLimit: number | null,
) {
  return request.put(`${QUOTAS}/tenants/${tenantId}`, {
    headers: authHeaders(platformToken),
    data: { whatsappMonthlyLimit, invoicesMonthlyLimit },
  });
}

export async function salonQuota(request: APIRequestContext, platformToken: string, tenantId: number): Promise<SalonQuota> {
  const screen = await getQuotasApi(request, platformToken);
  const row = screen.overview.salons.find((s) => s.tenantId === tenantId);
  expect(row, `salon ${tenantId} in the quota overview`).toBeTruthy();
  return row as SalonQuota;
}

/** The open quota alerts of a category (any salon). */
export async function quotaAlerts(request: APIRequestContext, platformToken: string, category?: string) {
  const { alerts } = await getQuotasApi(request, platformToken);
  return alerts.filter((a) => !category || a.category === category);
}

/** Dismisses every open quota alert (so each test starts clean). */
export async function acknowledgeQuotaAlerts(request: APIRequestContext, platformToken: string) {
  for (const a of await quotaAlerts(request, platformToken)) {
    await request.post(`${API_BASE}/api/platform/whatsapp/alerts/${a.id}/acknowledge`, {
      headers: authHeaders(platformToken),
    });
  }
}

/** Puts the platform back to "no quotas, no override on this salon, no open quota alerts". */
export async function resetQuotas(request: APIRequestContext, platformToken: string, tenantId: number) {
  expect((await putQuotaDefaults(request, platformToken, NO_QUOTAS)).ok()).toBeTruthy();
  expect((await putSalonQuota(request, platformToken, tenantId, null, null)).ok()).toBeTruthy();
  await acknowledgeQuotaAlerts(request, platformToken);
}
