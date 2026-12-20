import { femmeJson } from "./femmeClient";
import type { PageResponse } from "./pagination";

/** HU-106: one line of «Avisos enviados» — a WhatsApp message or an email sent to a client. */
export type ClientNotice = {
  /** `WA-<n>` or `EM-<n>`. */
  id: string;
  channel: "WHATSAPP" | "EMAIL";
  /** Why it went out: REMINDER, BOOKING, INVOICE, INVOICE_CANCELLATION, … */
  purpose: string;
  recipient: string;
  /** Emails only. */
  subject: string | null;
  /** WhatsApp only. */
  template: string | null;
  /** PENDING, SENT, DELIVERED, READ, FAILED, CANCELLED and, for emails, NOT_SENT (channel off). */
  status: string;
  errorCode: string | null;
  clientId: number | null;
  clientName: string | null;
  appointmentId: number | null;
  appointmentStartAt: string | null;
  invoiceId: number | null;
  /** A failed WhatsApp whose client was told by email instead. */
  emailFallback: boolean;
  attempts: number | null;
  occurredAt: string;
};

export type ClientNoticeQuery = {
  channel?: "" | "WHATSAPP" | "EMAIL";
  /** `PROBLEMS` keeps what did not go out. */
  status?: "" | "PROBLEMS";
  from?: string;
  to?: string;
  q?: string;
  page?: number;
  size?: number;
};

export function listClientNotices(query: ClientNoticeQuery): Promise<PageResponse<ClientNotice>> {
  const qs = new URLSearchParams();
  if (query.channel) qs.set("channel", query.channel);
  if (query.status) qs.set("status", query.status);
  if (query.from) qs.set("from", query.from);
  if (query.to) qs.set("to", query.to);
  if (query.q?.trim()) qs.set("q", query.q.trim());
  qs.set("page", String(query.page ?? 0));
  qs.set("size", String(query.size ?? 20));
  return femmeJson<PageResponse<ClientNotice>>(`/api/client-notices?${qs.toString()}`);
}
