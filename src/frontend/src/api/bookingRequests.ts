import { femmeJson, femmePostJson } from "./femmeClient";

/** RSV-07: the online turnos waiting for the salon's answer (administrator only, ONLINE_BOOKING flag). */
export type BookingRequestNotice = {
  event: string;
  status: string;
  emailFallbackSent: boolean;
};

export type BookingRequest = {
  id: number;
  status: string;
  clientName: string | null;
  clientPhone: string | null;
  serviceName: string;
  professionalName: string;
  startAt: string;
  requestedAt: string | null;
  /** When the request is rejected by itself if nobody answers; null once it is decided. */
  expiresAt: string | null;
  note: string | null;
  /** The salon already proposed another time and waits for the client's pick. */
  proposalSent: boolean;
  lastNotice: BookingRequestNotice | null;
};

export type BookingRequests = {
  requests: BookingRequest[];
  /** Online turnos whose last notice could not be delivered: the salon has to call the client. */
  attention: BookingRequest[];
};

/** Fired on `window` after the salon answers a request, so the menu counter refreshes at once. */
export const BOOKING_REQUESTS_CHANGED = "femme:booking-requests-changed";

export function listBookingRequests(): Promise<BookingRequests> {
  return femmeJson<BookingRequests>("/api/booking/requests", { json: false });
}

export async function countBookingRequests(): Promise<number> {
  const out = await femmeJson<{ pending: number }>("/api/booking/requests/count", { json: false });
  return out.pending;
}

function changed<T>(p: Promise<T>): Promise<T> {
  return p.then((v) => {
    window.dispatchEvent(new Event(BOOKING_REQUESTS_CHANGED));
    return v;
  });
}

export const approveBookingRequest = (id: number) =>
  changed(femmePostJson<BookingRequest>(`/api/booking/requests/${id}/approve`, {}));

export const rejectBookingRequest = (id: number, reason: string) =>
  changed(femmePostJson<BookingRequest>(`/api/booking/requests/${id}/reject`, { reason }));

export const proposeBookingRequest = (id: number) =>
  changed(femmePostJson<BookingRequest>(`/api/booking/requests/${id}/propose`, {}));
