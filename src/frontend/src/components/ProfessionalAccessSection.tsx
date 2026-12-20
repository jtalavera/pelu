import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@design-system";
import { resendProfessionalAccess } from "../api/professionalAccess";
import { translateApiError } from "../api/parseApiErrorMessage";
import { AccessWayCard } from "./AccessWayCard";

export type ProfessionalAccessStatus = "NO_ACCESS" | "INVITATION_SENT" | "INVITATION_EXPIRED" | "ACTIVE";

/** The saved access state of a professional, as returned by the API (issue #38). */
export type ProfessionalAccessState = {
  id: number;
  email: string | null;
  systemAccessAllowed: boolean;
  accessStatus: ProfessionalAccessStatus | null;
  accessLoginEmail: string | null;
  invitationSentAt: string | null;
  invitationExpiresAt: string | null;
  resendAvailableAt: string | null;
};

type Props<T extends ProfessionalAccessState> = {
  /** Checkbox state in the form (may differ from the saved state until "Save"). */
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Whether the email currently typed in the form is a valid email. */
  emailValid: boolean;
  /** The email currently typed in the form. */
  email: string;
  /** Saved professional; null while creating a new one. */
  saved: T | null;
  /** Called with the updated professional after a successful resend. */
  onResent: (updated: T) => void;
  /** Success message of the last save (e.g. invitation sent). */
  message: string | null;
  /** The email field (and its errors): it lives inside the card, on or off, because the switch needs it. */
  emailField: ReactNode;
};

function normalizeEmail(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * HU-23 + issue #38 + HU-101 + HU-103: the «Desde su celular o computadora» card of the professional form —
 * the switch (only enabled with a valid email), the email, one «Estado» row with the state of the access
 * (`data-step`: -1 none, 1 invited, 2 can sign in), and the «Reenviar invitación» button (pending
 * invitations only, once every 2 minutes).
 */
export function ProfessionalAccessSection<T extends ProfessionalAccessState>({
  checked,
  onCheckedChange,
  emailValid,
  email,
  saved,
  onResent,
  message,
  emailField,
}: Props<T>) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  const [resending, setResending] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  const savedStatus: ProfessionalAccessStatus = saved?.accessStatus ?? "NO_ACCESS";
  const emailChanged = saved != null && normalizeEmail(saved.email) !== normalizeEmail(email);
  // What the status line shows: the saved state, unless the form has unsaved access changes
  // (access just ticked, or a new email that will get a fresh invitation on save).
  const pendingSave = checked && (!saved?.systemAccessAllowed || emailChanged);
  const invitationPending =
    checked &&
    !pendingSave &&
    (savedStatus === "INVITATION_SENT" || savedStatus === "INVITATION_EXPIRED");

  const resendAt = saved?.resendAvailableAt ? new Date(saved.resendAvailableAt).getTime() : 0;
  const waitMs = resendAt - now;

  useEffect(() => {
    if (!invitationPending || waitMs <= 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [invitationPending, waitMs]);

  useEffect(() => {
    setResendError(null);
    setResendMessage(null);
  }, [saved?.id]);

  async function resend() {
    if (!saved) return;
    setResending(true);
    setResendError(null);
    setResendMessage(null);
    try {
      const updated = await resendProfessionalAccess<T>(saved.id);
      setNow(Date.now());
      onResent(updated);
      setResendMessage(t("femme.professionals.form.accessResendDone", { email: updated.accessLoginEmail ?? email }));
    } catch (e) {
      setResendError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setResending(false);
    }
  }

  let statusText: string;
  if (!checked) {
    statusText = t("femme.professionals.form.accessStatus.NO_ACCESS");
  } else if (pendingSave) {
    statusText = t("femme.professionals.form.accessStatus.PENDING_SAVE");
  } else if (savedStatus === "ACTIVE") {
    statusText = t("femme.professionals.form.accessStatus.ACTIVE", {
      email: saved?.accessLoginEmail ?? email,
    });
  } else {
    statusText = t(`femme.professionals.form.accessStatus.${savedStatus}`);
  }

  const canToggleOn = checked || emailValid;
  // Where the invitation stands (only once it is saved): -1 none · 1 invited · 2 can sign in.
  const step = pendingSave ? -1 : savedStatus === "ACTIVE" ? 2 : savedStatus === "NO_ACCESS" ? -1 : 1;
  const statusKey = !checked ? "NO_ACCESS" : pendingSave ? "PENDING_SAVE" : savedStatus;
  const statusTone =
    statusKey === "ACTIVE"
      ? "bg-success-lt text-success"
      : statusKey === "NO_ACCESS"
        ? "bg-line text-ink-2"
        : "bg-warning-lt text-warning";

  return (
    <AccessWayCard
      icon="phone"
      title={t("femme.professionals.access.accTitle")}
      description={t("femme.professionals.access.accDesc")}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={!canToggleOn}
      switchId="prof-system-access"
      describedBy={checked ? undefined : "prof-system-access-hint"}
      testId="prof-access-card"
      always={
        <>
          {emailField}
          {!checked ? (
            <p id="prof-system-access-hint" className="m-0 pl-[4.25rem] text-xs leading-normal text-ink-3">
              {canToggleOn
                ? t("femme.professionals.form.systemAccessHint")
                : t("femme.professionals.form.systemAccessNeedsEmail")}
            </p>
          ) : null}
          <div
            data-testid="prof-access-status"
            data-status={statusKey}
            data-step={step}
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm"
          >
            <span className="w-14 shrink-0 font-bold text-ink">{t("femme.professionals.form.accessStatusLabel")}</span>
            <span
              data-testid="prof-access-status-text"
              className={`inline-flex min-w-0 items-center rounded-full px-3 py-0.5 text-[13px] font-bold ${statusTone}`}
            >
              {statusText}
            </span>
          </div>
        </>
      }
    >
      {invitationPending ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="prof-access-resend"
            disabled={resending || waitMs > 0}
            onClick={() => void resend()}
          >
            {resending
              ? t("femme.professionals.form.accessResending")
              : t("femme.professionals.form.accessResend")}
          </Button>
          {waitMs > 0 ? (
            <span data-testid="prof-access-resend-wait" className="text-xs text-ink-3">
              {t("femme.professionals.form.accessResendWait", { time: formatCountdown(waitMs) })}
            </span>
          ) : null}
        </div>
      ) : null}

      {resendError ? (
        <div role="alert" className="text-xs text-danger">
          {resendError}
        </div>
      ) : null}
      {message || resendMessage ? (
        <div data-testid="prof-access-message" className="text-xs font-semibold text-success">
          {resendMessage ?? message}
        </div>
      ) : null}
    </AccessWayCard>
  );
}
