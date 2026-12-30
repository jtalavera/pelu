import { apiBaseUrl } from "./baseUrl";

/**
 * Client of the PUBLIC online booking API (`/api/public/booking/**`, RT-02/RT-03). It is deliberately
 * separate from `femmeClient`: no access token, no `Authorization` header, no PIN-session logic and
 * no redirect to the login on a 401 — whoever opens a salon's link is not a user of the app.
 */

/** `hasPhoto`: the picture itself is at `publicImageUrl(slug, "professionals/{id}/photo")`. */
export type PublicProfessional = { id: number; name: string; hasPhoto?: boolean };
/** HU-RSV-03 criterio 3: the catalog's duration (minutes) and price (guaraníes). */
export type PublicService = {
  id: number;
  name: string;
  durationMinutes?: number;
  price?: number;
  professionals: PublicProfessional[];
};
export type PublicCategory = { name: string; services: PublicService[] };

export type PublicBookingInfo = {
  /** False for EVERY unavailable case (unknown address, flag off, suspended, not accepting). */
  available: boolean;
  // Everything below is present only when `available`.
  businessName?: string;
  /** The salon has a logo: it is at `publicImageUrl(slug, "logo")`. */
  hasLogo?: boolean;
  /** The salon's skin (`durazno`, `celeste`, `rosa`); the page wears it like the app does. */
  skin?: string;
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

/** Address of a picture of the salon (its logo, a professional's photo); no credentials are sent. */
export function publicImageUrl(slug: string, path: string): string {
  return `${apiBaseUrl()}/api/public/booking/${encodeURIComponent(slug)}/${path}`;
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
  /** HU-144: the CI or RUC (required); with the phone it decides whether she is already a client. */
  document: string;
  email?: string | null;
  note?: string | null;
  whatsappOptIn: boolean;
  termsAccepted: boolean;
  code: string;
  website?: string;
  /** RSV-10: the `?c=` of the link the person arrived from (instagram, local…); unknown values are ignored by the server. */
  origin?: string | null;
};

/** RSV-10: the `?c=` origin of the page address, or null. Only a short plain token is ever sent. */
export function originFromAddress(search: string = window.location.search): string | null {
  const raw = new URLSearchParams(search).get("c");
  return raw && /^[a-zA-Z0-9_-]{1,32}$/.test(raw) ? raw : null;
}

/** The booking that was made (no internal ids). `status` is `CONFIRMED` or `PENDING` (waiting for the salon). */
export type PublicBooked = {
  available: boolean;
  status?: "CONFIRMED" | "PENDING" | "CANCELLED";
  businessName?: string;
  serviceName?: string;
  professionalName?: string;
  date?: string;
  time?: string;
  startAt?: string;
  endAt?: string;
  address?: string;
  /** The link to see, change or cancel this turno (RSV-06): complete address, ready to copy. */
  manageUrl?: string;
};

/** Confirms the booking with the code (RSV-05). */
export function confirmPublicBooking(slug: string, body: PublicConfirmRequest, signal?: AbortSignal): Promise<PublicBooked> {
  return postJson<PublicBooked>(`${encodeURIComponent(slug)}/confirm`, body, signal);
}

// ── RSV-06: the management link of a turno ───────────────────────────────────────────────────

/** What the person sees when she opens her link: only THAT turno (and what she needs to decide). */
export type PublicManageView = {
  /** False when the salon is not open (the one neutral answer). */
  available: boolean;
  status?: "CONFIRMED" | "PENDING";
  businessName?: string;
  serviceName?: string;
  professionalName?: string;
  date?: string;
  time?: string;
  startAt?: string;
  endAt?: string;
  /** Only when the salon shows them. */
  address?: string;
  phone?: string;
  cancelPolicyText?: string;
  canCancel?: boolean;
  canReschedule?: boolean;
  /** HU-104: the turno is waiting for the person to say she is coming (PENDING and not awaiting the salon). */
  canConfirm?: boolean;
  /** HU-104: she already said so (from this link or from WhatsApp). */
  confirmedByClient?: boolean;
  /** The last instant to cancel or move (ISO). */
  deadline?: string;
  /** The salon's local date and how far ahead it takes turnos: the days to move to. */
  today?: string;
  horizonDays?: number;
};

const manage = (slug: string, token: string) => `${encodeURIComponent(slug)}/manage/${encodeURIComponent(token)}`;

export function fetchManageView(slug: string, token: string, signal?: AbortSignal): Promise<PublicManageView> {
  return getJson<PublicManageView>(manage(slug, token), signal);
}

/** HU-104: «Confirmo» from the link of the reminder. Idempotent: answers the turno as it stands. */
export function confirmManaged(slug: string, token: string, signal?: AbortSignal): Promise<PublicManageView> {
  return postJson<PublicManageView>(`${manage(slug, token)}/confirm`, {}, signal);
}

/** Cancels the turno. A reason is optional (at most 200 characters). */
export function cancelManaged(slug: string, token: string, reason: string | null, signal?: AbortSignal): Promise<PublicBooked> {
  return postJson<PublicBooked>(`${manage(slug, token)}/cancel`, { reason }, signal);
}

/** Days of `[from, to]` (at most 14) with free times, for the same service and professional. */
export function fetchManageDays(
  slug: string,
  token: string,
  p: { from: string; to: string },
  signal?: AbortSignal,
): Promise<PublicDays> {
  return getJson<PublicDays>(`${manage(slug, token)}/availability?${query(p)}`, signal);
}

export function fetchManageDay(slug: string, token: string, date: string, signal?: AbortSignal): Promise<PublicDaySlots> {
  return getJson<PublicDaySlots>(`${manage(slug, token)}/availability/day?${query({ date })}`, signal);
}

/** Moves the turno. The answer carries the NEW link: the one in use stops working. */
export function rescheduleManaged(slug: string, token: string, startAt: string, signal?: AbortSignal): Promise<PublicBooked> {
  return postJson<PublicBooked>(`${manage(slug, token)}/reschedule`, { startAt }, signal);
}

/** The token at the end of a management link (`…/turno/<token>`). */
export function tokenFromLink(link: string): string | null {
  const i = link.indexOf("/turno/");
  return i < 0 ? null : link.slice(i + "/turno/".length).split(/[?#]/)[0] || null;
}
