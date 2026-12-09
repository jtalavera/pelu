import { femmeJson, femmePostJson, femmePutJson } from "./femmeClient";
import { authHeaders } from "./authHeaders";
import { apiBaseUrl } from "./baseUrl";
import type { PageResponse } from "./pagination";

export type TipReportRow = {
  professionalId: number;
  professionalName: string;
  amount: number;
  /** Null for a manual tip (it has no client). */
  clientName: string | null;
  serviceDateTime: string;
  /** Only manual tips (loaded by hand by the administrator) carry the fields below. */
  manualTipId?: number | null;
  note?: string | null;
  createdByName?: string | null;
  /** Voided manual tips are listed but never counted in any total. */
  voided?: boolean;
  voidReason?: string | null;
  voidedByName?: string | null;
  /** Only tips left after the invoice was issued (HU-73) carry the fields below. */
  lateTipId?: number | null;
  paymentMethod?: string | null;
  cardBrand?: string | null;
  invoiceNumberFormatted?: string | null;
};

export type TipReportProfessionalTotal = {
  professionalId: number;
  professionalName: string;
  total: number;
};

export type TipReportResponse = {
  rows: TipReportRow[];
  professionalTotals: TipReportProfessionalTotal[];
  grandTotal: number;
  withdrawalsTotal: number;
  withdrawalsByProfessional: TipReportProfessionalTotal[];
};

export type ProfessionalTipBalance = {
  professionalId: number;
  professionalName: string;
  balance: number;
};

export type TipWithdrawalHistoryItem = {
  id: number;
  professionalName: string;
  amount: number;
  withdrawnAt: string;
};

export type CreateTipWithdrawalResponse = {
  withdrawal: TipWithdrawalHistoryItem;
  newBalance: number;
  /** Register the withdrawal was recorded on (null when the salon never had one). */
  cashSessionId?: number | null;
  /** True when that register was already closed. */
  afterClose?: boolean;
};

export type TipsReportParams = {
  from?: string;
  to?: string;
  professionalIds?: number[];
};

function buildReportQuery(params: TipsReportParams): string {
  const qs = new URLSearchParams();
  if (params.from) qs.set("from", params.from);
  if (params.to) qs.set("to", params.to);
  if (params.professionalIds && params.professionalIds.length > 0) {
    qs.set("professionalIds", params.professionalIds.join(","));
  }
  return qs.toString();
}

export function getTipsReport(params: TipsReportParams): Promise<TipReportResponse> {
  return femmeJson<TipReportResponse>(`/api/propinas/report?${buildReportQuery(params)}`);
}

/** Fetches the tips report PDF and triggers a browser file download on success. */
export async function downloadTipsReportPdf(params: TipsReportParams): Promise<void> {
  const url = `${apiBaseUrl()}/api/propinas/report/pdf?${buildReportQuery(params)}`;
  const res = await fetch(url, { headers: authHeaders({ json: false }) });
  if (!res.ok) {
    throw new Error(await res.text());
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filenameFromContentDisposition(res.headers.get("Content-Disposition")) ?? "propinas.pdf";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(blobUrl);
}

function filenameFromContentDisposition(contentDisposition: string | null): string | null {
  if (!contentDisposition) return null;
  const match = contentDisposition.match(/filename="?([^"]+)"?/);
  return match ? match[1] : null;
}

export function getProfessionalTipBalance(professionalId: number): Promise<ProfessionalTipBalance> {
  return femmeJson<ProfessionalTipBalance>(`/api/propinas/balance?professionalId=${professionalId}`);
}

export function createTipWithdrawal(
  professionalId: number,
  amount: number,
): Promise<CreateTipWithdrawalResponse> {
  return femmePostJson<CreateTipWithdrawalResponse>("/api/propinas/withdrawals", {
    professionalId,
    amount,
  });
}

export type ListTipWithdrawalsParams = {
  /** Omit to get the tenant-wide history (all professionals) for the last 3 months. */
  professionalId?: number;
  page?: number;
  size?: number;
};

export function listTipWithdrawalsPaged(
  params: ListTipWithdrawalsParams,
): Promise<PageResponse<TipWithdrawalHistoryItem>> {
  const qs = new URLSearchParams();
  if (params.professionalId != null) qs.set("professionalId", String(params.professionalId));
  if (params.page != null) qs.set("page", String(params.page));
  if (params.size != null) qs.set("size", String(params.size));
  return femmeJson<PageResponse<TipWithdrawalHistoryItem>>(`/api/propinas/withdrawals?${qs.toString()}`);
}

export type ManualTip = {
  id: number;
  professionalId: number;
  professionalName: string;
  amount: number;
  tippedAt: string;
  note: string | null;
  createdByName: string | null;
  voided: boolean;
  voidReason: string | null;
  voidedByName: string | null;
  /** How it was paid (null on tips loaded before it was recorded: they never entered a register). */
  paymentMethod: string | null;
  cardBrand: string | null;
  cardBrandOtherDescription: string | null;
};

export type ManualTipMutationResponse = {
  tip: ManualTip;
  /** The professional's accumulated tips after the change. */
  newBalance: number;
};

export type ManualTipPayload = {
  amount: number;
  /** ISO instant; the form sends noon (local time) of the chosen day. */
  tippedAt: string;
  note: string | null;
};

/** How a new manual tip was paid; it enters the open cash register with this method. */
export type ManualTipPayment = {
  paymentMethod: string;
  cardBrand: string | null;
  cardBrandOtherDescription: string | null;
};

/** Salon administrator only. */
export function createManualTip(
  professionalId: number,
  payload: ManualTipPayload & ManualTipPayment,
): Promise<ManualTipMutationResponse> {
  return femmePostJson<ManualTipMutationResponse>("/api/propinas/manual", {
    professionalId,
    ...payload,
  });
}

/** Salon administrator only. The professional cannot be changed once the tip exists. */
export function updateManualTip(
  id: number,
  payload: ManualTipPayload,
): Promise<ManualTipMutationResponse> {
  return femmePutJson<ManualTipMutationResponse>(`/api/propinas/manual/${id}`, payload);
}

/** Salon administrator only; the reason is mandatory. */
export function voidManualTip(id: number, reason: string): Promise<ManualTipMutationResponse> {
  return femmePostJson<ManualTipMutationResponse>(`/api/propinas/manual/${id}/void`, { reason });
}
