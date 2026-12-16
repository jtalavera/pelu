import { femmeJson, femmePostJson, femmePutJson } from "./femmeClient";

/** HU-FTE-06: allergies, patch tests and their alerts (health data, RT-08). */

export const ALLERGEN_CODES = ["PPD", "AMMONIA", "LATEX", "ACRYLIC", "FRAGRANCE", "OTHER"] as const;
export type AllergenCode = (typeof ALLERGEN_CODES)[number];
export const ALLERGY_NOTES_MAX = 500;
export const PATCH_NOTES_MAX = 500;
export const PATCH_PRODUCT_MAX = 120;
export const PATCH_REASON_MAX = 300;

export type PatchResult = "NEGATIVE" | "POSITIVE" | "PENDING";
export type PatchStatus = "NONE" | "PENDING" | "VALID" | "EXPIRED" | "POSITIVE";

export type AllergyView = {
  allergens: AllergenCode[];
  notes: string | null;
  surveyedOn: string | null;
  updatedAt: string | null;
  registered: boolean;
};

export type PatchTest = {
  id: number;
  performedOn: string;
  product: string;
  result: PatchResult;
  notes: string | null;
  createdByName: string | null;
  createdAt: string;
  voided: boolean;
  voidReason: string | null;
};

export type ClientAlerts = {
  allergy: boolean;
  patchStatus: PatchStatus;
  validityMonths: number;
  lastTestOn: string | null;
};

export type PatchSettings = {
  validityMonths: number;
  blockOnPositive: boolean;
  services: Array<{ id: number; name: string; requiresPatchTest: boolean }>;
};

const client = (id: number) => `/api/clients/${id}`;

export const getAllergies = (clientId: number) =>
  femmeJson<AllergyView>(`${client(clientId)}/allergies`, { json: false });

export const saveAllergies = (clientId: number, body: { allergens: AllergenCode[]; notes: string | null }) =>
  femmePutJson<AllergyView>(`${client(clientId)}/allergies`, body);

export const listPatchTests = (clientId: number) =>
  femmeJson<PatchTest[]>(`${client(clientId)}/patch-tests`, { json: false });

export const addPatchTest = (
  clientId: number,
  body: { performedOn: string; product: string; result: PatchResult; notes: string | null },
) => femmePostJson<PatchTest>(`${client(clientId)}/patch-tests`, body);

export const voidPatchTest = (clientId: number, testId: number, reason: string) =>
  femmePostJson<PatchTest>(`${client(clientId)}/patch-tests/${testId}/void`, { reason });

export const getClientAlerts = (clientId: number) =>
  femmeJson<ClientAlerts>(`${client(clientId)}/alerts`, { json: false });

export const getPatchSettings = () => femmeJson<PatchSettings>("/api/settings/patch-tests", { json: false });

export const savePatchSettings = (body: {
  validityMonths?: number;
  blockOnPositive?: boolean;
  requiredServiceIds?: number[];
}) => femmePutJson<PatchSettings>("/api/settings/patch-tests", body);

/** The alert types the screens draw (HU-FTE-06 criterio 5), from the alerts of one client. */
export type AlertKind = "allergy" | "missing" | "none" | "positive";

export function alertKinds(a: ClientAlerts, requiresTest: boolean, positiveAlways = false): AlertKind[] {
  const out: AlertKind[] = [];
  if (a.allergy) out.push("allergy");
  if (a.patchStatus === "POSITIVE") {
    if (requiresTest || positiveAlways) out.push("positive");
  } else if (requiresTest && a.patchStatus !== "VALID") {
    out.push(a.patchStatus === "NONE" ? "none" : "missing");
  }
  return out;
}
