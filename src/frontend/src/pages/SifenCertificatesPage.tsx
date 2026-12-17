import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  Alert,
  Button,
  Heading,
  Modal,
  Radio,
  RadioGroup,
  Spinner,
  Text,
} from "@design-system";
import { femmeJson, femmePostJson } from "../api/femmeClient";
import { parseApiErrorMessage, translateApiError } from "../api/parseApiErrorMessage";
import { ACTION_BUTTON } from "../components/actionButtons";
import { FieldValidationError } from "../components/FieldValidationError";
import { SifenCertificatesPanel } from "../components/SifenCertificatesPanel";
import { SifenCscSection } from "../components/SifenCscSection";
import {
  SifenNumberVoidingList,
  type PagedNumberVoiding,
  type ResolutionReasonCode,
  type SifenNumberVoidingRow,
  type SifenNumberVoidingStatus,
  type VoidingTab,
} from "../components/SifenNumberVoidingList";
import { useDateLocale } from "../i18n/dateLocale";
import { useMe } from "../hooks/useMe";
import { useFeatureFlagsState } from "../hooks/useFeatureFlags";
import { buildInputStyle, labelStyle } from "../components/sifenFormStyles";

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 1) return null;
  return n;
}

const RESOLUTION_REASONS: { code: ResolutionReasonCode; labelKey: string }[] = [
  { code: "ALREADY_REPORTED", labelKey: "femme.sifenNumberVoiding.reasonAlreadyReported" },
  { code: "NOT_APPLICABLE", labelKey: "femme.sifenNumberVoiding.reasonNotApplicable" },
  { code: "OTHER", labelKey: "femme.sifenNumberVoiding.reasonOther" },
];

const RESOLUTION_DETAIL_MIN_LENGTH = 10;

type SifenSettingsTab = "certificate" | "csc" | "numberVoiding";

export default function SifenCertificatesPage() {
  const { t } = useTranslation();
  const { me } = useMe();
  const dateLocale = useDateLocale();
  const isTenantAdmin = me?.role === "ADMIN";
  const { flags, loading: flagsLoading } = useFeatureFlagsState();
  const sifenEnabled = flags["SIFEN_ELECTRONIC_INVOICING"] ?? false;

  const [openSections, setOpenSections] = useState<Record<SifenSettingsTab, boolean>>({
    // HU-82: «Numeración inutilizada» goes first and opens by itself: it is what needs attention.
    numberVoiding: true,
    certificate: false,
    csc: false,
  });
  const [manualOpen, setManualOpen] = useState(false);



  const [voiding, setVoiding] = useState<PagedNumberVoiding | null>(null);
  const [voidingLoadError, setVoidingLoadError] = useState<string | null>(null);
  // HU-84: tab (what is left to do) and the applied search text; both reset the page.
  const [voidingTab, setVoidingTab] = useState<VoidingTab>("ACTION");
  const [voidingSearch, setVoidingSearch] = useState("");
  const [sendTarget, setSendTarget] = useState<SifenNumberVoidingRow | null>(null);
  const [voidingPageNum, setVoidingPageNum] = useState(0);
  const [voidingPageSize, setVoidingPageSize] = useState(10);
  const [voidingReasons, setVoidingReasons] = useState<Record<number, string>>({});
  const [voidingSubmitting, setVoidingSubmitting] = useState<number | null>(null);
  const [voidingSubmitErrors, setVoidingSubmitErrors] = useState<Record<number, string>>({});
  // HU-80: rows whose last send got no answer from SIFEN (temporary; shown as a calm notice, not an error).
  const [voidingNoResponse, setVoidingNoResponse] = useState<Record<number, boolean>>({});
  const [resolveTarget, setResolveTarget] = useState<SifenNumberVoidingRow | null>(null);
  const [resolveReason, setResolveReason] = useState<ResolutionReasonCode>("ALREADY_REPORTED");
  const [resolveDetail, setResolveDetail] = useState("");
  const [resolveDetailError, setResolveDetailError] = useState<string | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolveSubmitting, setResolveSubmitting] = useState(false);
  const [reopening, setReopening] = useState<number | null>(null);

  const [manualFrom, setManualFrom] = useState("");
  const [manualTo, setManualTo] = useState("");
  const [manualReason, setManualReason] = useState("");
  const [manualErrors, setManualErrors] = useState<Record<string, string | null>>({});
  const [focusField, setFocusField] = useState<string | null>(null);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSuccess, setManualSuccess] = useState(false);
  const [manualSubmitting, setManualSubmitting] = useState(false);

  const loadVoiding = useCallback(
    async (page: number, size: number) => {
      if (!isTenantAdmin) return;
      setVoidingLoadError(null);
      try {
        const qs = new URLSearchParams({
          page: String(page),
          size: String(size),
          filter: voidingTab,
        });
        if (voidingSearch !== "") qs.set("q", voidingSearch);
        const data = await femmeJson<PagedNumberVoiding>(
          `/api/sifen/number-voiding?${qs.toString()}`,
        );
        setVoiding(data);
        // Stranded past the last page (rows shrank, or a stale page number): snap back.
        if (data.totalPages > 0 && page > data.totalPages - 1) {
          setVoidingPageNum(data.totalPages - 1);
        }
      } catch {
        setVoidingLoadError(t("femme.sifenNumberVoiding.loadError"));
      }
    },
    [t, isTenantAdmin, voidingTab, voidingSearch],
  );

  useEffect(() => {
    void loadVoiding(voidingPageNum, voidingPageSize);
  }, [loadVoiding, voidingPageNum, voidingPageSize]);

  async function submitVoiding(id: number, fallbackReason: string) {
    // The textarea displays voidingReasons[id] ?? row.reason ?? "" (a pre-filled reason from
    // creation counts as valid input even if the admin never touched the field) — validation here
    // must fall back the same way, or a pre-filled reason wrongly triggers "too short".
    const reason = (voidingReasons[id] ?? fallbackReason ?? "").trim();
    setVoidingSubmitErrors((prev) => ({ ...prev, [id]: "" }));
    setVoidingNoResponse((prev) => ({ ...prev, [id]: false }));
    if (reason.length < 5) {
      setVoidingSubmitErrors((prev) => ({
        ...prev,
        [id]: t("femme.sifenNumberVoiding.reasonTooShort"),
      }));
      return;
    }
    setVoidingSubmitting(id);
    try {
      await femmePostJson<SifenNumberVoidingRow>(`/api/sifen/number-voiding/${id}/submit`, {
        reason,
      });
      setSendTarget(null);
      await loadVoiding(voidingPageNum, voidingPageSize);
    } catch (err) {
      if (parseApiErrorMessage(err) === "SIFEN_NUMBER_VOIDING_NO_RESPONSE") {
        // Temporary: SIFEN did not answer. A calm "try again" notice instead of a red error.
        setVoidingNoResponse((prev) => ({ ...prev, [id]: true }));
      } else {
        setVoidingSubmitErrors((prev) => ({
          ...prev,
          [id]: translateApiError(err, t, "femme.apiErrors.GENERIC"),
        }));
      }
    } finally {
      setVoidingSubmitting(null);
    }
  }

  function changeVoidingTab(tab: VoidingTab) {
    setVoidingTab(tab);
    setVoidingPageNum(0);
  }

  function applyVoidingSearch(text: string) {
    setVoidingSearch(text);
    setVoidingPageNum(0);
  }

  // HU-84: the reason is asked in a dialog (one per row), not inline in the list.
  function openSend(row: SifenNumberVoidingRow) {
    setSendTarget(row);
    setVoidingSubmitErrors((prev) => ({ ...prev, [row.id]: "" }));
    setVoidingNoResponse((prev) => ({ ...prev, [row.id]: false }));
  }

  // HU-80: declare a rejected voiding resolved outside the app (nothing goes to SIFEN).
  function openResolve(row: SifenNumberVoidingRow) {
    setResolveTarget(row);
    setResolveReason("ALREADY_REPORTED");
    setResolveDetail("");
    setResolveDetailError(null);
    setResolveError(null);
  }

  async function submitResolve() {
    if (!resolveTarget) return;
    const detail = resolveDetail.trim();
    if (detail.length < RESOLUTION_DETAIL_MIN_LENGTH) {
      setResolveDetailError(t("femme.sifenNumberVoiding.resolveDetailTooShort"));
      return;
    }
    setResolveSubmitting(true);
    setResolveError(null);
    try {
      await femmePostJson<SifenNumberVoidingRow>(
        `/api/sifen/number-voiding/${resolveTarget.id}/resolve`,
        { reasonCode: resolveReason, detail },
      );
      setResolveTarget(null);
      await loadVoiding(voidingPageNum, voidingPageSize);
    } catch (err) {
      setResolveError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setResolveSubmitting(false);
    }
  }

  async function reopenVoiding(id: number) {
    setReopening(id);
    setVoidingSubmitErrors((prev) => ({ ...prev, [id]: "" }));
    try {
      await femmePostJson<SifenNumberVoidingRow>(`/api/sifen/number-voiding/${id}/reopen`, {});
      await loadVoiding(voidingPageNum, voidingPageSize);
    } catch (err) {
      setVoidingSubmitErrors((prev) => ({
        ...prev,
        [id]: translateApiError(err, t, "femme.apiErrors.GENERIC"),
      }));
    } finally {
      setReopening(null);
    }
  }

  async function createManualVoiding() {
    setManualError(null);
    setManualSuccess(false);
    const from = parsePositiveInt(manualFrom);
    const to = parsePositiveInt(manualTo);
    const reason = manualReason.trim();
    const errs: Record<string, string | null> = {};
    if (from == null || to == null) {
      errs.range = t("femme.sifenNumberVoiding.manualRangeInvalid");
    } else if (from > to) {
      errs.range = t("femme.sifenNumberVoiding.manualRangeOrder");
    }
    if (reason.length < 5) {
      errs.reason = t("femme.sifenNumberVoiding.reasonTooShort");
    }
    setManualErrors(errs);
    if (Object.values(errs).some(Boolean)) return;

    setManualSubmitting(true);
    try {
      await femmePostJson<SifenNumberVoidingRow>("/api/sifen/number-voiding", {
        rangeFrom: from,
        rangeTo: to,
        reason,
      });
      setManualFrom("");
      setManualTo("");
      setManualReason("");
      setManualSuccess(true);
      setManualOpen(false);
      // The new row sorts by deadline; jump back to the first page so it is visible.
      if (voidingPageNum === 0) {
        await loadVoiding(0, voidingPageSize);
      } else {
        setVoidingPageNum(0);
      }
    } catch (err) {
      setManualError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setManualSubmitting(false);
    }
  }

  function deadlineLabel(deadlineDate: string): { text: string; overdue: boolean } {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const deadline = new Date(`${deadlineDate}T00:00:00`);
    const days = Math.round((deadline.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
    if (days < 0) {
      return { text: t("femme.sifenNumberVoiding.deadlineOverdue"), overdue: true };
    }
    return { text: t("femme.sifenNumberVoiding.deadlineDaysLeft", { count: days }), overdue: false };
  }

  function voidingStatusBadge(status: SifenNumberVoidingStatus) {
    const base = "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-extrabold whitespace-nowrap";
    if (status === "APPROVED" || status === "APPROVED_WITH_OBSERVATION") {
      return (
        <span className={`${base} bg-success-lt text-success`}>
          {t(
            status === "APPROVED"
              ? "femme.sifenNumberVoiding.statusApproved"
              : "femme.sifenNumberVoiding.statusApprovedWithObservation",
          )}
        </span>
      );
    }
    if (status === "REJECTED") {
      return <span className={`${base} bg-danger-lt text-danger`}>{t("femme.sifenNumberVoiding.statusRejected")}</span>;
    }
    if (status === "RESOLVED_MANUALLY") {
      return (
        <span className={`${base} bg-success-lt text-success`}>
          {t("femme.sifenNumberVoiding.statusResolvedManually")}
        </span>
      );
    }
    if (status === "CANCELLED") {
      return <span className={`${base} border border-line text-ink-3`}>{t("femme.sifenNumberVoiding.statusCancelled")}</span>;
    }
    return <span className={`${base} bg-warning-lt text-warning`}>{t("femme.sifenNumberVoiding.statusPending")}</span>;
  }

  function fmtDate(iso: string): string {
    try {
      return new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium" }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  if (!isTenantAdmin) {
    return (
      <div>
        <Heading as="h2" className="text-ink">
          {t("femme.sifenCertificates.title")}
        </Heading>
        <p className="mt-2 text-sm text-ink-2" role="alert">
          {t("femme.sifenCertificates.forbidden")}
        </p>
      </div>
    );
  }

  if (flagsLoading) {
    return (
      <div
        style={{
          display: "flex",
          minHeight: "40vh",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
        }}
      >
        <Spinner size="lg" />
        <Text>{t("femme.sifenCertificates.loading")}</Text>
      </div>
    );
  }

  if (!sifenEnabled) {
    return (
      <div>
        <Heading as="h2" className="text-[var(--color-ink)]">
          {t("femme.sifenCertificates.title")}
        </Heading>
        <p className="mt-2 text-sm text-[var(--color-ink-2)]" role="alert">
          {t("femme.sifenCertificates.featureDisabled")}
        </p>
      </div>
    );
  }

  const toggle = (k: SifenSettingsTab) => setOpenSections((o) => ({ ...o, [k]: !o[k] }));
  const foldBtn =
    "flex min-h-12 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 text-left font-heading font-extrabold text-ink";
  const fold = (k: SifenSettingsTab, label: string, badge?: number) => (
    <button
      type="button"
      aria-expanded={openSections[k]}
      aria-controls={`sifen-section-${k}`}
      data-testid={`sifen-fold-${k}`}
      onClick={() => toggle(k)}
      className={foldBtn}
    >
      <span className="flex min-w-0 items-center gap-2">
        {label}
        {badge ? (
          <span
            aria-hidden
            data-testid={`sifen-fold-${k}-count`}
            className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-warning-lt px-2 text-xs font-extrabold text-ink"
          >
            {badge}
          </span>
        ) : null}
      </span>
      <span aria-hidden className={`text-ink-3 transition-transform ${openSections[k] ? "rotate-180" : ""}`}>
        ⌄
      </span>
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      <p className="px-0.5 text-sm text-ink-3">{t("femme.sifenSettings.intro")}</p>

      {fold("numberVoiding", t("femme.sifenSettings.tab.numberVoiding"), voiding?.counts.action)}
      <div id="sifen-section-numberVoiding" hidden={!openSections.numberVoiding}>
        <section data-testid="sifen-number-voiding-section" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <Text variant="small" className="min-w-0 flex-1 basis-80 text-ink-3">
              {t("femme.sifenNumberVoiding.lead")}
            </Text>
            <Button
              type="button"
              className={`${ACTION_BUTTON} w-full sm:w-auto`}
              data-testid="sifen-number-voiding-manual-open"
              onClick={() => {
                setManualSuccess(false);
                setManualError(null);
                setManualOpen(true);
              }}
            >
              + {t("femme.sifenNumberVoiding.manualOpen")}
            </Button>
          </div>

          {voiding && voiding.counts.action > 0 ? (
            <p
              data-testid="sifen-number-voiding-summary"
              className={`text-sm font-semibold ${voiding.overdueActionCount > 0 ? "text-danger" : "text-ink-2"}`}
            >
              {t("femme.sifenNumberVoiding.actionSummary", { count: voiding.counts.action })}
              {voiding.overdueActionCount > 0
                ? ` · ${t("femme.sifenNumberVoiding.overdueSummary", { count: voiding.overdueActionCount })}`
                : ""}
              {voiding.soonestActionDeadline
                ? ` · ${t("femme.sifenNumberVoiding.nextDeadline", {
                    date: fmtDate(`${voiding.soonestActionDeadline}T00:00:00`),
                  })}`
                : ""}
            </p>
          ) : null}

          {manualSuccess ? (
            <Alert variant="success" data-testid="sifen-number-voiding-manual-success">
              {t("femme.sifenNumberVoiding.manualCreated")}
            </Alert>
          ) : null}

          <SifenNumberVoidingList
            data={voiding}
            loadError={voidingLoadError}
            tab={voidingTab}
            onTabChange={changeVoidingTab}
            search={voidingSearch}
            onSearch={applyVoidingSearch}
            pageNum={voidingPageNum}
            pageSize={voidingPageSize}
            onPageChange={setVoidingPageNum}
            onPageSizeChange={(size) => {
              setVoidingPageSize(size);
              setVoidingPageNum(0);
            }}
            noResponse={voidingNoResponse}
            errors={voidingSubmitErrors}
            reopening={reopening}
            onSend={openSend}
            onResolve={openResolve}
            onReopen={(row) => void reopenVoiding(row.id)}
            fmtDate={fmtDate}
            deadlineLabel={deadlineLabel}
            statusBadge={voidingStatusBadge}
          />
        </section>
      </div>

      {fold("certificate", t("femme.sifenSettings.tab.certificate"))}
      <div id="sifen-section-certificate" hidden={!openSections.certificate}>
        {/* Read-only: the certificate is loaded by the platform's root user, not by the salon. */}
        <SifenCertificatesPanel />
      </div>

      {fold("csc", t("femme.sifenSettings.tab.csc"))}
      <div id="sifen-section-csc" hidden={!openSections.csc}>
        {openSections.csc ? <SifenCscSection /> : null}
      </div>

      {/* HU-84: «Enviar a SIFEN» asks for the reason here, one dialog for the row it was opened from. */}
      <Modal
        open={sendTarget !== null}
        onClose={() => (voidingSubmitting === null ? setSendTarget(null) : undefined)}
        title={
          sendTarget
            ? t("femme.sifenNumberVoiding.sendTitle", {
                label: `${sendTarget.documentType} ${sendTarget.rangeFrom}${
                  sendTarget.rangeTo !== sendTarget.rangeFrom ? `–${sendTarget.rangeTo}` : ""
                }`,
              })
            : ""
        }
        description={t("femme.sifenNumberVoiding.sendLead")}
        className="max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 w-full sm:w-auto"
              disabled={voidingSubmitting !== null}
              onClick={() => setSendTarget(null)}
            >
              {t("femme.fiscalStamp.cancel")}
            </Button>
            <Button
              type="submit"
              form="sifen-number-voiding-send-form"
              className="min-h-11 w-full sm:w-auto"
              disabled={voidingSubmitting !== null}
              data-testid="sifen-number-voiding-send-confirm"
            >
              {voidingSubmitting !== null
                ? t("femme.sifenNumberVoiding.submitting")
                : sendTarget && voidingNoResponse[sendTarget.id]
                  ? t("femme.sifenNumberVoiding.retry")
                  : t("femme.sifenNumberVoiding.submit")}
            </Button>
          </>
        }
      >
        {sendTarget ? (
          <form
            id="sifen-number-voiding-send-form"
            data-testid="sifen-number-voiding-send-form"
            noValidate
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submitVoiding(sendTarget.id, sendTarget.reason ?? "");
            }}
          >
            {sendTarget.message ? (
              <Text variant="small" className="text-ink-3">
                {t("femme.sifenNumberVoiding.resultMessage", { message: sendTarget.message })}
              </Text>
            ) : null}
            {sendTarget.rejectionKind === "STAMP_NOT_OWNED" ? (
              <Alert
                variant="warning"
                title={t("femme.sifenNumberVoiding.stampNotOwnedTitle")}
                data-testid="sifen-number-voiding-stamp-help"
              >
                <p>{t("femme.sifenNumberVoiding.stampNotOwnedBody")}</p>
                <ol className="mt-1 list-decimal pl-5">
                  <li>{t("femme.sifenNumberVoiding.stampNotOwnedStep1")}</li>
                  <li>{t("femme.sifenNumberVoiding.stampNotOwnedStep2")}</li>
                </ol>
                <Link
                  to="/app/settings/fiscal-stamp"
                  className="mt-2 inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
                >
                  {t("femme.sifenNumberVoiding.stampNotOwnedLink")}
                </Link>
              </Alert>
            ) : null}
            {voidingNoResponse[sendTarget.id] ? (
              <Alert
                variant="info"
                title={t("femme.sifenNumberVoiding.noResponseTitle")}
                data-testid="sifen-number-voiding-no-response"
              >
                {t("femme.sifenNumberVoiding.noResponseBody")}
              </Alert>
            ) : null}
            <label htmlFor={`voiding-reason-${sendTarget.id}`} style={labelStyle}>
              {t("femme.sifenNumberVoiding.reasonLabel")}
            </label>
            <textarea
              id={`voiding-reason-${sendTarget.id}`}
              value={voidingReasons[sendTarget.id] ?? sendTarget.reason ?? ""}
              placeholder={t("femme.sifenNumberVoiding.reasonPlaceholder")}
              onChange={(e) =>
                setVoidingReasons((prev) => ({ ...prev, [sendTarget.id]: e.target.value }))
              }
              aria-invalid={!!voidingSubmitErrors[sendTarget.id]}
              aria-describedby={
                voidingSubmitErrors[sendTarget.id] ? `voiding-reason-${sendTarget.id}-err` : undefined
              }
              style={{
                ...buildInputStyle(!!voidingSubmitErrors[sendTarget.id], false),
                minHeight: 80,
              }}
            />
            <FieldValidationError id={`voiding-reason-${sendTarget.id}-err`}>
              {voidingSubmitErrors[sendTarget.id] || null}
            </FieldValidationError>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        title={t("femme.sifenNumberVoiding.manualTitle")}
        description={t("femme.sifenNumberVoiding.manualLead")}
        className="max-w-lg"
        footer={
          <>
            <Button type="button" variant="secondary" className="min-h-11 w-full sm:w-auto" onClick={() => setManualOpen(false)}>
              {t("femme.fiscalStamp.cancel")}
            </Button>
            <Button
              type="submit"
              form="sifen-number-voiding-manual-form"
              className="min-h-11 w-full sm:w-auto"
              disabled={manualSubmitting}
            >
              {manualSubmitting
                ? t("femme.sifenNumberVoiding.manualSubmitting")
                : t("femme.sifenNumberVoiding.manualSubmit")}
            </Button>
          </>
        }
      >
        <form
          id="sifen-number-voiding-manual-form"
          data-testid="sifen-number-voiding-manual-form"
          onSubmit={(e) => {
            e.preventDefault();
            void createManualVoiding();
          }}
          noValidate
          className="flex flex-col gap-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="manual-range-from" style={labelStyle}>
                {t("femme.sifenNumberVoiding.manualRangeFromLabel")}
              </label>
              <input
                id="manual-range-from"
                inputMode="numeric"
                value={manualFrom}
                onChange={(e) => {
                  setManualFrom(e.target.value);
                  setManualErrors((p) => ({ ...p, range: null }));
                }}
                aria-invalid={!!manualErrors.range}
                aria-describedby={manualErrors.range ? "manual-range-err" : undefined}
                onFocus={() => setFocusField("manual-range-from")}
                onBlur={() => setFocusField(null)}
                style={buildInputStyle(!!manualErrors.range, focusField === "manual-range-from")}
              />
            </div>
            <div>
              <label htmlFor="manual-range-to" style={labelStyle}>
                {t("femme.sifenNumberVoiding.manualRangeToLabel")}
              </label>
              <input
                id="manual-range-to"
                inputMode="numeric"
                value={manualTo}
                onChange={(e) => {
                  setManualTo(e.target.value);
                  setManualErrors((p) => ({ ...p, range: null }));
                }}
                aria-invalid={!!manualErrors.range}
                aria-describedby={manualErrors.range ? "manual-range-err" : undefined}
                onFocus={() => setFocusField("manual-range-to")}
                onBlur={() => setFocusField(null)}
                style={buildInputStyle(!!manualErrors.range, focusField === "manual-range-to")}
              />
            </div>
          </div>
          <FieldValidationError id="manual-range-err">{manualErrors.range || null}</FieldValidationError>
          {(() => {
            const from = parsePositiveInt(manualFrom);
            const to = parsePositiveInt(manualTo);
            return from !== null && to !== null && from <= to ? (
              <p
                data-testid="sifen-number-voiding-manual-preview"
                className="rounded-[var(--radius-lg)] bg-primary-lt px-3 py-2 text-sm font-bold text-primary-dk"
              >
                {t("femme.sifenNumberVoiding.manualPreview", { count: to - from + 1, from, to })}
              </p>
            ) : null;
          })()}
          <div>
            <label htmlFor="manual-reason" style={labelStyle}>
              {t("femme.sifenNumberVoiding.manualReasonLabel")}
            </label>
            <textarea
              id="manual-reason"
              value={manualReason}
              placeholder={t("femme.sifenNumberVoiding.reasonPlaceholder")}
              onChange={(e) => {
                setManualReason(e.target.value);
                setManualErrors((p) => ({ ...p, reason: null }));
              }}
              aria-invalid={!!manualErrors.reason}
              aria-describedby={manualErrors.reason ? "manual-reason-err" : undefined}
              onFocus={() => setFocusField("manual-reason")}
              onBlur={() => setFocusField(null)}
              style={{
                ...buildInputStyle(!!manualErrors.reason, focusField === "manual-reason"),
                minHeight: 60,
              }}
            />
            <FieldValidationError id="manual-reason-err">{manualErrors.reason || null}</FieldValidationError>
          </div>
          {manualError ? (
            <Alert variant="destructive" title={t("femme.sifenCertificates.errorTitle")}>
              {manualError}
            </Alert>
          ) : null}
        </form>
      </Modal>

      <Modal
        open={resolveTarget != null}
        onClose={() => setResolveTarget(null)}
        title={t("femme.sifenNumberVoiding.resolveTitle")}
        description={
          resolveTarget
            ? t("femme.sifenNumberVoiding.resolveLead", {
                label: `${resolveTarget.documentType} ${resolveTarget.rangeFrom}${
                  resolveTarget.rangeTo !== resolveTarget.rangeFrom ? `–${resolveTarget.rangeTo}` : ""
                }`,
              })
            : undefined
        }
        className="max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              className={`${ACTION_BUTTON} w-full sm:w-auto`}
              onClick={() => setResolveTarget(null)}
            >
              {t("femme.fiscalStamp.cancel")}
            </Button>
            <Button
              type="submit"
              form="sifen-number-voiding-resolve-form"
              className={`${ACTION_BUTTON} w-full sm:w-auto`}
              data-testid="sifen-number-voiding-resolve-confirm"
              disabled={resolveSubmitting}
            >
              {resolveSubmitting
                ? t("femme.sifenNumberVoiding.resolving")
                : t("femme.sifenNumberVoiding.resolveSubmit")}
            </Button>
          </>
        }
      >
        <form
          id="sifen-number-voiding-resolve-form"
          data-testid="sifen-number-voiding-resolve-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submitResolve();
          }}
          noValidate
          className="flex flex-col gap-4"
        >
          <Alert variant="warning">{t("femme.sifenNumberVoiding.resolveWarning")}</Alert>
          <div className="flex flex-col gap-1">
            <span id="resolve-reason-legend" style={labelStyle}>
              {t("femme.sifenNumberVoiding.resolveReasonLegend")}
            </span>
            <RadioGroup
              aria-labelledby="resolve-reason-legend"
              name="resolve-reason"
              value={resolveReason}
              onChange={(value) => setResolveReason(value as ResolutionReasonCode)}
            >
              {RESOLUTION_REASONS.map((r) => (
                <label
                  key={r.code}
                  className="flex min-h-11 items-center gap-3 rounded-card border border-line px-3 py-2 text-sm text-ink has-[:checked]:border-primary has-[:checked]:bg-primary-lt"
                >
                  <Radio value={r.code} />
                  {t(r.labelKey)}
                </label>
              ))}
            </RadioGroup>
          </div>
          <div>
            <label htmlFor="resolve-detail" style={labelStyle}>
              {t("femme.sifenNumberVoiding.resolveDetailLabel")}
            </label>
            <textarea
              id="resolve-detail"
              value={resolveDetail}
              placeholder={t("femme.sifenNumberVoiding.resolveDetailPlaceholder")}
              onChange={(e) => {
                setResolveDetail(e.target.value);
                setResolveDetailError(null);
              }}
              aria-invalid={!!resolveDetailError}
              aria-describedby={resolveDetailError ? "resolve-detail-err" : "resolve-detail-help"}
              onFocus={() => setFocusField("resolve-detail")}
              onBlur={() => setFocusField(null)}
              style={{
                ...buildInputStyle(!!resolveDetailError, focusField === "resolve-detail"),
                minHeight: 60,
              }}
            />
            <FieldValidationError id="resolve-detail-err">{resolveDetailError || null}</FieldValidationError>
            <p id="resolve-detail-help" className="mt-1 text-sm text-ink-3">
              {t("femme.sifenNumberVoiding.resolveDetailHelp")}
            </p>
          </div>
          {resolveError ? (
            <Alert variant="destructive" title={t("femme.sifenCertificates.errorTitle")}>
              {resolveError}
            </Alert>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
