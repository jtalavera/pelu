import { femmeDeleteJson, femmeJson, femmePostJson, femmePutJson } from "./femmeClient";

/** RSV-01: absences of professionals and closures of the salon. */

export type TimeOffReason = "VACATION" | "LEAVE" | "TRAINING" | "OTHER";
export const TIME_OFF_REASONS: TimeOffReason[] = ["VACATION", "LEAVE", "TRAINING", "OTHER"];

export type TimeOffEntry = {
  id: number;
  /** Null for a salon closure. */
  professionalId: number | null;
  professionalName: string | null;
  allDay: boolean;
  /** ISO instants; the end is exclusive (an all-day block ends at the next midnight). */
  startAt: string;
  endAt: string;
  reason: TimeOffReason;
  note: string | null;
};

/** What the server takes: local days when `allDay`, ISO instants otherwise. */
export type TimeOffInput = {
  professionalId: number | null;
  allDay: boolean;
  startDate?: string;
  endDate?: string;
  startAt?: string;
  endAt?: string;
  reason: TimeOffReason;
  note: string | null;
};

export type TimeOffConflict = {
  appointmentId: number;
  startAt: string;
  endAt: string;
  status: string;
  clientName: string | null;
  serviceName: string;
  professionalId: number;
  professionalName: string;
};

/** What the calendar shades. `reason` only reaches the administrator. */
export type CalendarBlock = {
  kind: "TIME_OFF" | "CLOSURE";
  id: number;
  professionalId?: number;
  startAt: string;
  endAt: string;
  allDay: boolean;
  reason?: TimeOffReason;
};

export const listTimeOff = () => femmeJson<TimeOffEntry[]>("/api/time-off");
export const createTimeOff = (input: TimeOffInput) =>
  femmePostJson<TimeOffEntry>("/api/time-off", input);
export const updateTimeOff = (id: number, input: TimeOffInput) =>
  femmePutJson<TimeOffEntry>(`/api/time-off/${id}`, input);
export const deleteTimeOff = (id: number) => femmeDeleteJson(`/api/time-off/${id}`);

export const listClosures = () => femmeJson<TimeOffEntry[]>("/api/salon-closures");
export const createClosure = (input: TimeOffInput) =>
  femmePostJson<TimeOffEntry>("/api/salon-closures", input);
export const updateClosure = (id: number, input: TimeOffInput) =>
  femmePutJson<TimeOffEntry>(`/api/salon-closures/${id}`, input);
export const deleteClosure = (id: number) => femmeDeleteJson(`/api/salon-closures/${id}`);

/** The turnos a block like this would fall on (professional null = the whole salon). */
export function fetchTimeOffConflicts(input: TimeOffInput): Promise<TimeOffConflict[]> {
  const q = new URLSearchParams();
  if (input.professionalId != null) q.set("professionalId", String(input.professionalId));
  q.set("allDay", String(input.allDay));
  if (input.startDate) q.set("startDate", input.startDate);
  if (input.endDate) q.set("endDate", input.endDate);
  if (input.startAt) q.set("startAt", input.startAt);
  if (input.endAt) q.set("endAt", input.endAt);
  return femmeJson<TimeOffConflict[]>(`/api/time-off/conflicts?${q.toString()}`);
}

/** The blocks of a visible range, for the calendar (administrator and professional). */
export function fetchCalendarBlocks(fromIso: string, toIso: string): Promise<CalendarBlock[]> {
  const q = new URLSearchParams({ from: fromIso, to: toIso });
  return femmeJson<CalendarBlock[]>(`/api/calendar-blocks?${q.toString()}`);
}
