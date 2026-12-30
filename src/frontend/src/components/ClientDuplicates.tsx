import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Badge, Button, Modal, Radio, RadioGroup } from "@design-system";
import {
  dismissDuplicate,
  mergeClients,
  type DuplicateGroup,
  type DuplicateMember,
} from "../api/clients";
import { translateApiError } from "../api/parseApiErrorMessage";
import { getDateLocale } from "../i18n/dateLocale";
import { ACTION_BUTTON } from "./actionButtons";
import { ConfirmDialog } from "./ConfirmDialog";

function initials(name: string): string {
  const p = name.trim().split(/\s+/);
  return p.length >= 2 ? (p[0][0] + p[1][0]).toUpperCase() : name.slice(0, 2).toUpperCase();
}

function useFormatDate() {
  const { i18n } = useTranslation();
  const locale = getDateLocale(i18n);
  return (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
}

/** The amber tag a ficha carries in the list while it has a possible twin. */
export function DuplicateChip() {
  const { t } = useTranslation();
  return (
    <Badge variant="warning" data-testid="client-duplicate-chip">
      {t("femme.clients.duplicates.chip")}
    </Badge>
  );
}

function memberHistory(m: DuplicateMember): number {
  return m.appointments + m.invoices + m.serviceRecords;
}

/** One group in the «Posibles duplicados» view: its fichas, «Revisar y fusionar», «No es la misma persona». */
export function DuplicateGroupCard({
  group,
  onReview,
  onDismiss,
  busy,
}: {
  group: DuplicateGroup;
  onReview: () => void;
  onDismiss: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const fmt = useFormatDate();
  return (
    <section
      aria-label={t("femme.clients.duplicates.groupAria", { name: group.fullName })}
      data-testid="client-duplicate-group"
      className="flex flex-col gap-3 rounded-card border border-line border-l-[6px] border-l-warning bg-surface p-4"
    >
      <div>
        <h2 className="font-heading text-base font-extrabold text-ink">
          {t("femme.clients.duplicates.groupTitle")}
        </h2>
        <p className="text-sm text-ink-3">
          {t("femme.clients.duplicates.groupMeta", {
            name: group.fullName,
            phone: group.phone ?? t("femme.clients.noPhone"),
            document: group.document ?? t("femme.clients.duplicates.none"),
            count: group.members.length,
          })}
        </p>
      </div>
      <ul className="flex flex-col overflow-hidden rounded-xl border border-line">
        {group.members.map((m) => (
          <li
            key={m.client.id}
            data-testid={`client-duplicate-member-${m.client.id}`}
            className="flex items-center gap-3 border-t border-line px-3 py-2.5 first:border-t-0"
          >
            <span
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-lt text-sm font-extrabold text-primary"
            >
              {initials(m.client.fullName)}
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <div className="break-words font-semibold text-ink">
                {t("femme.clients.duplicates.memberSub", {
                  phone: m.client.phone ?? t("femme.clients.noPhone"),
                  appointments: m.appointments,
                })}
              </div>
              <div className="break-words text-ink-3">
                {[
                  m.client.email,
                  m.client.lastVisitAt
                    ? t("femme.clients.duplicates.memberLastVisit", {
                        date: fmt(m.client.lastVisitAt),
                      })
                    : t("femme.clients.duplicates.memberNoVisits"),
                  m.nextAppointmentAt
                    ? t("femme.clients.duplicates.memberNext", { date: fmt(m.nextAppointmentAt) })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          data-testid="client-duplicate-dismiss"
          disabled={busy}
          onClick={onDismiss}
          className="min-h-11 self-start text-sm font-bold text-primary-dk underline underline-offset-2 disabled:opacity-50"
        >
          {t("femme.clients.duplicates.notSame")}
        </button>
        <Button
          type="button"
          data-testid="client-duplicate-review"
          className={`${ACTION_BUTTON} w-full sm:w-auto`}
          disabled={busy}
          onClick={onReview}
        >
          {t("femme.clients.duplicates.review")}
        </Button>
      </div>
    </section>
  );
}

function FieldRow({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div
      className={`flex justify-between gap-3 border-t border-line px-3 py-2 text-sm first:border-t-0 ${
        highlight ? "bg-warning-lt" : ""
      }`}
    >
      <dt className="text-ink-3">{label}</dt>
      <dd className={`min-w-0 break-words text-right font-semibold ${highlight ? "text-warning" : "text-ink"}`}>
        {value}
      </dd>
    </div>
  );
}

/** The review dialog: the fichas side by side, which one to keep, which email, what will happen. */
export function DuplicateReviewDialog({
  group,
  onClose,
  onMerged,
  onDismissed,
}: {
  group: DuplicateGroup;
  onClose: () => void;
  onMerged: (summary: { appointments: number; invoices: number; serviceRecords: number }) => void;
  onDismissed: () => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormatDate();
  const members = group.members;
  // The ficha with the most history is the default (the API already sends it first).
  const defaultKeep = useMemo(
    () => [...members].sort((a, b) => memberHistory(b) - memberHistory(a))[0],
    [members],
  );
  const [keepId, setKeepId] = useState(String(defaultKeep.client.id));
  const emails = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of members) {
      const e = m.client.email?.trim();
      if (e && !seen.has(e.toLowerCase())) seen.set(e.toLowerCase(), e);
    }
    return [...seen.values()];
  }, [members]);
  const keep = members.find((m) => String(m.client.id) === keepId) ?? defaultKeep;
  const [emailChoice, setEmailChoice] = useState<string | null>(null);
  const finalEmail =
    emailChoice && emails.some((e) => e.toLowerCase() === emailChoice.toLowerCase())
      ? emailChoice
      : (keep.client.email?.trim() || emails[0] || null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const historyMax = Math.max(...members.map(memberHistory));

  async function doMerge() {
    setBusy(true);
    setError(null);
    try {
      // The ficha that owns the chosen email goes first, so the API always sees a valid choice.
      const others = members
        .filter((m) => m.client.id !== keep.client.id)
        .sort(
          (a, b) =>
            Number(b.client.email?.toLowerCase() === finalEmail?.toLowerCase()) -
            Number(a.client.email?.toLowerCase() === finalEmail?.toLowerCase()),
        );
      const total = { appointments: 0, invoices: 0, serviceRecords: 0 };
      for (const o of others) {
        const r = await mergeClients(keep.client.id, o.client.id, finalEmail);
        total.appointments += r.appointments;
        total.invoices += r.invoices;
        total.serviceRecords += r.serviceRecords;
      }
      setConfirming(false);
      onMerged(total);
    } catch (e) {
      setConfirming(false);
      setError(translateApiError(e, t, "femme.clients.duplicates.mergeError"));
    } finally {
      setBusy(false);
    }
  }

  async function doDismiss() {
    setBusy(true);
    setError(null);
    try {
      const first = members[0].client.id;
      for (const m of members.slice(1)) await dismissDuplicate(first, m.client.id);
      for (let i = 1; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          await dismissDuplicate(members[i].client.id, members[j].client.id);
        }
      }
      onDismissed();
    } catch (e) {
      setError(translateApiError(e, t, "femme.clients.duplicates.mergeError"));
    } finally {
      setBusy(false);
    }
  }

  const dash = t("femme.clients.duplicates.none");
  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={t("femme.clients.duplicates.dialogTitle")}
        className="max-w-4xl"
        footer={
          <>
            <button
              type="button"
              data-testid="client-duplicate-dismiss-dialog"
              disabled={busy}
              onClick={() => void doDismiss()}
              className="min-h-11 text-sm font-bold text-primary-dk underline underline-offset-2 disabled:opacity-50 sm:mr-auto"
            >
              {t("femme.clients.duplicates.notSame")}
            </button>
            <Button type="button" variant="secondary" className={`${ACTION_BUTTON} w-full sm:w-auto`} onClick={onClose}>
              {t("femme.clients.cancel")}
            </Button>
            <Button
              type="button"
              data-testid="client-duplicate-merge"
              className={`${ACTION_BUTTON} w-full sm:w-auto`}
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              {t("femme.clients.duplicates.merge")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4" data-testid="client-duplicate-dialog">
          <p className="text-sm text-ink-2">
            {t("femme.clients.duplicates.dialogIntro", {
              phone: group.phone ?? t("femme.clients.noPhone"),
              document: group.document ?? t("femme.clients.duplicates.none"),
            })}
          </p>
          {error ? (
            <Alert variant="destructive" role="alert" data-testid="client-duplicate-error">
              {error}
            </Alert>
          ) : null}
          <RadioGroup
            value={keepId}
            onChange={setKeepId}
            aria-label={t("femme.clients.duplicates.keepThis")}
            className="grid gap-3 md:grid-cols-2"
          >
            {members.map((m) => {
              const selected = String(m.client.id) === keepId;
              const emailDiffers = emails.length > 1;
              return (
                <label
                  key={m.client.id}
                  data-testid={`client-duplicate-option-${m.client.id}`}
                  className={`flex cursor-pointer flex-col overflow-hidden rounded-card border-2 ${
                    selected ? "border-primary" : "border-line"
                  }`}
                >
                  <span className={`flex items-center gap-3 px-3 py-3 ${selected ? "bg-primary-lt" : ""}`}>
                    <Radio value={String(m.client.id)} aria-label={t("femme.clients.duplicates.keepThis")} />
                    <span className="min-w-0">
                      <span className="block font-bold text-ink">{t("femme.clients.duplicates.keepThis")}</span>
                      <span className="block text-xs text-ink-2">
                        {memberHistory(m) === historyMax && historyMax > 0
                          ? t("femme.clients.duplicates.tagMostHistory")
                          : t("femme.clients.duplicates.tagOther")}
                      </span>
                    </span>
                  </span>
                  <dl className="border-t border-line">
                    <FieldRow label={t("femme.clients.duplicates.fieldPhone")} value={m.client.phone ?? dash} />
                    <FieldRow
                      label={t("femme.clients.duplicates.fieldEmail")}
                      value={m.client.email ?? dash}
                      highlight={emailDiffers}
                    />
                    <FieldRow label={t("femme.clients.duplicates.fieldAppointments")} value={String(m.appointments)} />
                    <FieldRow label={t("femme.clients.duplicates.fieldInvoices")} value={String(m.invoices)} />
                    <FieldRow label={t("femme.clients.duplicates.fieldRecords")} value={String(m.serviceRecords)} />
                    <FieldRow
                      label={t("femme.clients.duplicates.fieldLastVisit")}
                      value={m.client.lastVisitAt ? fmt(m.client.lastVisitAt) : dash}
                    />
                    <FieldRow
                      label={t("femme.clients.duplicates.fieldChannel")}
                      value={
                        m.client.acquisitionChannel
                          ? t(`femme.clients.acquisitionChannel.options.${m.client.acquisitionChannel}`, {
                              defaultValue: m.client.acquisitionChannel,
                            })
                          : dash
                      }
                    />
                    <FieldRow
                      label={t("femme.clients.duplicates.fieldWhatsapp")}
                      value={
                        m.client.whatsappOptIn
                          ? t("femme.clients.duplicates.whatsappYes")
                          : t("femme.clients.duplicates.whatsappNo")
                      }
                    />
                  </dl>
                </label>
              );
            })}
          </RadioGroup>

          {emails.length > 1 ? (
            <div className="flex flex-col gap-2" data-testid="client-duplicate-email-choice">
              <div className="text-sm font-bold text-ink">{t("femme.clients.duplicates.emailChoiceTitle")}</div>
              <RadioGroup
                value={finalEmail ?? ""}
                onChange={setEmailChoice}
                aria-label={t("femme.clients.duplicates.emailChoiceTitle")}
                className="grid gap-2 sm:grid-cols-2"
              >
                {emails.map((e) => (
                  <label
                    key={e}
                    className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border-2 px-3 text-sm ${
                      e === finalEmail ? "border-primary bg-primary-lt font-bold" : "border-line"
                    }`}
                  >
                    <Radio value={e} aria-label={e} />
                    <span className="min-w-0 break-words">{e}</span>
                  </label>
                ))}
              </RadioGroup>
              <p className="text-xs text-ink-3">{t("femme.clients.duplicates.emailChoiceHint")}</p>
            </div>
          ) : null}

          <div className="flex flex-col gap-2 rounded-card bg-success-lt p-4">
            <div className="text-sm font-bold text-success">{t("femme.clients.duplicates.willTitle")}</div>
            {["will1", "will2", "will3", "will4"].map((k) => (
              <div key={k} className="flex gap-2 text-sm text-ink">
                <span aria-hidden="true" className="font-bold text-success">✓</span>
                <span>{t(`femme.clients.duplicates.${k}`)}</span>
              </div>
            ))}
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirming}
        title={t("femme.clients.duplicates.confirmTitle", { count: members.length, name: group.fullName })}
        description={`${
          finalEmail
            ? t("femme.clients.duplicates.confirmBody", { phone: keep.client.phone ?? dash, email: finalEmail })
            : t("femme.clients.duplicates.confirmBodyNoEmail", { phone: keep.client.phone ?? dash })
        } ${t("femme.clients.duplicates.confirmNote")}`}
        cancelLabel={t("femme.clients.duplicates.back")}
        confirmLabel={t("femme.clients.duplicates.confirmYes")}
        confirmVariant="primary"
        onCancel={() => setConfirming(false)}
        onConfirm={() => void doMerge()}
      />
    </>
  );
}
