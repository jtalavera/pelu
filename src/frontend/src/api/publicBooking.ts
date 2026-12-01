import { apiBaseUrl } from "./baseUrl";

/**
 * Client of the PUBLIC online booking API (`/api/public/booking/**`, RT-02/RT-03). It is deliberately
 * separate from `femmeClient`: no access token, no `Authorization` header, no PIN-session logic and
 * no redirect to the login on a 401 — whoever opens a salon's link is not a user of the app.
 */

export type PublicProfessional = { id: number; name: string };
export type PublicService = { id: number; name: string; professionals: PublicProfessional[] };
export type PublicCategory = { name: string; services: PublicService[] };

export type PublicBookingInfo = {
  /** False for EVERY unavailable case (unknown address, flag off, suspended, not accepting). */
  available: boolean;
  // Everything below is present only when `available`.
  businessName?: string;
  welcomeMessage?: string;
  /** Only when the salon chose to show them. */
  address?: string;
  phone?: string;
  anyProfessionalAllowed?: boolean;
  horizonDays?: number;
  /** The salon's local date (`yyyy-MM-dd`): the page never relies on the visitor's clock. */
  today?: string;
  /** True only when the salon really sends WhatsApp messages of a booking: then the consent box is offered. */
  whatsappNotices?: boolean;
  /** The salon's own cancellation policy text, when it wrote one. */
  cancelPolicyText?: string;
  categories?: PublicCategory[];
};

/** A free start time. `time` is the salon's local `HH:mm`; `startAt` an ISO instant. */
export type PublicSlot = {
  date: string;
  time: string;
  startAt: string;
  professionalId: number;
  professionalName: string;
};

export type PublicDays = {
  available: boolean;
  days?: Array<{ date: string; freeSlots: number }>;
  /** The first free time at all: «lo antes posible». */
  earliest?: PublicSlot;
};

export type PublicDaySlots = {
  available: boolean;
  date?: string;
  slots?: PublicSlot[];
  /** When the day has none: the next free time on a later day. */
  nextWithSlots?: PublicSlot;
};

/**
 * A failed call. `message` is the server's error code (e.g. `OTP_INVALID`) so the app-wide
 * `translateApiError` can turn it into text; `alternatives` come with `SLOT_NO_LONGER_AVAILABLE`.
 */
export class PublicBookingError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    readonly alternatives: PublicSlot[] = [],
  ) {
    super(code ?? `PUBLIC_BOOKING_${status}`);
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${apiBaseUrl()}/api/public/booking/${path}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    credentials: "omit",
    signal,
  });
  return readJson<T>(res);
}

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let code: string | null = null;
    let alternatives: PublicSlot[] = [];
    try {
      const body = (await res.json()) as { error?: string; alternatives?: PublicSlot[] };
      code = body.error ?? null;
      alternatives = body.alternatives ?? [];
    } catch {
      /* no body */
    }
    throw new PublicBookingError(res.status, code, alternatives);
  }
  return (await res.json()) as T;
}

async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${apiBaseUrl()}/api/public/booking/${path}`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    credentials: "omit",
    body: JSON.stringify(body),
    signal,
  });
  return readJson<T>(res);
}

export function fetchPublicBooking(slug: string, signal?: AbortSignal): Promise<PublicBookingInfo> {
  return getJson<PublicBookingInfo>(encodeURIComponent(slug), signal);
}

function query(params: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined) q.set(k, String(v));
  }
  return q.toString();
}

/** Days of `[from, to]` (at most 14) with how many free times each has. No `professionalId` = «Cualquiera». */
export function fetchPublicDays(
  slug: string,
  p: { serviceId: number; professionalId: number | null; from: string; to: string },
  signal?: AbortSignal,
): Promise<PublicDays> {
  return getJson<PublicDays>(`${encodeURIComponent(slug)}/availability?${query(p)}`, signal);
}

/** The free times of one day. */
export function fetchPublicDay(
  slug: string,
  p: { serviceId: number; professionalId: number | null; date: string },
  signal?: AbortSignal,
): Promise<PublicDaySlots> {
  return getJson<PublicDaySlots>(`${encodeURIComponent(slug)}/availability/day?${query(p)}`, signal);
}

/** What the page sends to ask for a code. `website` is the honeypot: real people leave it empty. */
export type PublicOtpRequest = {
  phone: string;
  email?: string | null;
  channel: "WHATSAPP" | "EMAIL";
  website?: string;
};

export type PublicOtpSent = {
  available: boolean;
  channel?: "WHATSAPP" | "EMAIL";
  expiresInSeconds?: number;
  resendAfterSeconds?: number;
};

/** Asks for a verification code (RSV-05). */
export function requestPublicOtp(slug: string, body: PublicOtpRequest, signal?: AbortSignal): Promise<PublicOtpSent> {
  return postJson<PublicOtpSent>(`${encodeURIComponent(slug)}/otp`, body, signal);
}

export type PublicConfirmRequest = {
  serviceId: number;
  /** `null` is «Cualquiera». */
  professionalId: number | null;
  startAt: string;
  fullName: string;
  phone: string;
  email?: string | null;
  note?: string | null;
  whatsappOptIn: boolean;
  termsAccepted: boolean;
  code: string;
  website?: string;
};

/** The booking that was made (no internal ids). `status` is `CONFIRMED` or `PENDING` (waiting for the salon). */
export type PublicBooked = {
  available: boolean;
  status?: "CONFIRMED" | "PENDING";
  businessName?: string;
  serviceName?: string;
  professionalName?: string;
  date?: string;
  time?: string;
  startAt?: string;
  endAt?: string;
  address?: string;
};

/** Confirms the booking with the code (RSV-05). */
export function confirmPublicBooking(slug: string, body: PublicConfirmRequest, signal?: AbortSignal): Promise<PublicBooked> {
  return postJson<PublicBooked>(`${encodeURIComponent(slug)}/confirm`, body, signal);
}
