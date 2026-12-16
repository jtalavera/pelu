import { useTranslation } from "react-i18next";
import { Alert, Label, Switch, Text } from "@design-system";
import type { BookingSettings } from "../api/bookingSettings";

export type WhatsAppForm = {
  bookingConfirmations: boolean;
  reminders: boolean;
  replyButtons: boolean;
  showSalonPhone: boolean;
};

type Props = {
  info: BookingSettings["whatsapp"];
  form: WhatsAppForm;
  onChange: (next: WhatsAppForm) => void;
};

/**
 * RSV-02 criterios 11, 12 y 14: the salon's own switches for the WhatsApp messages to its clients.
 * Shown only with the WHATSAPP_REMINDERS flag; disabled, with the reason, when the platform has no
 * WhatsApp set up. Each switch says how many clients it would reach.
 */
export function BookingWhatsAppSection({ info, form, onChange }: Props) {
  const { t } = useTranslation();
  if (!info.available) return null;
  const disabled = !info.platformConfigured;

  const rows: Array<{ key: keyof WhatsAppForm; label: string; hint: string; disabled?: boolean }> = [
    {
      key: "bookingConfirmations",
      label: t("femme.booking.whatsapp.confirmations"),
      hint: t("femme.booking.whatsapp.confirmationsHint"),
    },
    {
      key: "reminders",
      label: t("femme.booking.whatsapp.reminders"),
      hint: t("femme.booking.whatsapp.remindersHint"),
    },
    {
      key: "replyButtons",
      label: t("femme.booking.whatsapp.replyButtons"),
      hint: t("femme.booking.whatsapp.replyButtonsHint"),
    },
    {
      key: "showSalonPhone",
      label: t("femme.booking.whatsapp.showPhone"),
      hint: info.salonPhoneAvailable
        ? t("femme.booking.whatsapp.showPhoneHint")
        : t("femme.booking.whatsapp.showPhoneMissing"),
      disabled: !info.salonPhoneAvailable,
    },
  ];

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:p-5" data-tour="booking-whatsapp" data-testid="booking-whatsapp">
      <div>
        <h3 className="font-heading text-base font-extrabold text-ink">{t("femme.booking.whatsapp.title")}</h3>
        <Text variant="muted">{t("femme.booking.whatsapp.lead")}</Text>
      </div>
      {disabled ? (
        <Alert variant="warning" data-testid="booking-whatsapp-unconfigured">
          {t("femme.booking.whatsapp.platformNotConfigured")}
        </Alert>
      ) : null}
      <Text data-testid="booking-whatsapp-consent">
        {t("femme.booking.whatsapp.consent", { count: info.consentCount, total: info.clientCount })}
      </Text>
      <ul className="flex flex-col divide-y divide-line border-t border-line">
        {rows.map((r) => (
          <li key={r.key} className="flex min-w-0 items-start justify-between gap-3 py-3">
            <div className="min-w-0">
              <Label htmlFor={`booking-wa-${r.key}`}>{r.label}</Label>
              <p className="text-sm text-ink-3">{r.hint}</p>
            </div>
            <Switch
              id={`booking-wa-${r.key}`}
              checked={form[r.key]}
              disabled={disabled || r.disabled}
              onChange={(e) => onChange({ ...form, [r.key]: e.target.checked })}
              data-testid={`booking-wa-${r.key}`}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
