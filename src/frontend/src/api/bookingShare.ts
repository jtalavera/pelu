import { authHeaders } from "./authHeaders";
import { apiBaseUrl } from "./baseUrl";
import { femmeJson } from "./femmeClient";

/** RSV-10: the administrator's «Compartir» data (link, suggested texts, bookings by origin). */
export type BookingShare = {
  salonName: string;
  url: string;
  instagramText: string;
  whatsappText: string;
  links: Array<{ origin: string; url: string }>;
  /** `direct` = the plain address (no `?c=`). */
  counts: Array<{ origin: string; count: number }>;
  days: number;
};

export function getBookingShare(): Promise<BookingShare> {
  return femmeJson<BookingShare>("/api/booking/share", { json: false });
}

/** The QR as a PNG (needs the administrator's session, so it is fetched as a blob). */
export async function fetchBookingQr(origin: string): Promise<Blob> {
  const res = await fetch(`${apiBaseUrl()}/api/booking/share/qr?c=${encodeURIComponent(origin)}`, {
    headers: authHeaders({ json: false }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.blob();
}

/** Opens WhatsApp with the text ready to send; it does not use the WhatsApp API. */
export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
