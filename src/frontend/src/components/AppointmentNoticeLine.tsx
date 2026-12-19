import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getAppointmentNotices, type AppointmentNotices } from "../api/whatsappNotices";
import { useFeatureFlag } from "../hooks/useFeatureFlags";

/** How long the detail dialog waits for the notices before opening without them. */
export const NOTICE_WAIT_MS = 800;

/**
 * Asks for the notices of a turno BEFORE its detail dialog opens, so the dialog appears complete instead of
 * opening and then growing when the «Aviso al cliente» line arrives. `ready` is true when the channel is off
 * (nothing is requested), when the answer came (or failed), or after NOTICE_WAIT_MS: a slow answer never keeps
 * the dialog from opening, it just shows up later.
 */
export function useAppointmentNotices(appointmentId: number | null): { notices: AppointmentNotices | null; ready: boolean } {
  const whatsapp = useFeatureFlag("WHATSAPP_REMINDERS");
  const booking = useFeatureFlag("ONLINE_BOOKING");
  const enabled = whatsapp && booking;
  const [answer, setAnswer] = useState<{ id: number; notices: AppointmentNotices | null } | null>(null);

  useEffect(() => {
    if (!enabled || appointmentId == null) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) setAnswer((prev) => (prev?.id === appointmentId ? prev : { id: appointmentId, notices: null }));
    }, NOTICE_WAIT_MS);
    getAppointmentNotices(appointmentId)
      .then((n) => {
        if (!cancelled) setAnswer({ id: appointmentId, notices: n });
      })
      .catch(() => {
        // An informational line: never an error in the dialog.
        if (!cancelled) setAnswer((prev) => (prev?.id === appointmentId ? prev : { id: appointmentId, notices: null }));
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [appointmentId, enabled]);

  if (!enabled || appointmentId == null) return { notices: null, ready: true };
  const mine = answer?.id === appointmentId ? answer : null;
  return { notices: mine?.notices ?? null, ready: mine !== null };
}

/**
 * HU-WAP-07 criterio 7: one line with the state of the last notice sent to the client for this
 * turno — «Entregado», «Leído», «No entregado — llamarla al …». The administrator sees the state and
 * the number; the professional only learns whether a notice went out. Not shown (and nothing is
 * requested) when the salon has no WhatsApp channel. The request is made by `useAppointmentNotices`
 * (HU-100) so the dialog does not open in two beats.
 */
export function AppointmentNoticeLine({ notices }: { notices: AppointmentNotices | null }) {
  const { t } = useTranslation();
  if (!notices || !notices.hasNotice) return null;

  const last = notices.last;
  let text: string;
  let tone = "text-ink-2";
  if (!last) {
    text = t("femme.calendar.detail.notice.wentOut");
  } else {
    switch (last.status) {
      case "READ":
        text = t("femme.calendar.detail.notice.read");
        break;
      case "DELIVERED":
        text = t("femme.calendar.detail.notice.delivered");
        break;
      case "SENT":
        text = t("femme.calendar.detail.notice.sent");
        break;
      case "FAILED":
        tone = "text-danger";
        text = last.fallbackEmailSent
          ? t("femme.calendar.detail.notice.failedEmail")
          : last.recipient
            ? t("femme.calendar.detail.notice.failedCall", { phone: last.recipient })
            : t("femme.calendar.detail.notice.failedCallNoPhone");
        break;
      case "CANCELLED":
        text = t("femme.calendar.detail.notice.cancelled");
        break;
      default:
        text = t("femme.calendar.detail.notice.sending");
    }
  }

  return (
    <div data-testid="appointment-notice" data-status={last?.status ?? "NOTICE"}>
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-primary">
        {t("femme.calendar.detail.notice.title")}
      </div>
      <p className={`m-0 break-words ${tone}`}>{text}</p>
    </div>
  );
}
