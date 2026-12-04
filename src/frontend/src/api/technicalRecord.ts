import { femmeJson, femmePutJson } from "./femmeClient";

/** HU-FTE-01 (B1): the technical record of each visit, inside the service record (ficha). */

/** Templates the system defines; all six are available since B5. */
export type TechnicalTemplateName = "COLOR" | "BARBERIA" | "UNAS" | "TRATAMIENTO" | "SPA" | "LIBRE";

export type TechnicalCategoryItem = {
  id: number;
  name: string;
  active: boolean;
  /** The template assigned to the category, or null (no technical record is asked). */
  template: TechnicalTemplateName | null;
  /** The template proposed from the category's name (only while none is assigned). */
  suggestion: TechnicalTemplateName | null;
};

export type TechnicalTemplatesView = {
  categories: TechnicalCategoryItem[];
  availableTemplates: TechnicalTemplateName[];
  /** «Avisar si falta el registro técnico antes de cobrar» (off by default, never blocks). */
  warnBeforeCharge: boolean;
};

export type TechnicalTemplatesUpdate = {
  assignments: Array<{ categoryId: number; template: TechnicalTemplateName | null }>;
  warnBeforeCharge?: boolean;
};

export function getTechnicalTemplates(): Promise<TechnicalTemplatesView> {
  return femmeJson<TechnicalTemplatesView>("/api/settings/technical-templates", { json: false });
}

export function saveTechnicalTemplates(body: TechnicalTemplatesUpdate): Promise<TechnicalTemplatesView> {
  return femmePutJson<TechnicalTemplatesView>("/api/settings/technical-templates", body);
}

/** HU-FTE-02: one zone of the color formula. Limits mirror the server's schema. */
export type FormulaUnit = "g" | "ml";
export type FormulaZone = "ROOT" | "LENGTHS" | "ENDS" | "TONER" | "OTHER";
export type FormulaVolume = "10" | "20" | "30" | "40" | "OTHER";
export type FormulaComponent = {
  /** A catalog product (its name is saved as of that moment), or absent for free text. */
  productId?: number;
  name: string;
  tone?: string;
  quantity: number;
  unit: FormulaUnit;
};
export type FormulaOxidizer = {
  volume: FormulaVolume;
  volumeOther?: string;
  quantity: number;
  unit: FormulaUnit;
  ratio?: string;
};
export type FormulaBlock = {
  zone: FormulaZone;
  zoneName?: string;
  components?: FormulaComponent[];
  oxidizer?: FormulaOxidizer;
  poseMinutes?: number;
};

export const FORMULA_MAX_BLOCKS = 4;
export const FORMULA_MAX_COMPONENTS = 6;

/** Values of a record; the fields depend on the template (see `technicalFields`). */
export type TechnicalValues = Record<string, string | number | FormulaBlock[]>;

/** A (service, professional) of the ficha whose category asks for a record. */
export type TechnicalSlot = {
  serviceId: number;
  serviceName: string;
  professionalId: number;
  professionalName: string;
  template: TechnicalTemplateName;
  /** The saved record, or null while it is missing. */
  entryId: number | null;
  editable: boolean;
};

export type TechnicalEntry = {
  id: number;
  serviceId: number;
  serviceName: string;
  professionalId: number;
  professionalName: string;
  template: TechnicalTemplateName;
  schemaVersion: number;
  values: TechnicalValues;
  basedOnEntryId: number | null;
  createdAt: string;
  updatedAt: string;
  editable: boolean;
};

export type TechnicalRecordView = {
  serviceRecordId: number;
  /** The ficha's client: whose history «Usar la fórmula de la última visita» draws from. */
  clientId: number;
  serviceRecordStatus: "OPEN" | "CLOSED" | "VOIDED";
  /** A charged ficha: the administrator corrects only with a reason. */
  correctionRequired: boolean;
  warnBeforeCharge: boolean;
  slots: TechnicalSlot[];
  entries: TechnicalEntry[];
  /** Records whose service is no longer on the ficha («Registros sin servicio asociado»). */
  orphans: TechnicalEntry[];
};

const entriesPath = (recordId: number) => `/api/service-records/${recordId}/technical-entries`;

export function getTechnicalEntries(recordId: number): Promise<TechnicalRecordView> {
  return femmeJson<TechnicalRecordView>(entriesPath(recordId), { json: false });
}

export function saveTechnicalEntry(
  recordId: number,
  body: {
    serviceId: number;
    professionalId: number;
    values: TechnicalValues;
    /** Mandatory (≤ 500) to correct a charged ficha. */
    correctionReason?: string;
    basedOnEntryId?: number | null;
  },
): Promise<TechnicalRecordView> {
  return femmePutJson<TechnicalRecordView>(entriesPath(recordId), body);
}

export function deleteTechnicalEntry(
  recordId: number,
  entryId: number,
  reason?: string,
): Promise<TechnicalRecordView> {
  const q = reason ? `?reason=${encodeURIComponent(reason)}` : "";
  return femmeJson<TechnicalRecordView>(`${entriesPath(recordId)}/${entryId}${q}`, {
    method: "DELETE",
    json: false,
  });
}

/** The field a `400 TECHNICAL_ENTRY_INVALID` names, or null for any other error. */
export function technicalErrorField(err: unknown): string | null {
  try {
    const body = JSON.parse(err instanceof Error ? err.message : String(err)) as {
      error?: string;
      field?: string;
    };
    return body.error === "TECHNICAL_ENTRY_INVALID" && body.field ? body.field : null;
  } catch {
    return null;
  }
}

/** The fields of each template, as the screen draws them (the server validates the same limits). */
export type TechnicalField =
  | { key: string; kind: "text"; max: number }
  | { key: string; kind: "textarea"; max: number }
  | { key: string; kind: "rating" }
  /** A closed list (B5): the options are the keys of `femme.technical.entry.option.<key>.<OPTION>`. */
  | { key: string; kind: "select"; options: string[] }
  /** A whole number between `min` and `max` (B5). */
  | { key: string; kind: "integer"; min: number; max: number };

const NOTES: TechnicalField = { key: "notes", kind: "textarea", max: 500 };
const GENERAL_NOTES: TechnicalField = { key: "generalNotes", kind: "textarea", max: 1000 };

export function technicalFields(template: TechnicalTemplateName): TechnicalField[] {
  switch (template) {
    case "COLOR":
      return [
        { key: "technique", kind: "text", max: 120 },
        { key: "result", kind: "text", max: 120 },
        { key: "rating", kind: "rating" },
        { key: "generalNotes", kind: "textarea", max: 1000 },
      ];
    case "LIBRE":
      return [
        { key: "notes", kind: "textarea", max: 2000 },
        { key: "generalNotes", kind: "textarea", max: 1000 },
      ];
    case "BARBERIA":
      return [
        { key: "comb", kind: "text", max: 20 },
        { key: "fade", kind: "select", options: ["NONE", "LOW", "MEDIUM", "HIGH", "OTHER"] },
        { key: "topLength", kind: "text", max: 40 },
        { key: "beard", kind: "text", max: 60 },
        { key: "products", kind: "text", max: 120 },
        NOTES,
        GENERAL_NOTES,
      ];
    case "UNAS":
      return [
        { key: "system", kind: "select", options: ["POLISH", "SEMI_PERMANENT", "GEL", "ACRYLIC", "OTHER"] },
        { key: "shape", kind: "text", max: 40 },
        { key: "length", kind: "text", max: 40 },
        { key: "colorBrand", kind: "text", max: 80 },
        { key: "design", kind: "text", max: 120 },
        { key: "touchUpWeeks", kind: "integer", min: 1, max: 12 },
        NOTES,
        GENERAL_NOTES,
      ];
    case "TRATAMIENTO":
      return [
        { key: "product", kind: "text", max: 80 },
        { key: "poseMinutes", kind: "integer", min: 0, max: 240 },
        { key: "temperature", kind: "text", max: 20 },
        NOTES,
        GENERAL_NOTES,
      ];
    case "SPA":
      return [
        { key: "zone", kind: "text", max: 80 },
        { key: "method", kind: "text", max: 80 },
        { key: "pressure", kind: "select", options: ["SOFT", "MEDIUM", "FIRM"] },
        { key: "products", kind: "text", max: 120 },
        { key: "contraindications", kind: "text", max: 200 },
        NOTES,
        GENERAL_NOTES,
      ];
    default:
      return [GENERAL_NOTES];
  }
}

/** HU-FTE-03: a record of one of the client's past visits. */
export type TechnicalHistoryItem = {
  entryId: number;
  serviceRecordId: number;
  visitDate: string;
  serviceId: number;
  serviceName: string;
  professionalId: number;
  professionalName: string;
  template: TechnicalTemplateName;
  schemaVersion: number;
  values: TechnicalValues;
  /** Products that were deactivated or removed since: they come back as free text. */
  unavailableProductIds: number[];
};

export function getClientTechnicalHistory(
  clientId: number,
  params: { template?: TechnicalTemplateName; excludeRecordId?: number; limit?: number } = {},
): Promise<TechnicalHistoryItem[]> {
  const qs = new URLSearchParams();
  if (params.template) qs.set("template", params.template);
  if (params.excludeRecordId != null) qs.set("excludeRecordId", String(params.excludeRecordId));
  if (params.limit != null) qs.set("limit", String(params.limit));
  const q = qs.toString();
  return femmeJson<TechnicalHistoryItem[]>(`/api/clients/${clientId}/technical-entries${q ? `?${q}` : ""}`, { json: false });
}

export type TechnicalHistoryPage = {
  content: TechnicalHistoryItem[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
};

/** HU-FTE-04: one page (0-based) of the client's technical history, newest first. */
export function getClientTechnicalHistoryPage(
  clientId: number,
  params: { template?: TechnicalTemplateName; professionalId?: number; page: number; size: number },
): Promise<TechnicalHistoryPage> {
  const qs = new URLSearchParams();
  if (params.template) qs.set("template", params.template);
  if (params.professionalId != null) qs.set("professionalId", String(params.professionalId));
  qs.set("page", String(params.page));
  qs.set("size", String(params.size));
  return femmeJson<TechnicalHistoryPage>(`/api/clients/${clientId}/technical-entries?${qs.toString()}`, { json: false });
}
