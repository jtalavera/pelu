import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getAppointmentNotices, type AppointmentNotices } from "../api/whatsappNotices";
import { useFeatureFlag } from "../hooks/useFeatureFlags";

/** An answer younger than this is not asked for again (a second open of the same turno is instant). */
const NOTICE_FRESH_MS = 10_000;
/** An answer younger than this is shown at once while a fresh one is asked for. */
const NOTICE_KEEP_MS = 120_000;

const answers = new Map<number, { notices: AppointmentNotices; at: number }>();
const inflight = new Map<number, Promise<AppointmentNotices>>();

function peek(id: number): AppointmentNotices | null {
  const hit = answers.get(id);
  return hit && Date.now() - hit.at < NOTICE_KEEP_MS ? hit.notices : null;
}

/** Asks for the notices of a turno once at a time and remembers the answer for a while. */
function loadNotices(id: number): Promise<AppointmentNotices> {
  const hit = answers.get(id);
  if (hit && Date.now() - hit.at < NOTICE_FRESH_MS) return Promise.resolve(hit.notices);
  const pending = inflight.get(id);
  if (pending) return pending;
  const request = getAppointmentNotices(id)
    .then((notices) => {
      answers.set(id, { notices, at: Date.now() });
      return notices;
    })
    .finally(() => inflight.delete(id));
  inflight.set(id, request);
  return request;
}

/** Test hook: forgets every remembered answer. */
export function clearAppointmentNoticesCache() {
  answers.clear();
  inflight.clear();
}

/**
 * Returns a function that warms up the notices of a turno (the calendar calls it when the pointer reaches the
 * block or it is touched), so the detail dialog usually has the answer by the time it opens. Does nothing when
 * the salon has no WhatsApp channel, and never reports an error.
 */
export function usePrefetchAppointmentNotices(): (appointmentId: number) => void {
  const whatsapp = useFeatureFlag("WHATSAPP_REMINDERS");
  const booking = useFeatureFlag("ONLINE_BOOKING");
  const enabled = whatsapp && booking;
  return (appointmentId: number) => {
    if (!enabled) return;
    loadNotices(appointmentId).catch(() => {});
  };
}

/**
 * Asks for the notices of a turno WITHOUT holding the detail dialog back (HU-102): the dialog opens at once and
 * `pending` says the answer is still on its way, so the «Aviso al cliente» line can keep its place (as a calm
 * placeholder) instead of pushing the rest down when it arrives. A remembered or prefetched answer shows
 * immediately. Nothing is requested when the salon has no WhatsApp channel.
 */
export function useAppointmentNotices(appointmentId: number | null): { notices: AppointmentNotices | null; pending: boolean } {
  const whatsapp = useFeatureFlag("WHATSAPP_REMINDERS");
  const booking = useFeatureFlag("ONLINE_BOOKING");
  const enabled = whatsapp && booking;
  const [answer, setAnswer] = useState<{ id: number; notices: AppointmentNotices | null } | null>(null);

  useEffect(() => {
    if (!enabled || appointmentId == null) return;
    let cancelled = false;
    loadNotices(appointmentId)
      .then((n) => {
        if (!cancelled) setAnswer({ id: appointmentId, notices: n });
      })
      .catch(() => {
        // An informational line: never an error in the dialog.
        if (!cancelled) setAnswer((prev) => (prev?.id === appointmentId ? prev : { id: appointmentId, notices: null }));
      });
    return () => {
      cancelled = true;
    };
  }, [appointmentId, enabled]);

  if (!enabled || appointmentId == null) return { notices: null, pending: false };
  const mine = answer?.id === appointmentId ? answer : null;
  const remembered = peek(appointmentId);
  const notices = mine ? mine.notices ?? remembered : remembered;
  return { notices, pending: mine === null && remembered === null };
}

/**
 * HU-WAP-07 criterio 7: one line with the state of the last notice sent to the client for this
 * turno — «Entregado», «Leído», «No entregado — llamarla al …». The administrator sees the state and
 * the number; the professional only learns whether a notice went out. Not shown (and nothing is
 * requested) when the salon has no WhatsApp channel. The request is made by `useAppointmentNotices`.
 * HU-102: while the answer is on its way and the turno shows a reminder was sent (`expectNotice`), the line
 * keeps its place as a placeholder of the same size, so the dialog opens at once and does not grow later.
 */
export function AppointmentNoticeLine({
  notices,
  pending = false,
  expectNotice = false,
}: {
  notices: AppointmentNotices | null;
  pending?: boolean;
  expectNotice?: boolean;
}) {
  const { t } = useTranslation();
  if (pending && expectNotice && !notices) {
    return (
      <div data-testid="appointment-notice-pending" role="status" aria-busy="true">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-primary">
          {t("femme.calendar.detail.notice.title")}
        </div>
        <p className="m-0 break-words" aria-hidden="true">
          <span className="animate-pulse select-none rounded bg-line text-transparent">
            {t("femme.calendar.detail.notice.delivered")}
          </span>
        </p>
      </div>
    );
  }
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
