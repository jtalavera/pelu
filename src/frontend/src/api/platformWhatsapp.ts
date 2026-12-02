import { authHeaders } from "./authHeaders";
import { apiBaseUrl } from "./baseUrl";
import { femmeJson, femmePostJson, femmePutJson } from "./femmeClient";

/** HU-WAP-01/02: Platform Admin view of the shared WhatsApp channel. */
export type WhatsAppTemplateRow = {
  name: string;
  language: string;
  category: "AUTHENTICATION" | "UTILITY" | string;
  bodyVariables: number;
  buttons: number;
  bodyText: string | null;
  status: string;
  reason: string | null;
  checkedAt: string | null;
};

export type PlatformAlertRow = {
  id: number;
  category: string;
  subject: string;
  detail: string | null;
  createdAt: string;
};

export type WhatsAppStatus = {
  enabled: boolean;
  provider: string;
  operational: boolean;
  configurationProblems: string[];
  apiVersion: string;
  templates: WhatsAppTemplateRow[];
  alerts: PlatformAlertRow[];
};

export function getWhatsAppStatus(): Promise<WhatsAppStatus> {
  return femmeJson<WhatsAppStatus>("/api/platform/whatsapp/status", { json: false });
}

export function refreshWhatsAppTemplates(): Promise<WhatsAppStatus> {
  return femmeJson<WhatsAppStatus>("/api/platform/whatsapp/templates/refresh", {
    method: "POST",
  });
}

export function acknowledgeWhatsAppAlert(id: number): Promise<WhatsAppStatus> {
  return femmeJson<WhatsAppStatus>(`/api/platform/whatsapp/alerts/${id}/acknowledge`, {
    method: "POST",
  });
}

export function sendWhatsAppTest(to: string, template: string): Promise<{ wamid: string }> {
  return femmePostJson<{ wamid: string }>("/api/platform/whatsapp/test-send", { to, template });
}

// ── HU-WAP-08: emergency switch, limits, number health, consumption and the monthly report ──────

/** What Meta last told us about the number: `GREEN`, `YELLOW`, `RED` or `UNKNOWN`. */
export type NumberHealth = {
  quality: string;
  messagingLimit: string | null;
  lastEvent: string | null;
  updatedAt: string | null;
};

/** Daily caps (0 = no cap), thresholds that only alert, and the abuse and failure-rate limits. */
export type WhatsAppLimits = {
  otpPerSalonPerDay: number;
  otpGlobalPerDay: number;
  messagesGlobalPerDay: number;
  remindersAlertPerSalonDay: number;
  abusePhonesPerIpPerHour: number;
  abusePhonesPerSalonPerHour: number;
  failureRateMinMessages: number;
  failureRatePercent: number;
};

export type PlatformControls = {
  emergencyOff: boolean;
  emergencyOffAt: string | null;
  limits: WhatsAppLimits;
  health: NumberHealth;
  today: { date: string; byPurpose: Record<string, number>; total: number };
};

export type UsageReportRow = {
  tenantId: number;
  tenantName: string;
  otp: number;
  booking: number;
  reminder: number;
  other: number;
  total: number;
};

export type UsageReport = { month: string; rows: UsageReportRow[]; total: number };

export function getPlatformControls(): Promise<PlatformControls> {
  return femmeJson<PlatformControls>("/api/platform/whatsapp/controls", { json: false });
}

export function savePlatformLimits(limits: WhatsAppLimits): Promise<PlatformControls> {
  return femmePutJson<PlatformControls>("/api/platform/whatsapp/limits", limits);
}

/** `off = true` stops every WhatsApp send at once: codes and notices go by email. */
export function setPlatformEmergency(off: boolean): Promise<PlatformControls> {
  return femmePostJson<PlatformControls>("/api/platform/whatsapp/emergency", { off });
}

export function getUsageReport(month?: string): Promise<UsageReport> {
  const q = month ? `?month=${encodeURIComponent(month)}` : "";
  return femmeJson<UsageReport>(`/api/platform/whatsapp/usage/report${q}`, { json: false });
}

/** The report as a CSV (needs the session, so it is fetched as a blob). */
export async function fetchUsageReportCsv(month: string): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(
    `${apiBaseUrl()}/api/platform/whatsapp/usage/report.csv?month=${encodeURIComponent(month)}`,
    { headers: authHeaders({ json: false }) },
  );
  if (!res.ok) throw new Error(await res.text());
  return { blob: await res.blob(), filename: `whatsapp-usage-${month}.csv` };
}
