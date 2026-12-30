import { femmeJson, femmePostJson } from "./femmeClient";
import type { PageResponse } from "./pagination";

export type ClientListFilterParams = {
  q?: string;
  active?: boolean;
  withRuc?: boolean;
  isNew?: boolean;
};

export type ListClientsPagedParams = ClientListFilterParams & {
  page?: number;
  size?: number;
};

function filterQueryString(params: ClientListFilterParams): URLSearchParams {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.active != null) qs.set("active", String(params.active));
  if (params.withRuc != null) qs.set("withRuc", String(params.withRuc));
  if (params.isNew != null) qs.set("isNew", String(params.isNew));
  return qs;
}

export function listClientsPaged<T>(
  params: ListClientsPagedParams,
): Promise<PageResponse<T>> {
  const qs = filterQueryString(params);
  if (params.page != null) qs.set("page", String(params.page));
  if (params.size != null) qs.set("size", String(params.size));
  return femmeJson<PageResponse<T>>(`/api/clients/page?${qs.toString()}`);
}

/** Fetches every client matching the filters (no pagination) — used by CSV export. */
export function listClientsAll<T>(params: ClientListFilterParams): Promise<T[]> {
  const qs = filterQueryString(params);
  return femmeJson<T[]>(`/api/clients?${qs.toString()}`);
}

// ── HU-112: posibles duplicados ──────────────────────────────────────────────

export type DuplicateClient = {
  id: number;
  fullName: string;
  phone: string | null;
  email: string | null;
  lastVisitAt?: string | null;
  whatsappOptIn?: boolean;
  acquisitionChannel?: string | null;
};

export type DuplicateMember = {
  client: DuplicateClient;
  appointments: number;
  invoices: number;
  serviceRecords: number;
  nextAppointmentAt: string | null;
  createdAt: string | null;
};

export type DuplicateGroup = {
  fullName: string;
  phone: string | null;
  /** HU-144: the CI / RUC the fichas share, as written on the ficha with the most history. */
  document: string | null;
  members: DuplicateMember[];
};

export type MergeClientsResult = {
  mergedClientId: number;
  appointments: number;
  invoices: number;
  serviceRecords: number;
};

export async function listClientDuplicates(): Promise<DuplicateGroup[]> {
  const res = await femmeJson<{ groups: DuplicateGroup[] }>("/api/clients/duplicates");
  return res.groups ?? [];
}

/** Merges {@code mergeId} into {@code keepId}; {@code email} is the one the kept ficha ends with. */
export function mergeClients(
  keepId: number,
  mergeId: number,
  email: string | null,
): Promise<MergeClientsResult> {
  return femmePostJson<MergeClientsResult>(`/api/clients/${keepId}/merge`, {
    mergeClientId: mergeId,
    email,
  });
}

/** «No es la misma persona»: the pair is never suggested again. */
export function dismissDuplicate(id: number, otherId: number): Promise<void> {
  return femmePostJson<void>(`/api/clients/${id}/not-duplicate`, { otherClientId: otherId });
}
