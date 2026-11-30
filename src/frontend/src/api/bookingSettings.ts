import { femmeJson, femmePutJson } from "./femmeClient";

/** RSV-02: the salon's «Reservas online» configuration (administrator only, ONLINE_BOOKING flag). */

export type BookingSettings = {
  slug: string | null;
  publicUrl: string | null;
  acceptingBookings: boolean;
  /** False when the server has no secret to sign links: bookings cannot be turned on. */
  serverConfigured: boolean;
  /** `missing`: SLUG, SERVICE, PROFESSIONAL, SCHEDULE. */
  readiness: { ready: boolean; missing: string[] };
  welcomeMessage: string | null;
  showAddress: boolean;
  showPhone: boolean;
  minNoticeHours: number;
  horizonDays: number;
  stepMinutes: number;
  maxFutureAppointments: number;
  allowAnyProfessional: boolean;
  requireApproval: boolean;
  approvalExpiryHours: number;
  cancelDeadlineHours: number;
  cancelPolicyText: string | null;
  notifyEmail: string | null;
  defaultNotifyEmail: string | null;
  whatsapp: {
    available: boolean;
    platformConfigured: boolean;
    bookingConfirmations: boolean;
    reminders: boolean;
    replyButtons: boolean;
    showSalonPhone: boolean;
    salonPhoneAvailable: boolean;
    consentCount: number;
    clientCount: number;
  };
};

/** A field left out (or `undefined`) stays as it is; for the texts, an empty string clears them. */
export type BookingSettingsChanges = Partial<{
  slug: string;
  acceptingBookings: boolean;
  welcomeMessage: string;
  showAddress: boolean;
  showPhone: boolean;
  minNoticeHours: number;
  horizonDays: number;
  stepMinutes: number;
  maxFutureAppointments: number;
  allowAnyProfessional: boolean;
  requireApproval: boolean;
  approvalExpiryHours: number;
  cancelDeadlineHours: number;
  cancelPolicyText: string;
  notifyEmail: string;
  waBookingConfirmations: boolean;
  waReminders: boolean;
  waReplyButtons: boolean;
  waShowSalonPhone: boolean;
}>;

export type BookingCatalog = {
  services: Array<{
    id: number;
    name: string;
    categoryName: string | null;
    durationMinutes: number;
    bookable: boolean;
  }>;
  professionals: Array<{
    id: number;
    name: string;
    bookable: boolean;
    serviceIds: number[];
    hasSchedule: boolean;
  }>;
};

export type BookingCatalogInput = {
  serviceIds: number[];
  professionals: Array<{ id: number; bookable: boolean; serviceIds: number[] }>;
};

export const getBookingSettings = () => femmeJson<BookingSettings>("/api/booking/settings");
export const updateBookingSettings = (changes: BookingSettingsChanges) =>
  femmePutJson<BookingSettings>("/api/booking/settings", changes);
export const getBookingCatalog = () => femmeJson<BookingCatalog>("/api/booking/catalog");
export const updateBookingCatalog = (input: BookingCatalogInput) =>
  femmePutJson<BookingCatalog>("/api/booking/catalog", input);
