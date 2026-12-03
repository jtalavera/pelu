import { femmeJson, femmePutJson } from "./femmeClient";

/** HU-FTE-01 (B1): the technical record of each visit, inside the service record (ficha). */

/** Templates the system defines; today only `COLOR` and `LIBRE` are available (the rest arrive later). */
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

/** Values of a record; the fields depend on the template (see `technicalFields`). */
export type TechnicalValues = Record<string, string | number>;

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
  | { key: string; kind: "rating" };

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
    default:
      return [{ key: "generalNotes", kind: "textarea", max: 1000 }];
  }
}
