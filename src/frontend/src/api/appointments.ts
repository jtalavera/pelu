import { femmeJson, femmePostJson, femmePutJson, femmePatchJson } from "./femmeClient";

export type PageResponse<T> = {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
};

export type AppointmentStatus =
  | "PENDING"
  | "CONFIRMED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED"
  | "NO_SHOW";

export type Appointment = {
  id: number;
  clientId: number | null;
  clientName: string | null;
  professionalId: number;
  professionalName: string;
  serviceId: number;
  serviceName: string;
  durationMinutes: number;
  startAt: string;
  endAt: string;
  status: AppointmentStatus;
  cancelReason: string | null;
  /** Issue #218 follow-up: null until the ~24h-ahead reminder email was sent for this appointment. */
  reminderSentAt: string | null;
  /** HU-69: the client's birthday falls on this appointment's day (never reveals date or age). */
  clientBirthdayOnDay?: boolean;
  /** The ficha de servicio of this turno; null while it has none. */
  serviceRecordId?: number | null;
  /** The issued invoice that charged this turno; null while it is not charged. */
  invoiceId?: number | null;
  /** RSV-07: where the turno came from; the Agenda labels the ONLINE ones. */
  source?: "STAFF" | "ONLINE" | "ASSISTANT";
  /** HU-FTE-06: the TYPE of the client's health alert for this turno (never the detail), or null. */
  patchAlert?: "POSITIVE" | "NO_VALID_TEST" | "ALLERGY" | null;
};

export type AppointmentCreateRequest = {
  clientId: number | null;
  professionalId: number;
  serviceId: number;
  startAt: string;
  /** Length of the turno in minutes (5–480); omitted = the service's own duration. */
  durationMinutes?: number;
};

export type AppointmentUpdateRequest = {
  clientId: number | null;
  professionalId: number;
  serviceId: number;
  startAt: string;
  /** Length of the turno in minutes (5–480); omitted = the service's own duration. */
  durationMinutes?: number;
};

export type AppointmentStatusUpdateRequest = {
  status: AppointmentStatus;
  cancelReason?: string | null;
};

export function listAppointments(
  from: string,
  to: string,
  professionalId?: number | null,
  clientId?: number | null,
): Promise<Appointment[]> {
  const params = new URLSearchParams({ from, to });
  if (professionalId != null) {
    params.set("professionalId", String(professionalId));
  }
  if (clientId != null) {
    params.set("clientId", String(clientId));
  }
  return femmeJson<Appointment[]>(`/api/appointments?${params.toString()}`);
}

export function getAppointment(id: number): Promise<Appointment> {
  return femmeJson<Appointment>(`/api/appointments/${id}`);
}

export function createAppointment(req: AppointmentCreateRequest): Promise<Appointment> {
  return femmePostJson<Appointment>("/api/appointments", req);
}

export function updateAppointmentStatus(
  id: number,
  req: AppointmentStatusUpdateRequest,
): Promise<Appointment> {
  return femmePatchJson<Appointment>(`/api/appointments/${id}/status`, req);
}

export function updateAppointment(id: number, req: AppointmentUpdateRequest): Promise<Appointment> {
  return femmePutJson<Appointment>(`/api/appointments/${id}`, req);
}

/**
 * Paged client appointment history — past appointments within the last 6 months,
 * newest first. Uses `GET /api/appointments/history`.
 */
export function listClientAppointmentHistory(
  clientId: number,
  page: number,
  size: number,
): Promise<PageResponse<Appointment>> {
  const params = new URLSearchParams({
    clientId: String(clientId),
    page: String(page),
    size: String(size),
  });
  return femmeJson<PageResponse<Appointment>>(`/api/appointments/history?${params.toString()}`);
}

export const EDITABLE_STATUSES: AppointmentStatus[] = ["PENDING", "CONFIRMED"];

export const ALL_STATUSES: AppointmentStatus[] = [
  "PENDING",
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
];

/**
 * Statuses shown on the week calendar grid (HU-19). «Completado» stays on it (outlined, marked
 * «Cobrado» when it has a comprobante): a turno is often charged before its time has passed.
 */
export const CALENDAR_GRID_STATUSES: AppointmentStatus[] = [
  "PENDING",
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
];
