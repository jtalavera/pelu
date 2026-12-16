import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Label, Modal, Spinner, Textarea } from "@design-system";
import {
  BOOKING_REQUESTS_CHANGED,
  approveBookingRequest,
  listBookingRequests,
  proposeBookingRequest,
  rejectBookingRequest,
  type BookingRequest,
  type BookingRequests,
} from "../api/bookingRequests";
import { translateApiError } from "../api/parseApiErrorMessage";
import { getDateLocale } from "../i18n/dateLocale";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { ACTION_BUTTON } from "./actionButtons";
import { FieldValidationError } from "./FieldValidationError";

const POLL_MS = 60_000;
const REASON_MAX = 200;

/**
 * RSV-07 criterios 2, 3, 5 y 8: the online turnos that wait for the salon («Reservas para aprobar»)
 * with the three answers — aprobar, proponer otro horario, rechazar (reason required) — and, below,
 * the turnos whose notice never reached the client («Requieren atención»: call her). Shown in
 * «Hoy» and «Resumen»; renders nothing when there is nothing to answer, when the salon does not use
 * online booking or when the list cannot be read.
 */
export function OnlineRequestsPanel({ testId = "online-requests" }: { testId?: string }) {
  const { t, i18n } = useTranslation();
  const enabled = useFeatureFlag("ONLINE_BOOKING");
  const [data, setData] = useState<BookingRequests | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<BookingRequest | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);

  const load = useCallback(() => {
    listBookingRequests()
      .then(setData)
      .catch(() => setData(null)); // informational: never an error on the page
  }, []);

  useEffect(() => {
    if (!enabled) return;
    load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener(BOOKING_REQUESTS_CHANGED, load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(BOOKING_REQUESTS_CHANGED, load);
    };
  }, [enabled, load]);

  if (!enabled || !data || (data.requests.length === 0 && data.attention.length === 0)) return null;

  const locale = getDateLocale(i18n);
  const when = (iso: string) =>
    new Date(iso).toLocaleString(locale, {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

  const run = async (id: number, call: () => Promise<unknown>) => {
    setBusyId(id);
    setError(null);
    try {
      await call();
      return true;
    } catch (err) {
      setError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
      return false;
    } finally {
      setBusyId(null);
      load(); // also when it failed: «ya no está pendiente» means the list is stale
    }
  };

  const confirmReject = async () => {
    if (!rejecting) return;
    const why = reason.trim();
    if (!why) {
      setReasonError(t("femme.onlineRequests.reasonRequired"));
      return;
    }
    if (await run(rejecting.id, () => rejectBookingRequest(rejecting.id, why))) {
      setRejecting(null);
      setReason("");
      setReasonError(null);
    }
  };

  const noticeText = (r: BookingRequest) => {
    const n = r.lastNotice;
    if (!n) return null;
    if (n.status === "FAILED") {
      return n.emailFallbackSent
        ? t("femme.onlineRequests.noticeFailedEmail")
        : t("femme.onlineRequests.noticeFailed", { phone: r.clientPhone ?? "" });
    }
    return null;
  };

  return (
    <section
      aria-label={t("femme.onlineRequests.title")}
      data-testid={testId}
      data-tour="online-requests"
      className="flex min-w-0 flex-col gap-3.5 rounded-card border border-line bg-surface p-5 sm:p-6"
    >
      {error && !rejecting ? (
        <Alert variant="destructive">
          <p role="alert">{error}</p>
        </Alert>
      ) : null}

      {data.requests.length > 0 ? (
        <>
          <div className="flex items-center gap-2">
            <h2 className="m-0 font-heading text-[17px] font-extrabold text-ink">
              {t("femme.onlineRequests.title")}
            </h2>
            <span
              data-testid={`${testId}-count`}
              className="inline-flex min-h-6 min-w-6 items-center justify-center rounded-full bg-warning-lt px-2 text-[13px] font-extrabold text-warning"
            >
              {data.requests.length}
            </span>
          </div>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {data.requests.map((r) => (
              <li
                key={r.id}
                data-testid="online-request"
                data-request-id={r.id}
                className="flex min-w-0 flex-col gap-2 rounded-lg border border-line p-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="font-bold text-ink">{r.clientName ?? "—"}</span>
                  <span className="text-sm font-semibold tabular-nums text-ink-2">{when(r.startAt)}</span>
                </div>
                <div className="text-sm text-ink-2">
                  {r.serviceName} · {r.professionalName}
                </div>
                {r.clientPhone ? (
                  <a className="text-sm font-semibold text-primary" href={`tel:${r.clientPhone}`}>
                    {r.clientPhone}
                  </a>
                ) : null}
                {r.note ? (
                  <div className="text-sm text-ink-3" data-testid="online-request-note">
                    {t("femme.onlineRequests.note", { note: r.note })}
                  </div>
                ) : null}
                {r.proposalSent ? (
                  <div className="text-sm font-semibold text-primary" data-testid="online-request-proposal">
                    {t("femme.onlineRequests.proposalSent")}
                  </div>
                ) : null}
                {r.expiresAt ? (
                  <div className="text-[12.5px] text-ink-3">
                    {t("femme.onlineRequests.expires", { when: when(r.expiresAt) })}
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    className={ACTION_BUTTON}
                    data-testid="online-request-approve"
                    disabled={busyId === r.id}
                    onClick={() => void run(r.id, () => approveBookingRequest(r.id))}
                  >
                    {busyId === r.id ? <Spinner size="sm" /> : t("femme.onlineRequests.approve")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className={ACTION_BUTTON}
                    data-testid="online-request-propose"
                    disabled={busyId === r.id}
                    onClick={() => void run(r.id, () => proposeBookingRequest(r.id))}
                  >
                    {r.proposalSent ? t("femme.onlineRequests.proposeAgain") : t("femme.onlineRequests.propose")}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    className={ACTION_BUTTON}
                    data-testid="online-request-reject"
                    disabled={busyId === r.id}
                    onClick={() => {
                      setRejecting(r);
                      setReason("");
                      setReasonError(null);
                      setError(null);
                    }}
                  >
                    {t("femme.onlineRequests.reject")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {data.attention.length > 0 ? (
        <div data-testid={`${testId}-attention`} className="flex flex-col gap-2">
          <h3 className="m-0 font-heading text-[15px] font-extrabold text-danger">
            {t("femme.onlineRequests.attentionTitle")}
          </h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {data.attention.map((r) => (
              <li key={r.id} data-testid="online-request-attention" className="text-sm text-ink-2">
                <span className="font-bold text-ink">{r.clientName ?? "—"}</span> · {when(r.startAt)} ·{" "}
                <span className="text-danger">{noticeText(r)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Modal
        open={rejecting !== null}
        onClose={() => setRejecting(null)}
        title={t("femme.onlineRequests.rejectTitle")}
        footer={
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" className={ACTION_BUTTON} onClick={() => setRejecting(null)}>
              {t("femme.onlineRequests.rejectBack")}
            </Button>
            <Button
              size="sm"
              variant="danger"
              className={ACTION_BUTTON}
              data-testid="online-request-reject-confirm"
              disabled={busyId !== null}
              onClick={() => void confirmReject()}
            >
              {busyId !== null ? <Spinner size="sm" /> : t("femme.onlineRequests.rejectConfirm")}
            </Button>
          </div>
        }
      >
        <div className="space-y-2">
          <p className="m-0 text-sm text-ink-2">{t("femme.onlineRequests.rejectHint")}</p>
          <Label htmlFor="online-request-reason">{t("femme.onlineRequests.reasonLabel")}</Label>
          <Textarea
            id="online-request-reason"
            value={reason}
            maxLength={REASON_MAX}
            rows={3}
            aria-invalid={reasonError ? true : undefined}
            aria-describedby={reasonError ? "online-request-reason-error" : undefined}
            placeholder={t("femme.onlineRequests.reasonPlaceholder")}
            onChange={(e) => {
              setReason(e.target.value);
              setReasonError(null);
            }}
          />
          <FieldValidationError id="online-request-reason-error">{reasonError}</FieldValidationError>
          {error ? (
            <Alert variant="destructive">
              <p role="alert">{error}</p>
            </Alert>
          ) : null}
        </div>
      </Modal>
    </section>
  );
}
