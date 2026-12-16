import { femmeJson, femmePutJson } from "./femmeClient";
import type { PlatformAlertRow } from "./platformWhatsapp";

/** Platform defaults of every salon's monthly quota (0 = no quota) and the pre-warning percent. */
export type QuotaDefaults = {
  whatsappMonthlyPerSalon: number;
  invoicesMonthlyPerSalon: number;
  warnPercent: number;
};

/** One salon: its resolved quotas, whether they are its own, and what it used in the month. */
export type SalonQuota = {
  tenantId: number;
  tenantName: string;
  /** The salon's own WhatsApp quota, or `null` when it follows the default. */
  whatsappOverride: number | null;
  invoicesOverride: number | null;
  whatsappLimit: number;
  invoicesLimit: number;
  whatsappUsed: number;
  invoicesUsed: number;
};

export type QuotaOverview = { month: string; defaults: QuotaDefaults; salons: SalonQuota[] };

export type QuotaScreen = { overview: QuotaOverview; alerts: PlatformAlertRow[] };

export function getQuotas(month?: string): Promise<QuotaScreen> {
  const q = month ? `?month=${encodeURIComponent(month)}` : "";
  return femmeJson<QuotaScreen>(`/api/platform/quotas${q}`, { json: false });
}

export function saveQuotaDefaults(defaults: QuotaDefaults): Promise<QuotaScreen> {
  return femmePutJson<QuotaScreen>("/api/platform/quotas/defaults", defaults);
}

/** Both `null` removes the salon's own quota (it goes back to the default). */
export function saveSalonQuota(
  tenantId: number,
  whatsappMonthlyLimit: number | null,
  invoicesMonthlyLimit: number | null,
): Promise<QuotaScreen> {
  return femmePutJson<QuotaScreen>(`/api/platform/quotas/tenants/${tenantId}`, {
    whatsappMonthlyLimit,
    invoicesMonthlyLimit,
  });
}
