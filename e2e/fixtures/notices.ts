import { expect, type APIRequestContext } from "@playwright/test";

import { API_BASE, authHeaders } from "./api";

/**
 * HU-106 · «Avisos enviados». `ClientNoticeTestSupportController` (only where the demo data is
 * seeded) plants an email notice of any age/status for the caller's salon and runs the 3-month
 * retention job now. Real notices come from the real flows (reminders, booking, invoices).
 */
const SUPPORT = `${API_BASE}/api/admin/client-notice-test-support`;

export type NoticeItem = {
  id: string;
  channel: "WHATSAPP" | "EMAIL";
  purpose: string;
  status: string;
  recipient: string;
  subject: string | null;
  errorCode: string | null;
  clientId: number | null;
  clientName: string | null;
  appointmentId: number | null;
  occurredAt: string;
  emailFallback: boolean;
};

export type NoticePage = { content: NoticeItem[]; totalElements: number };

export type SeedNotice = {
  purpose?: "REMINDER" | "BOOKING" | "INVOICE" | "INVOICE_CANCELLATION";
  recipient: string;
  subject?: string;
  status: "SENT" | "NOT_SENT" | "FAILED";
  errorCode?: string;
  clientId?: number;
  appointmentId?: number;
  ageDays?: number;
};

export async function seedEmailNotice(
  request: APIRequestContext,
  token: string,
  body: SeedNotice,
): Promise<number> {
  const res = await request.post(`${SUPPORT}/seed`, { headers: authHeaders(token), data: body });
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { id: number }).id;
}

export async function runNoticeRetention(request: APIRequestContext, token: string) {
  const res = await request.post(`${SUPPORT}/retention`, { headers: authHeaders(token) });
  expect(res.ok(), await res.text()).toBeTruthy();
}

export async function listNoticesRaw(request: APIRequestContext, token: string, query = "") {
  return request.get(`${API_BASE}/api/client-notices${query}`, { headers: authHeaders(token) });
}

export async function listNotices(
  request: APIRequestContext,
  token: string,
  query = "",
): Promise<NoticePage> {
  const res = await listNoticesRaw(request, token, query);
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as NoticePage;
}
