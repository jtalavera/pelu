import { hasWrongRucCheckDigit } from "../lib/validateRuc";
import { useCallback, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  cn,
  Heading,
  Input,
  Modal,
  Radio,
  RadioGroup,
  Select,
  Spinner,
  Text,
  Textarea,
  Label,
} from "@design-system";
import { femmeJson, femmePostJson } from "../api/femmeClient";
import { isValidParaguayRuc } from "../util/paraguayRuc";
import {
  downloadInvoicePdf,
  sendInvoiceReceiptByEmail,
  type ReceiptFormat,
} from "../api/downloadInvoicePdf";
import { ReceiptDownloadButton } from "./ReceiptDownloadButton";
import {
  downloadSifenKude,
  fetchSifenEnvironment,
  sendSifenKudeByEmail,
} from "../api/downloadSifenKude";
import { translateApiError } from "../api/parseApiErrorMessage";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { useMe } from "../hooks/useMe";
import { AssignInvoiceProfessionalsDialog } from "./invoice/AssignInvoiceProfessionalsDialog";
import { getInvoiceTips, type InvoiceTips } from "../api/invoiceTips";
import { InvoiceTipsPanel, servedProfessionals } from "./invoice/InvoiceTipsPanel";
import { FieldValidationError } from "./FieldValidationError";
import { MoreActionsMenu, type MoreActionsItem } from "./MoreActionsMenu";
import { ACTION_BUTTON } from "./actionButtons";
import { ActionIcon } from "./actionIcons";
import { InvoiceCorrectionForm } from "./InvoiceCorrectionForm";
import { InvoiceStatePill } from "./InvoiceStatePill";
import { InvoicePanelSheet, InvoiceSheetBareProvider, useInvoiceSheetBare } from "./invoice/InvoicePanelSheet";
import { InvoiceStatusLine, hasInvoiceStatusLine } from "./invoice/InvoiceStatusLine";
import { SifenStatusBadge } from "./SifenStatusBadge";
import { useDateLocale } from "../i18n/dateLocale";
import { formatAmountDecimal } from "../lib/formatMoney";
import { formatParaguayDateTime, formatParaguayTime } from "../lib/paraguayDateTime";
import { sendKudeByWhatsapp, sendReceiptByWhatsapp } from "../lib/invoiceKudeShare";
import { isSifenStatusInFlight, useSifenStatusLiveRefresh } from "../hooks/useSifenStatusLiveRefresh";

/**
 * What the detail looks like before it arrives: same blocks and heights (header, items, payments,
 * the Propinas tab and the buttons), so nothing moves when the real content replaces it.
 */
function InvoiceDetailSkeleton({ label }: { label: string }) {
  const bar = "rounded-md bg-line";
  return (
    <div
      data-testid="invoice-detail-skeleton"
      role="status"
      aria-busy="true"
      className="flex animate-pulse flex-col gap-4"
    >
      <span className="sr-only">{label}</span>
      <div className="flex justify-between gap-3">
        <div className="flex flex-col gap-2">
          <div className={`h-6 w-44 ${bar}`} />
          <div className={`h-4 w-52 ${bar}`} />
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className={`h-7 w-24 ${bar}`} />
          <div className="h-6 w-20 rounded-full bg-line" />
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <div className={`h-4 w-16 ${bar}`} />
        <div className={`h-5 ${bar}`} />
      </div>
      <div className="flex flex-col gap-2.5">
        <div className={`h-4 w-16 ${bar}`} />
        <div className={`h-5 ${bar}`} />
      </div>
      <div className="h-14 rounded-xl border border-line bg-bg" />
      <div className="flex flex-col gap-2.5 border-t border-line pt-3.5">
        <div className="h-12 rounded-full bg-line" />
        <div className="flex gap-2.5">
          <div className="h-11 w-24 rounded-full bg-line" />
          <div className="h-11 w-32 rounded-full bg-line" />
        </div>
      </div>
    </div>
  );
}

export type InvoiceLine = {
  id: number;
  serviceId: number | null;
  description: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
  discountType?: string | null;
  discountValue?: string | null;
  /** HU-COM-10: professional / seller of the line. */
  professionalId?: number | null;
  professionalName?: string | null;
};

export type InvoicePayment = {
  method: string;
  amount: string;
  cardBrand?: string | null;
  cardBrandOtherDescription?: string | null;
};

/** Issue #205 AC-2: one row of GET /api/invoices/{id}/sifen/history. */
type SifenEventLogEntry = {
  eventType: "SUBMISSION" | "CANCELLATION" | "CLIENT_IDENTIFICATION";
  occurredAt: string;
  resultCode: string | null;
  message: string | null;
};

export type InvoiceDetail = {
  id: number;
  invoiceNumber: number;
  invoiceNumberFormatted: string;
  fiscalStampNumber: string;
  clientId: number | null;
  clientDisplayName: string;
  /** Issue #167: the linked client's own email on file, if any — used to prefill the KuDE-by-email field. */
  clientEmail?: string | null;
  /** Issue #215 follow-up: the linked client's own phone on file, if any — used to open the WhatsApp send directly against that contact. */
  clientPhone?: string | null;
  /** Issue #173: the email captured on the comprobante form for this document. */
  recipientEmail?: string | null;
  clientRucOverride: string | null;
  /** Issue #174 AC-01: "TARJETA_DIPLOMATICA" here means the sale was issued IVA-exonerada. */
  clientIdentityDocumentTypeOverride?: string | null;
  /** Issue #175: prefill for the "Corregir y reenviar" form. */
  clientIdentityDocumentOverride?: string | null;
  clientTaxpayerTypeOverride?: string | null;
  status: string;
  subtotal: string;
  discountType: string;
  discountValue: string | null;
  total: string;
  issuedAt: string;
  cashSessionId: number;
  voidReason: string | null;
  lines: InvoiceLine[];
  payments: InvoicePayment[];
  sifenControlNumber?: string | null;
  sifenSubmissionStatus?: string | null;
  sifenSubmissionProtocolNumber?: string | null;
  sifenSubmissionResultCode?: string | null;
  sifenSubmissionMessage?: string | null;
  sifenQueryDocumentContent?: string | null;
  /**
   * SIFEN HU-09: the exact verification URL encoded in the KuDE's QR code (HU-08's
   * `SifenQrCodeService`), persisted on the invoice at submission time. Present whenever the
   * invoice was actually signed/submitted, independent of its current status — HU-09 AC-05
   * requires this to keep working once a cancelled state exists (Fase 3, not built yet), so the
   * button below is intentionally not gated on `sifenSubmissionStatus`.
   */
  sifenVerificationUrl?: string | null;
  /** SIFEN HU-10 AC-02: present only while the invoice is actually eligible to be cancelled. */
  sifenCancellationDeadlineAt?: string | null;
  /** Issue #145: present only while eligible — the instant cancellation actually becomes allowed. */
  sifenCancellationAvailableAt?: string | null;
  /** SIFEN HU-10 AC-05: historical record of the last cancellation attempt, either outcome. */
  sifenCancellationRequestedAt?: string | null;
  sifenCancellationRequestedByEmail?: string | null;
  sifenCancellationReason?: string | null;
  sifenCancellationResultCode?: string | null;
  sifenCancellationMessage?: string | null;
  /** SIFEN HU-11 AC-01: true only while "identify client" is currently offered for this invoice. */
  sifenClientIdentificationEligible?: boolean;
  sifenClientIdentified?: boolean;
  /** AC-05/AC-06: historical record of the last client-identification attempt, either outcome. */
  sifenClientIdentificationRequestedAt?: string | null;
  sifenClientIdentificationRequestedByEmail?: string | null;
  sifenClientIdentificationClientType?: string | null;
  sifenClientIdentificationName?: string | null;
  sifenClientIdentificationRuc?: string | null;
  sifenClientIdentificationIdentityDocument?: string | null;
  sifenClientIdentificationAddress?: string | null;
  sifenClientIdentificationCountryCode?: string | null;
  sifenClientIdentificationResultCode?: string | null;
  sifenClientIdentificationMessage?: string | null;
  /**
   * Current "inutilización de numeración" state for this invoice's number
   * (PENDING/APPROVED/APPROVED_WITH_OBSERVATION/REJECTED/CANCELLED), or null if none was recorded.
   * Once APPROVED* the number is dead — "Corregir y reenviar" is hidden.
   */
  sifenNumberVoidingStatus?: string | null;
  /**
   * Issue #190: instant up to which a correct-and-resend still falls inside SIFEN's 72h
   * transmission window (emission + 72h). Non-null only while the invoice is in the "resolve
   * rejected" flow. Used only for a non-blocking warning — the resend itself is never blocked.
   */
  sifenCorrectResendDeadlineAt?: string | null;
};

/** SIFEN HU-11 AC-04: must stay in sync with the backend's SifenForeignCountry enum. */
const FOREIGN_COUNTRY_CODES = [
  "ARG",
  "BRA",
  "URY",
  "BOL",
  "CHL",
  "PER",
  "COL",
  "MEX",
  "USA",
  "CAN",
  "ESP",
  "FRA",
  "ITA",
  "DEU",
  "GBR",
  "CHN",
  "JPN",
] as const;

/** SIFEN HU-10 AC-02: splits milliseconds remaining into whole hours + minutes for the countdown. */
function remainingHoursMinutes(remainingMs: number): { hours: number; minutes: number } {
  const totalMinutes = Math.max(0, Math.floor(remainingMs / 60000));
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 };
}

function capitalize(s: string): string {
  if (!s) return "";
  return s
    .split("_")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join("");
}

/** Label for "Tipo Dto." column: shows "20%" for PERCENT or an i18n key resolved externally for FIXED. */
function discountTypeLabel(type: string, value: string | null): string {
  if (!type || type === "NONE") return "—";
  if (type === "PERCENT") {
    if (value == null || value === "") return "0%";
    return `${String(value).trim()}%`;
  }
  // FIXED — caller is responsible for substituting the translated "Monto fijo" text
  return "FIXED";
}

/** Monetary discount amount for "Valor Dto." column, derived from unitPrice * qty - lineTotal. */
function discountMonetaryAmount(line: {
  discountType?: string | null;
  unitPrice: string;
  quantity: number;
  lineTotal: string;
}): string | null {
  if (!line.discountType || line.discountType === "NONE") return null;
  const gross = Number(line.unitPrice) * line.quantity;
  const net = Number(line.lineTotal);
  const amount = gross - net;
  if (amount <= 0) return null;
  return String(amount);
}

/** An invoice-level discount is shown only when it has an amount (older invoices may carry 0%). */
function hasInvoiceDiscount(type: string | null | undefined, value: string | null | undefined): boolean {
  if (!type || type === "NONE") return false;
  if (value == null || String(value).trim() === "") return false;
  const n = Number(String(value).replace(",", "."));
  return !Number.isFinite(n) || n > 0;
}

/** Used for the invoice-level discount label in the totals section. */
function discountLabel(type: string, value: string | null): string {
  if (!type || type === "NONE") return "";
  if (type === "PERCENT") {
    if (value == null || value === "") return "0%";
    return `${String(value).trim()}%`;
  }
  return formatAmountDecimal(value, "0");
}

type DetailPanel = "share" | "void" | "cancel" | "revalidate" | "identify" | "tech";

/** A titled block of the invoice detail's SIFEN tab — stacked bordered sections, no accordion. */
function SifenSection({
  title,
  aside,
  tone = "default",
  className,
  children,
  ...props
}: HTMLAttributes<HTMLElement> & {
  title: ReactNode;
  /** Rendered on the right of the title (e.g. the status badge). */
  aside?: ReactNode;
  /** "attention" tints the section for something the user has to act on (a rejection). */
  tone?: "default" | "attention";
}) {
  // HU-126: inside the bottom sheet the title is in the sheet's header: no box, no visible heading.
  const bare = useInvoiceSheetBare();
  if (bare) {
    return (
      <section className={cn("flex flex-col gap-3", className)} {...props}>
        <Heading as="h3" className="sr-only">
          {title}
        </Heading>
        {children}
      </section>
    );
  }
  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-lg border p-4",
        tone === "attention"
          ? "border-red-300 bg-red-50/60 dark:border-red-800 dark:bg-red-950/20"
          : "border-[rgb(var(--color-border))]",
        className,
      )}
      {...props}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading as="h3" className="text-base font-semibold">
          {title}
        </Heading>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function InvoiceDetailModal({
  invoiceId,
  onClose,
  onVoided,
  onCorrected,
  onTipsChanged,
  allowVoid = true,
  initialPanel,
}: {
  invoiceId: number;
  onClose: () => void;
  onVoided?: () => void;
  /** Issue #175: called after a rejected invoice is corrected and re-queued. */
  onCorrected?: () => void;
  /**
   * HU-73: called after tips were registered or voided from this detail. They enter (or leave) the
   * open cash register, so the screen showing the register must reload it.
   */
  onTipsChanged?: () => void;
  allowVoid?: boolean;
  /**
   * Opens straight into a panel — the assistant's «Compartir con el cliente» uses `"share"`. The
   * panel only shows once the invoice loaded and can actually be shared.
   */
  initialPanel?: "share";
}) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  /** HU-33 AC-01/AC-03: once SIFEN is active, the traditional PDF format is retired — only the
   * KuDE download (already gated on the invoice's own Approved status further below) remains. */
  const sifenEnabled = useFeatureFlag("SIFEN_ELECTRONIC_INVOICING");
  /** Without SIFEN the comprobante is the NON-fiscal receipt (A4 or 80 mm ticket) — a tier feature. */
  const receiptEnabled = useFeatureFlag("NON_FISCAL_RECEIPT");
  // "Asignar profesional": assigning a professional accrues a commission, so it needs the
  // commissions module and an ADMIN (same as HU-COM-13).
  const commissionsEnabled = useFeatureFlag("COMMISSIONS");
  const { me } = useMe();
  // Redesign: one view. Share, void, cancel, revalidate, identify and the technical detail are
  // "panels" that open under the actions (the secondary ones from the "⋯" menu). One panel is open
  // at a time: picking another replaces it, picking the same one (or its ✕, or "⋯" again) closes it.
  const [activePanel, setActivePanel] = useState<DetailPanel | null>(initialPanel ?? null);
  // HU-143: «Más acciones ▾» is a floating menu anchored to its button; its options open their own sheet.
  const [menuOpen, setMenuOpen] = useState(false);
  const togglePanel = (panel: DetailPanel) =>
    setActivePanel((current) => (current === panel ? null : panel));
  const closePanel = (panel: DetailPanel) =>
    setActivePanel((current) => (current === panel ? null : current));
  const [showAssignProfessionals, setShowAssignProfessionals] = useState(false);
  const [assignProfessionalsSuccess, setAssignProfessionalsSuccess] = useState(false);
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  // The tips are read together with the invoice so both appear at once (`null`: that read failed,
  // the tab simply does not show).
  const [initialTips, setInitialTips] = useState<InvoiceTips | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidReasonError, setVoidReasonError] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidSuccess, setVoidSuccess] = useState(false);
  // "Anular comprobante" for a rejected invoice = inutilizar su numeración ante SIFEN.
  const [showNullifyForm, setShowNullifyForm] = useState(false);
  const [nullifyReason, setNullifyReason] = useState("");
  const [nullifyReasonError, setNullifyReasonError] = useState<string | null>(null);
  const [nullifying, setNullifying] = useState(false);
  const [nullifyError, setNullifyError] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [checkingSifenStatus, setCheckingSifenStatus] = useState(false);
  const [sifenCheckError, setSifenCheckError] = useState<string | null>(null);
  const [sifenCheckMessage, setSifenCheckMessage] = useState<string | null>(null);
  const [kudeDownloading, setKudeDownloading] = useState(false);
  const [kudeError, setKudeError] = useState<string | null>(null);
  const [sampleKudeDownloading, setSampleKudeDownloading] = useState(false);
  const [sampleKudeError, setSampleKudeError] = useState<string | null>(null);
  const [sifenEnvironment, setSifenEnvironment] = useState<"TEST" | "PRODUCTION" | null>(null);
  const [kudeEmail, setKudeEmail] = useState("");
  const [kudeEmailSending, setKudeEmailSending] = useState(false);
  const [kudeEmailError, setKudeEmailError] = useState<string | null>(null);
  const [kudeEmailSuccess, setKudeEmailSuccess] = useState(false);
  // Issue #215: "Enviar por WhatsApp" — downloads the KuDE and opens a prefilled wa.me chat.
  const [kudeWhatsappSending, setKudeWhatsappSending] = useState(false);
  const [kudeWhatsappError, setKudeWhatsappError] = useState<string | null>(null);
  // «Compartir» of a NON-fiscal receipt (no SIFEN): e-mail the PDF or hand it to WhatsApp.
  const [receiptEmail, setReceiptEmail] = useState("");
  const [receiptEmailSending, setReceiptEmailSending] = useState(false);
  const [receiptEmailError, setReceiptEmailError] = useState<string | null>(null);
  const [receiptEmailSuccess, setReceiptEmailSuccess] = useState(false);
  const [receiptWhatsappSending, setReceiptWhatsappSending] = useState(false);
  const [receiptWhatsappError, setReceiptWhatsappError] = useState<string | null>(null);
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelReasonError, setCancelReasonError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);
  const [identifyClientType, setIdentifyClientType] = useState<"COMPANY" | "PERSON" | "FOREIGN">(
    "PERSON",
  );
  const [identifyRuc, setIdentifyRuc] = useState("");
  const [identifyDocument, setIdentifyDocument] = useState("");
  const [identifyName, setIdentifyName] = useState("");
  const [identifyAddress, setIdentifyAddress] = useState("");
  const [identifyCountryCode, setIdentifyCountryCode] = useState("");
  const [identifyFieldErrors, setIdentifyFieldErrors] = useState<Record<string, string>>({});
  const [identifying, setIdentifying] = useState(false);
  const [identifyError, setIdentifyError] = useState<string | null>(null);
  // Issue #205 AC-2: "ver historial de mensajes SIFEN" popup.
  const [showSifenHistory, setShowSifenHistory] = useState(false);
  const [sifenHistoryLoading, setSifenHistoryLoading] = useState(false);
  const [sifenHistoryError, setSifenHistoryError] = useState<string | null>(null);
  const [sifenHistory, setSifenHistory] = useState<SifenEventLogEntry[] | null>(null);

  // SIFEN HU-10 AC-02: ticks the deadline countdown without a full page refresh.
  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setLoadError(null);
    setInitialTips(undefined);
    Promise.all([
      femmeJson<InvoiceDetail>(`/api/invoices/${invoiceId}`),
      // Not critical for the screen: without the answer the Propinas tab does not show.
      getInvoiceTips(invoiceId).catch(() => null),
    ])
      .then(([data, tips]) => {
        if (cancelled) return;
        setInvoice(data);
        setInitialTips(tips);
        // Issue #167/#173: prefill the KuDE-by-email field with the email captured on the
        // comprobante form for this document, falling back to the client's own email on file.
        if (data.recipientEmail) setKudeEmail(data.recipientEmail);
        else if (data.clientEmail) setKudeEmail(data.clientEmail);
        if (data.recipientEmail) setReceiptEmail(data.recipientEmail);
        else if (data.clientEmail) setReceiptEmail(data.clientEmail);
      })
      .catch(() => {
        if (!cancelled) setLoadError(t("femme.billing.history.detail.loadError"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceId, t]);

  // SIFEN statuses change in the backend with no user action (queue consumer, consulta-lote
  // polling every second): while this invoice is still "En cola" / "Pendiente de verificación",
  // silently re-read it so the dialog shows the new status as soon as the backend records it.
  // Only the invoice itself is replaced — form fields the user may be typing in stay untouched.
  const liveRefreshInFlightRef = useRef(false);
  const refreshInvoiceSilently = useCallback(() => {
    if (liveRefreshInFlightRef.current) return;
    liveRefreshInFlightRef.current = true;
    femmeJson<InvoiceDetail>(`/api/invoices/${invoiceId}`)
      .then((data) => {
        setInvoice(data);
        // A manual "check status" message ("still pending…") is stale once SIFEN resolved it.
        if (!isSifenStatusInFlight(data.sifenSubmissionStatus)) setSifenCheckMessage(null);
      })
      .catch(() => {
        // Silent refresh: a transient failure just waits for the next tick.
      })
      .finally(() => {
        liveRefreshInFlightRef.current = false;
      });
  }, [invoiceId]);
  useSifenStatusLiveRefresh(
    !loading && !checkingSifenStatus && isSifenStatusInFlight(invoice?.sifenSubmissionStatus),
    refreshInvoiceSilently,
  );

  // Only used to decide whether to offer the "production-style" sample KuDE (test environment only).
  useEffect(() => {
    let cancelled = false;
    fetchSifenEnvironment()
      .then((env) => {
        if (!cancelled) setSifenEnvironment(env);
      })
      .catch(() => {
        if (!cancelled) setSifenEnvironment(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleDownloadPdf(format: ReceiptFormat) {
    setPdfError(null);
    try {
      await downloadInvoicePdf(invoiceId, format);
    } catch (err) {
      setPdfError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    }
  }

  /** SIFEN HU-07 AC-04: manually triggers the SIFEN status query for a pending-verification invoice. */
  async function handleCheckSifenStatus() {
    setSifenCheckError(null);
    setSifenCheckMessage(null);
    setCheckingSifenStatus(true);
    try {
      const updated = await femmePostJson<InvoiceDetail>(
        `/api/invoices/${invoiceId}/sifen/check-status`,
        {},
      );
      setInvoice(updated);
      setSifenCheckMessage(
        updated.sifenSubmissionStatus === "PENDING_VERIFICATION"
          ? t("femme.billing.history.detail.sifen.checkStatusStillPending")
          : t("femme.billing.history.detail.sifen.checkStatusResolved"),
      );
    } catch (err) {
      setSifenCheckError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setCheckingSifenStatus(false);
    }
  }

  /** Issue #205 AC-2: opens the "historial de mensajes SIFEN" popup, fetching on first open. */
  async function handleOpenSifenHistory() {
    setShowSifenHistory(true);
    setSifenHistoryError(null);
    setSifenHistoryLoading(true);
    try {
      const history = await femmeJson<SifenEventLogEntry[]>(
        `/api/invoices/${invoiceId}/sifen/history`,
      );
      setSifenHistory(history);
    } catch (err) {
      setSifenHistoryError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSifenHistoryLoading(false);
    }
  }

  /** SIFEN HU-08 AC-16: downloads the KuDE PDF for an approved invoice. */
  async function handleDownloadKude() {
    setKudeError(null);
    setKudeDownloading(true);
    try {
      await downloadSifenKude(invoiceId);
    } catch (err) {
      setKudeError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setKudeDownloading(false);
    }
  }

  /**
   * Downloads the "production-style" sample KuDE: same document with the issuer's real razón social
   * instead of the test-environment legend, so the business can preview how its invoice will look
   * in production. Downloaded as MUESTRA-…pdf; only offered while SIFEN runs against test.
   */
  async function handleDownloadSampleKude() {
    setSampleKudeError(null);
    setSampleKudeDownloading(true);
    try {
      await downloadSifenKude(invoiceId, { sample: true });
    } catch (err) {
      setSampleKudeError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSampleKudeDownloading(false);
    }
  }

  /** SIFEN HU-08 AC-17: emails the KuDE to the typed address, or the client's own email if blank. */
  async function handleSendKudeEmail(e: React.FormEvent) {
    e.preventDefault();
    setKudeEmailError(null);
    setKudeEmailSuccess(false);
    setKudeEmailSending(true);
    try {
      await sendSifenKudeByEmail(invoiceId, kudeEmail);
      setKudeEmailSuccess(true);
    } catch (err) {
      setKudeEmailError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setKudeEmailSending(false);
    }
  }

  /** Issue #215: "Enviar por WhatsApp" — the hand-off itself lives in lib/invoiceKudeShare. */
  async function handleSendKudeWhatsapp() {
    if (!invoice) return;
    setKudeWhatsappError(null);
    setKudeWhatsappSending(true);
    try {
      await sendKudeByWhatsapp(invoice, t);
    } catch (err) {
      setKudeWhatsappError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setKudeWhatsappSending(false);
    }
  }

  /** Non-fiscal receipt: e-mails the PDF to the typed address (blank → invoice's / client's own). */
  async function handleSendReceiptEmail(e: React.FormEvent) {
    e.preventDefault();
    setReceiptEmailError(null);
    setReceiptEmailSuccess(false);
    setReceiptEmailSending(true);
    try {
      await sendInvoiceReceiptByEmail(invoiceId, receiptEmail);
      setReceiptEmailSuccess(true);
    } catch (err) {
      setReceiptEmailError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setReceiptEmailSending(false);
    }
  }

  /** Non-fiscal receipt: the PDF + a prefilled WhatsApp chat (lib/invoiceKudeShare). */
  async function handleSendReceiptWhatsapp() {
    if (!invoice) return;
    setReceiptWhatsappError(null);
    setReceiptWhatsappSending(true);
    try {
      await sendReceiptByWhatsapp(invoice, t);
    } catch (err) {
      setReceiptWhatsappError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setReceiptWhatsappSending(false);
    }
  }

  /** SIFEN HU-10: registers a cancellation event; SIFEN's response either way is reflected below. */
  async function handleCancelInvoice(e: React.FormEvent) {
    e.preventDefault();
    setCancelError(null);
    const trimmedReason = cancelReason.trim();
    if (trimmedReason.length < 5) {
      setCancelReasonError(t("femme.billing.history.detail.sifen.cancelReasonTooShort"));
      return;
    }
    setCancelReasonError(null);
    setCancelling(true);
    try {
      const updated = await femmePostJson<InvoiceDetail>(`/api/invoices/${invoiceId}/sifen/cancel`, {
        reason: trimmedReason,
      });
      setInvoice(updated);
      setShowCancelForm(false);
      setCancelReason("");
    } catch (err) {
      setCancelError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setCancelling(false);
    }
  }

  /**
   * SIFEN HU-11: registers a client-identification event. AC-02/AC-03/AC-04's field-level
   * validation happens client-side first (mirroring what the backend also enforces), so the user
   * sees a specific error without a round-trip whenever possible.
   */
  async function handleIdentifyClient(e: React.FormEvent) {
    e.preventDefault();
    setIdentifyError(null);
    const errors: Record<string, string> = {};
    const trimmedName = identifyName.trim();
    const trimmedRuc = identifyRuc.trim();
    const trimmedDocument = identifyDocument.trim();
    const trimmedAddress = identifyAddress.trim();

    if (!trimmedName) {
      errors.name = t("femme.billing.history.detail.sifen.identifyClientNameRequired");
    }
    if (identifyClientType === "COMPANY") {
      if (!isValidParaguayRuc(trimmedRuc)) {
        errors.ruc = t("femme.billing.history.detail.sifen.identifyClientRucInvalid");
      }
    } else {
      if (!trimmedRuc && !trimmedDocument) {
        errors.document = t("femme.billing.history.detail.sifen.identifyClientDocumentRequired");
      } else if (trimmedRuc && !isValidParaguayRuc(trimmedRuc)) {
        errors.ruc = t("femme.billing.history.detail.sifen.identifyClientRucInvalid");
      }
    }
    if (hasWrongRucCheckDigit(trimmedRuc)) {
      errors.ruc = t("femme.clients.rucCheckDigitInvalid");
    }
    if (identifyClientType === "FOREIGN") {
      if (!trimmedAddress) {
        errors.address = t("femme.billing.history.detail.sifen.identifyClientAddressRequired");
      }
      if (!identifyCountryCode) {
        errors.country = t("femme.billing.history.detail.sifen.identifyClientCountryRequired");
      }
    }
    if (Object.keys(errors).length > 0) {
      setIdentifyFieldErrors(errors);
      return;
    }
    setIdentifyFieldErrors({});
    setIdentifying(true);
    try {
      const updated = await femmePostJson<InvoiceDetail>(
        `/api/invoices/${invoiceId}/sifen/identify-client`,
        {
          clientType: identifyClientType,
          ruc: trimmedRuc || null,
          identityDocumentNumber: trimmedDocument || null,
          name: trimmedName,
          address: identifyClientType === "FOREIGN" ? trimmedAddress : null,
          countryCode: identifyClientType === "FOREIGN" ? identifyCountryCode : null,
        },
      );
      setInvoice(updated);
      setIdentifyRuc("");
      setIdentifyDocument("");
      setIdentifyName("");
      setIdentifyAddress("");
      setIdentifyCountryCode("");
    } catch (err) {
      setIdentifyError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setIdentifying(false);
    }
  }

  async function handleVoid(e: React.FormEvent) {
    e.preventDefault();
    setVoidError(null);
    if (!voidReason.trim()) {
      setVoidReasonError(t("femme.billing.history.detail.voidReasonRequired"));
      return;
    }
    setVoidReasonError(null);
    setVoiding(true);
    try {
      await femmePostJson(`/api/invoices/${invoiceId}/void`, {
        voidReason: voidReason.trim(),
      });
      setVoidSuccess(true);
      closePanel("void");
      onVoided?.();
    } catch (err) {
      setVoidError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setVoiding(false);
    }
  }

  async function handleNullifyNumber(e: React.FormEvent) {
    e.preventDefault();
    setNullifyError(null);
    const trimmed = nullifyReason.trim();
    if (trimmed.length < 5) {
      setNullifyReasonError(
        t("femme.billing.history.detail.sifen.nullifyNumberReasonTooShort"),
      );
      return;
    }
    setNullifyReasonError(null);
    setNullifying(true);
    try {
      const updated = await femmePostJson<InvoiceDetail>(
        `/api/invoices/${invoiceId}/sifen/nullify-number`,
        { reason: trimmed },
      );
      setInvoice(updated);
      setShowNullifyForm(false);
      setNullifyReason("");
      if (updated.status === "VOIDED") {
        onVoided?.();
      }
    } catch (err) {
      setNullifyError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setNullifying(false);
    }
  }

  // Issue #145: "Cancelar factura en Sifen" merges the standalone "Anular comprobante" action for
  // any invoice currently eligible for SIFEN cancellation — same condition the SIFEN cancel block
  // below already gates on, kept in sync here so only one of the two ever renders.
  const sifenCancelEligible =
    invoice?.sifenSubmissionStatus === "APPROVED" ||
    invoice?.sifenSubmissionStatus === "APPROVED_WITH_OBSERVATION";

  if (showCorrectionForm && invoice) {
    return (
      <InvoiceCorrectionForm
        invoiceId={invoice.id}
        onClose={() => setShowCorrectionForm(false)}
        onResent={() => {
          setShowCorrectionForm(false);
          onCorrected?.();
          onClose();
        }}
      />
    );
  }

  const canAssignProfessionals =
    invoice != null &&
    invoice.status === "ISSUED" &&
    commissionsEnabled &&
    me?.role === "ADMIN" &&
    invoice.lines.some((l) => l.serviceId != null);
  // The button sits next to "Descargar KuDE" when that one is shown, else in the actions row.
  const kudeRowShown =
    invoice?.sifenSubmissionStatus === "APPROVED" ||
    invoice?.sifenSubmissionStatus === "APPROVED_WITH_OBSERVATION" ||
    invoice?.sifenSubmissionStatus === "QUEUED" ||
    invoice?.sifenSubmissionStatus === "PENDING_VERIFICATION";

  // Tab 2 ("SIFEN"): every SIFEN detail and action, as stacked titled sections (no accordion):
  // status summary first, then whatever needs attention (rejection), then the actions, and the
  // raw document content — the most technical bit — last.
  const sifenSections =
    invoice && invoice.sifenSubmissionStatus
      ? (() => {
          const kudeEligible =
            invoice.sifenSubmissionStatus === "APPROVED" ||
            invoice.sifenSubmissionStatus === "APPROVED_WITH_OBSERVATION" ||
            invoice.sifenSubmissionStatus === "QUEUED" ||
            invoice.sifenSubmissionStatus === "PENDING_VERIFICATION";
          const cancelEligible =
            invoice.sifenSubmissionStatus === "APPROVED" ||
            invoice.sifenSubmissionStatus === "APPROVED_WITH_OBSERVATION";
          const cancelHistoryVisible =
            invoice.sifenSubmissionStatus === "CANCELLED" &&
            !!invoice.sifenCancellationRequestedAt;
          const identifyHistoryVisible = !!invoice.sifenClientIdentificationRequestedAt;
          // Number inutilizada ante SIFEN → dead for good, no more "corregir y reenviar".
          const numberInutilizado =
            invoice.sifenNumberVoidingStatus === "APPROVED" ||
            invoice.sifenNumberVoidingStatus === "APPROVED_WITH_OBSERVATION";

          return {
            status: (
              <>
              <SifenSection
                data-testid="sifen-tab-status"
                title={t("femme.billing.history.detail.sifen.title")}
                aside={<SifenStatusBadge status={invoice.sifenSubmissionStatus} />}
              >
                <dl className="grid grid-cols-1 gap-3 text-sm">
                  {invoice.sifenControlNumber && (
                    <div>
                      <dt className="text-xs font-medium text-[rgb(var(--color-muted-foreground))]">
                        {t("femme.billing.history.detail.sifen.controlNumber")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs break-all" data-testid="sifen-control-number">
                        {invoice.sifenControlNumber}
                      </dd>
                    </div>
                  )}
                  {invoice.sifenSubmissionProtocolNumber && (
                    <div>
                      <dt className="text-xs font-medium text-[rgb(var(--color-muted-foreground))]">
                        {t("femme.billing.history.detail.sifen.protocolNumber")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs break-all">
                        {invoice.sifenSubmissionProtocolNumber}
                      </dd>
                    </div>
                  )}
                  {invoice.sifenSubmissionMessage && (
                    <div>
                      <dt className="text-xs font-medium text-[rgb(var(--color-muted-foreground))]">
                        {t("femme.billing.history.detail.sifen.resultMessage")}
                      </dt>
                      <dd className="mt-0.5">{invoice.sifenSubmissionMessage}</dd>
                    </div>
                  )}
                </dl>
                {sifenCheckError && (
                  <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
                    {sifenCheckError}
                  </Alert>
                )}
                {sifenCheckMessage && !sifenCheckError && (
                  <Alert variant="success" title={sifenCheckMessage}>
                    {sifenCheckMessage}
                  </Alert>
                )}
                {/* RT-20 (Hardening_SIFEN.md): while QUEUED, the invoice hasn't been transmitted
                    yet at all — querying SIFEN for a CDC it never received would be pointless, so
                    this shows an informational line instead of the "check status" button below
                    (which only ever makes sense once something was actually sent). */}
                {invoice.sifenSubmissionStatus === "QUEUED" && (
                  <Text
                    variant="small"
                    className="text-[rgb(var(--color-muted-foreground))]"
                    data-testid="sifen-submission-in-progress-note"
                  >
                    {t("femme.billing.history.detail.sifen.submissionInProgressNote")}
                  </Text>
                )}
                <div className="flex flex-wrap gap-2">
                  {invoice.sifenSubmissionStatus === "PENDING_VERIFICATION" && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={checkingSifenStatus}
                      data-testid="sifen-check-status-button"
                      onClick={() => void handleCheckSifenStatus()}
                    >
                      {checkingSifenStatus
                        ? t("femme.billing.history.detail.sifen.checkingStatus")
                        : t("femme.billing.history.detail.sifen.checkStatusButton")}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid="sifen-history-button"
                    onClick={() => void handleOpenSifenHistory()}
                  >
                    {t("femme.billing.history.detail.sifen.historyButton")}
                  </Button>
                </div>
              </SifenSection>
              </>
            ),
            correct: (
              <>
              {/* Issue #175 + follow-up: resolve a rejected invoice — correct & resend under
                  the same CDC, or "Anular comprobante" (= inutilizar its numeración ante
                  SIFEN). Right after the status: it is the one thing that needs attention. */}
              {invoice.sifenSubmissionStatus === "REJECTED" && (
                <SifenSection
                  data-testid="sifen-tab-correct-resend"
                  title={t("femme.billing.history.detail.sifen.resolveRejectedTitle")}
                  tone="attention"
                >
                  {/* HU-146: the reason is a quote with a red edge, not a second box inside the box. */}
                  {invoice.sifenSubmissionMessage && (
                    <div
                      className="border-l-4 border-danger pl-3"
                      role="group"
                      aria-labelledby="sifen-rejection-reason-title"
                      data-testid="sifen-rejection-reason"
                    >
                      <p
                        id="sifen-rejection-reason-title"
                        className="text-xs font-bold uppercase tracking-wide text-danger"
                      >
                        {t("femme.billing.history.detail.sifen.rejectionMessageTitle")}
                      </p>
                      <p className="mt-1 break-words text-sm font-medium text-ink">
                        {invoice.sifenSubmissionMessage}
                      </p>
                    </div>
                  )}

                  {numberInutilizado || invoice.status === "VOIDED" ? (
                    <Text
                      variant="small"
                      className="text-[rgb(var(--color-muted-foreground))]"
                      data-testid="sifen-rejected-resolved-note"
                    >
                      {numberInutilizado
                        ? t("femme.billing.history.detail.sifen.numberInutilizadoNote")
                        : t("femme.billing.history.detail.sifen.rejectedVoidedNote")}
                    </Text>
                  ) : (
                    <>
                      <Text variant="small" className="text-sm leading-relaxed text-ink-2">
                        {t("femme.billing.history.detail.sifen.correctResendExplanation")}
                      </Text>

                      {/* Issue #190: past SIFEN's 72h transmission window, warn (non-blocking). */}
                      {invoice.sifenCorrectResendDeadlineAt &&
                        nowMs >
                          new Date(invoice.sifenCorrectResendDeadlineAt).getTime() && (
                          <Alert
                            variant="warning"
                            title={t(
                              "femme.billing.history.detail.sifen.correctResendWindowExpiredTitle",
                            )}
                            data-testid="sifen-correct-resend-window-expired"
                          >
                            {t(
                              "femme.billing.history.detail.sifen.correctResendWindowExpiredWarning",
                              { date: formatParaguayDateTime(invoice.issuedAt, dateLocale) },
                            )}
                          </Alert>
                        )}

                      {!showNullifyForm && (
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <Button
                            variant="primary"
                            size="md"
                            className={`${ACTION_BUTTON} w-full sm:w-auto`}
                            data-testid="sifen-correct-resend-button"
                            onClick={() => setShowCorrectionForm(true)}
                          >
                            {t("femme.billing.history.detail.sifen.correctResendButton")}
                          </Button>
                          {allowVoid && (
                            <Button
                              variant="outline"
                              size="md"
                              className={`${ACTION_BUTTON} w-full border-danger text-danger hover:bg-danger-lt sm:w-auto`}
                              data-testid="sifen-nullify-number-button"
                              onClick={() => setShowNullifyForm(true)}
                            >
                              {t("femme.billing.history.detail.voidButton")}
                            </Button>
                          )}
                        </div>
                      )}

                      {showNullifyForm && (
                        <form
                          onSubmit={(e) => void handleNullifyNumber(e)}
                          noValidate
                          className="flex flex-col gap-3"
                        >
                          <Text
                            variant="small"
                            className="text-[rgb(var(--color-muted-foreground))]"
                          >
                            {t(
                              "femme.billing.history.detail.sifen.nullifyNumberExplanation",
                            )}
                          </Text>
                          {nullifyError && (
                            <Alert
                              variant="destructive"
                              title={t("femme.billing.errorTitle")}
                            >
                              {nullifyError}
                            </Alert>
                          )}
                          <div>
                            <Label htmlFor="nullify-reason">
                              {t(
                                "femme.billing.history.detail.sifen.nullifyNumberReasonLabel",
                              )}
                            </Label>
                            <Textarea
                              id="nullify-reason"
                              value={nullifyReason}
                              onChange={(e) => {
                                setNullifyReason(e.target.value);
                                setNullifyReasonError(null);
                              }}
                              rows={2}
                              className="mt-1 w-full"
                              aria-invalid={!!nullifyReasonError}
                              aria-describedby={
                                nullifyReasonError ? "nullify-reason-err" : undefined
                              }
                            />
                            <FieldValidationError id="nullify-reason-err">
                              {nullifyReasonError}
                            </FieldValidationError>
                          </div>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <Button
                              type="button"
                              variant="secondary"
                              size="md"
                              className={`${ACTION_BUTTON} w-full sm:w-auto`}
                              onClick={() => {
                                setShowNullifyForm(false);
                                setNullifyReason("");
                                setNullifyReasonError(null);
                                setNullifyError(null);
                              }}
                            >
                              {t("femme.billing.history.detail.voidCancel")}
                            </Button>
                            <Button
                              type="submit"
                              variant="danger"
                              size="md"
                              className={`${ACTION_BUTTON} w-full sm:w-auto`}
                              disabled={nullifying}
                              data-testid="sifen-nullify-number-confirm"
                            >
                              {nullifying
                                ? t(
                                    "femme.billing.history.detail.sifen.nullifyNumberSubmitting",
                                  )
                                : t(
                                    "femme.billing.history.detail.sifen.nullifyNumberConfirm",
                                  )}
                            </Button>
                          </div>
                        </form>
                      )}
                    </>
                  )}
                </SifenSection>
              )}
              </>
            ),
            email: (
              <>
              {kudeEligible && (
                <SifenSection
                  data-testid="sifen-tab-email"
                  title={t("femme.billing.history.detail.sifen.kudeShareLabel")}
                >
                  <form
                    className="flex flex-col gap-2 sm:flex-row sm:items-end"
                    onSubmit={(e) => void handleSendKudeEmail(e)}
                    noValidate
                  >
                    <div className="min-w-0 flex-1">
                      <Label htmlFor="kude-email">
                        <span aria-hidden="true">✉ </span>
                        {t("femme.billing.history.detail.sifen.kudeEmailFieldLabel")}
                      </Label>
                      <Input
                        id="kude-email"
                        type="email"
                        value={kudeEmail}
                        onChange={(e) => {
                          setKudeEmail(e.target.value);
                          setKudeEmailSuccess(false);
                        }}
                        placeholder={t("femme.billing.history.detail.sifen.kudeEmailPlaceholder")}
                        className="mt-1 w-full"
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="primary"
                      className="min-h-11 w-full whitespace-nowrap sm:w-auto"
                      disabled={kudeEmailSending}
                      data-testid="sifen-kude-send-email-button"
                    >
                      {kudeEmailSending
                        ? t("femme.billing.history.detail.sifen.kudeEmailSending")
                        : t("femme.billing.history.detail.sifen.kudeEmailButton")}
                    </Button>
                  </form>
                  <div className="flex items-center gap-3 text-sm text-ink-3" aria-hidden="true">
                    <span className="h-px flex-1 bg-line" />
                    {t("femme.billing.history.detail.sifen.kudeShareOr")}
                    <span className="h-px flex-1 bg-line" />
                  </div>
                  {/* Issue #215: "Enviar por WhatsApp" — independent of the email field above. Plain
                      type="button" so it never submits the email form. */}
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11 w-full sm:w-auto sm:self-start"
                    disabled={kudeWhatsappSending}
                    data-testid="sifen-kude-send-whatsapp-button"
                    onClick={() => void handleSendKudeWhatsapp()}
                  >
                    {kudeWhatsappSending
                      ? t("femme.billing.history.detail.sifen.kudeWhatsappSending")
                      : t("femme.billing.history.detail.sifen.kudeWhatsappButton")}
                  </Button>
                  {kudeEmailError && (
                    <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
                      {kudeEmailError}
                    </Alert>
                  )}
                  {kudeEmailSuccess && !kudeEmailError && (
                    <Alert
                      variant="success"
                      title={t("femme.billing.history.detail.sifen.kudeEmailSuccess")}
                      data-testid="sifen-kude-email-success"
                    >
                      {t("femme.billing.history.detail.sifen.kudeEmailSuccess")}
                    </Alert>
                  )}
                  {kudeWhatsappError && (
                    <Alert
                      variant="destructive"
                      title={t("femme.billing.errorTitle")}
                      data-testid="sifen-kude-whatsapp-error"
                    >
                      {kudeWhatsappError}
                    </Alert>
                  )}
                </SifenSection>
              )}
              </>
            ),
            revalidate: (
              <>
              {/* SIFEN HU-09 AC-01/AC-05: available regardless of status as long as the invoice
                  actually has a persisted verification URL — i.e. it was really signed/submitted. */}
              {invoice.sifenVerificationUrl && (
                <SifenSection
                  data-testid="sifen-tab-revalidate"
                  title={t("femme.billing.history.detail.sifen.revalidateButton")}
                >
                  {/* Issue #167: visible explanation, not just a hover-only tooltip — most
                      users would never discover the old title-attribute-only hint. */}
                  <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                    {t("femme.billing.history.detail.sifen.revalidateExplanation")}
                    <br />
                    {t("femme.billing.history.detail.sifen.revalidateHint")}
                  </Text>
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid="sifen-revalidate-button"
                      title={t("femme.billing.history.detail.sifen.revalidateHint")}
                      onClick={() =>
                        window.open(invoice.sifenVerificationUrl!, "_blank", "noopener,noreferrer")
                      }
                    >
                      {t("femme.billing.history.detail.sifen.revalidateButton")}
                    </Button>
                  </div>
                </SifenSection>
              )}
              </>
            ),
            cancel: (
              <>
              {(cancelEligible || cancelHistoryVisible) && (
                <SifenSection
                  data-testid="sifen-tab-cancel"
                  title={t("femme.billing.history.detail.sifen.cancelButton")}
                >
                  {/* SIFEN HU-10: cancel an approved invoice within the 48h window (AC-01/AC-02) */}
                  {cancelEligible && (
                    <>
                      {cancelError && (
                        <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
                          {cancelError}
                        </Alert>
                      )}
                      {/* AC-04: a resultCode here, while status is still Approved(-ish), can only mean
                          the last cancellation attempt was rejected — an approved one would have moved
                          the invoice to CANCELLED, taking it out of this whole gated block. */}
                      {invoice.sifenCancellationResultCode && (
                        <Alert
                          variant="destructive"
                          title={t("femme.billing.history.detail.sifen.cancellationRejectedMessage")}
                          data-testid="sifen-cancellation-rejected"
                        >
                          {invoice.sifenCancellationMessage}
                        </Alert>
                      )}
                      {invoice.sifenCancellationDeadlineAt &&
                        (() => {
                          const deadlineMs = new Date(invoice.sifenCancellationDeadlineAt!).getTime();
                          const remainingMs = deadlineMs - nowMs;
                          const expired = remainingMs <= 0;
                          const { hours, minutes } = remainingHoursMinutes(remainingMs);
                          // Issue #145: SIFEN rejects a cancellation attempted too soon after approval
                          // ("Plazo de solicitud de cancelación... extemporáneo") — block the attempt
                          // client-side with a clear message instead of surfacing that raw rejection.
                          const availableAtMs = invoice.sifenCancellationAvailableAt
                            ? new Date(invoice.sifenCancellationAvailableAt).getTime()
                            : null;
                          const tooSoon = availableAtMs != null && nowMs < availableAtMs;
                          return (
                            <>
                              <Text
                                variant="small"
                                className="text-[rgb(var(--color-muted-foreground))]"
                                data-testid={
                                  expired
                                    ? "sifen-cancel-deadline-expired"
                                    : "sifen-cancel-deadline-remaining"
                                }
                              >
                                {expired
                                  ? t("femme.billing.history.detail.sifen.cancelDeadlineExpired")
                                  : t("femme.billing.history.detail.sifen.cancelDeadlineRemaining", {
                                      hours,
                                      minutes,
                                    })}
                              </Text>
                              {tooSoon && (
                                <Text
                                  variant="small"
                                  className="text-[rgb(var(--color-muted-foreground))]"
                                  data-testid="sifen-cancel-too-soon"
                                >
                                  {t("femme.billing.history.detail.sifen.cancelTooSoon", {
                                    time: formatParaguayTime(availableAtMs!, dateLocale),
                                  })}
                                </Text>
                              )}
                              {!showCancelForm && (
                                <div>
                                  <Button
                                    variant="danger"
                                    size="sm"
                                    disabled={expired || tooSoon}
                                    data-testid="sifen-cancel-button"
                                    onClick={() => setShowCancelForm(true)}
                                  >
                                    {t("femme.billing.history.detail.sifen.cancelButton")}
                                  </Button>
                                </div>
                              )}
                            </>
                          );
                        })()}
                      {showCancelForm && (
                        <form
                          className="flex flex-col gap-2"
                          onSubmit={(e) => void handleCancelInvoice(e)}
                          noValidate
                        >
                          <Text
                            variant="small"
                            className="text-[rgb(var(--color-muted-foreground))]"
                            data-testid="sifen-cancel-also-voids-hint"
                          >
                            {t("femme.billing.history.detail.sifen.cancelAlsoVoidsHint")}
                          </Text>
                          <div>
                            <Label htmlFor="cancel-reason">
                              {t("femme.billing.history.detail.sifen.cancelReasonLabel")}
                            </Label>
                            <Textarea
                              id="cancel-reason"
                              value={cancelReason}
                              onChange={(e) => {
                                setCancelReason(e.target.value);
                                setCancelReasonError(null);
                              }}
                              placeholder={t(
                                "femme.billing.history.detail.sifen.cancelReasonPlaceholder",
                              )}
                              rows={2}
                              aria-invalid={!!cancelReasonError}
                              aria-describedby={
                                cancelReasonError ? "cancel-reason-err" : undefined
                              }
                              className="mt-1 w-full"
                            />
                            <FieldValidationError id="cancel-reason-err">
                              {cancelReasonError}
                            </FieldValidationError>
                          </div>
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => setShowCancelForm(false)}
                            >
                              {t("femme.billing.history.detail.sifen.cancelDismiss")}
                            </Button>
                            <Button
                              type="submit"
                              variant="danger"
                              size="sm"
                              disabled={cancelling}
                              data-testid="sifen-cancel-confirm-button"
                            >
                              {cancelling
                                ? t("femme.billing.history.detail.sifen.cancelling")
                                : t("femme.billing.history.detail.sifen.cancelConfirm")}
                            </Button>
                          </div>
                        </form>
                      )}
                    </>
                  )}
                  {/* SIFEN HU-10 AC-05: historical record, once the invoice is actually cancelled */}
                  {cancelHistoryVisible && (
                    <div
                      className={cancelEligible ? "pt-2 border-t border-[rgb(var(--color-border))]" : undefined}
                      data-testid="sifen-cancellation-history"
                    >
                      <Text className="font-medium">
                        {t("femme.billing.history.detail.sifen.cancellationHistoryTitle")}
                      </Text>
                      <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                        {t("femme.billing.history.detail.sifen.cancellationRequestedAt")}:{" "}
                        {formatParaguayDateTime(invoice.sifenCancellationRequestedAt!, dateLocale)}
                      </Text>
                      {invoice.sifenCancellationRequestedByEmail && (
                        <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                          {t("femme.billing.history.detail.sifen.cancellationRequestedBy")}:{" "}
                          {invoice.sifenCancellationRequestedByEmail}
                        </Text>
                      )}
                      {invoice.sifenCancellationReason && (
                        <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                          {t("femme.billing.history.detail.sifen.cancellationReason")}:{" "}
                          {invoice.sifenCancellationReason}
                        </Text>
                      )}
                    </div>
                  )}
                </SifenSection>
              )}
              </>
            ),
            identify: (
              <>
              {(invoice.sifenClientIdentificationEligible || identifyHistoryVisible) && (
                <SifenSection
                  data-testid="sifen-tab-identify"
                  title={t("femme.billing.history.detail.sifen.identifyClientButton")}
                >
                  {/* SIFEN HU-11 AC-01: identify the client on an invoice issued without one */}
                  {invoice.sifenClientIdentificationEligible && (
                    <>
                      {identifyError && (
                        <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
                          {identifyError}
                        </Alert>
                      )}
                      {(
                        <form
                          className="flex flex-col gap-3"
                          onSubmit={(e) => void handleIdentifyClient(e)}
                          noValidate
                        >
                          {/* Issue #174 AC-03: the section header already reads
                              "Identificar cliente" — no second heading here. */}
                          <div>
                            <Label id="identify-client-type-label">
                              {t("femme.billing.history.detail.sifen.identifyClientTypeLabel")}
                            </Label>
                            <RadioGroup
                              aria-labelledby="identify-client-type-label"
                              value={identifyClientType}
                              onChange={(value) => {
                                setIdentifyClientType(value as "COMPANY" | "PERSON" | "FOREIGN");
                                setIdentifyFieldErrors({});
                              }}
                              className="flex-row gap-4 mt-1"
                              name="identify-client-type"
                            >
                              <label className="flex items-center gap-2 text-sm">
                                <Radio value="PERSON" />
                                {t("femme.billing.history.detail.sifen.identifyClientTypePerson")}
                              </label>
                              <label className="flex items-center gap-2 text-sm">
                                <Radio value="COMPANY" />
                                {t("femme.billing.history.detail.sifen.identifyClientTypeCompany")}
                              </label>
                              <label className="flex items-center gap-2 text-sm">
                                <Radio value="FOREIGN" />
                                {t("femme.billing.history.detail.sifen.identifyClientTypeForeign")}
                              </label>
                            </RadioGroup>
                          </div>

                          <div>
                            <Label htmlFor="identify-client-name">
                              {t("femme.billing.history.detail.sifen.identifyClientNameLabel")}
                            </Label>
                            <Input
                              id="identify-client-name"
                              value={identifyName}
                              onChange={(e) => {
                                setIdentifyName(e.target.value);
                                setIdentifyFieldErrors((prev) => ({ ...prev, name: "" }));
                              }}
                              placeholder={t(
                                "femme.billing.history.detail.sifen.identifyClientNamePlaceholder",
                              )}
                              aria-invalid={!!identifyFieldErrors.name}
                              aria-describedby={
                                identifyFieldErrors.name ? "identify-client-name-err" : undefined
                              }
                              className="mt-1 w-full"
                            />
                            <FieldValidationError id="identify-client-name-err">
                              {identifyFieldErrors.name}
                            </FieldValidationError>
                          </div>

                          {identifyClientType === "COMPANY" ? (
                            <div>
                              <Label htmlFor="identify-client-ruc">
                                {t("femme.billing.history.detail.sifen.identifyClientRucLabel")}
                              </Label>
                              <Input
                                id="identify-client-ruc"
                                value={identifyRuc}
                                onChange={(e) => {
                                  setIdentifyRuc(e.target.value);
                                  setIdentifyFieldErrors((prev) => ({ ...prev, ruc: "" }));
                                }}
                                placeholder={t(
                                  "femme.billing.history.detail.sifen.identifyClientRucPlaceholder",
                                )}
                                aria-invalid={!!identifyFieldErrors.ruc}
                                aria-describedby={
                                  identifyFieldErrors.ruc ? "identify-client-ruc-err" : undefined
                                }
                                className="mt-1 w-full"
                              />
                              <FieldValidationError id="identify-client-ruc-err">
                                {identifyFieldErrors.ruc}
                              </FieldValidationError>
                            </div>
                          ) : (
                            <div>
                              <Label htmlFor="identify-client-document">
                                {t("femme.billing.history.detail.sifen.identifyClientDocumentLabel")}
                              </Label>
                              <Input
                                id="identify-client-document"
                                value={identifyDocument}
                                onChange={(e) => {
                                  setIdentifyDocument(e.target.value);
                                  setIdentifyFieldErrors((prev) => ({ ...prev, document: "" }));
                                }}
                                placeholder={t(
                                  "femme.billing.history.detail.sifen.identifyClientDocumentPlaceholder",
                                )}
                                aria-invalid={!!identifyFieldErrors.document}
                                aria-describedby={
                                  identifyFieldErrors.document
                                    ? "identify-client-document-err"
                                    : undefined
                                }
                                className="mt-1 w-full"
                              />
                              <FieldValidationError id="identify-client-document-err">
                                {identifyFieldErrors.document}
                              </FieldValidationError>
                            </div>
                          )}

                          {identifyClientType === "FOREIGN" && (
                            <>
                              <div>
                                <Label htmlFor="identify-client-country">
                                  {t("femme.billing.history.detail.sifen.identifyClientCountryLabel")}
                                </Label>
                                <Select
                                  id="identify-client-country"
                                  value={identifyCountryCode}
                                  onChange={(e) => {
                                    setIdentifyCountryCode(e.target.value);
                                    setIdentifyFieldErrors((prev) => ({ ...prev, country: "" }));
                                  }}
                                  invalid={!!identifyFieldErrors.country}
                                  aria-describedby={
                                    identifyFieldErrors.country
                                      ? "identify-client-country-err"
                                      : undefined
                                  }
                                  className="mt-1 w-full"
                                >
                                  <option value="">
                                    {t(
                                      "femme.billing.history.detail.sifen.identifyClientCountryPlaceholder",
                                    )}
                                  </option>
                                  {FOREIGN_COUNTRY_CODES.map((code) => (
                                    <option key={code} value={code}>
                                      {t(`femme.billing.history.detail.sifen.countries.${code}`)}
                                    </option>
                                  ))}
                                </Select>
                                <FieldValidationError id="identify-client-country-err">
                                  {identifyFieldErrors.country}
                                </FieldValidationError>
                              </div>
                              <div>
                                <Label htmlFor="identify-client-address">
                                  {t("femme.billing.history.detail.sifen.identifyClientAddressLabel")}
                                </Label>
                                <Input
                                  id="identify-client-address"
                                  value={identifyAddress}
                                  onChange={(e) => {
                                    setIdentifyAddress(e.target.value);
                                    setIdentifyFieldErrors((prev) => ({ ...prev, address: "" }));
                                  }}
                                  placeholder={t(
                                    "femme.billing.history.detail.sifen.identifyClientAddressPlaceholder",
                                  )}
                                  aria-invalid={!!identifyFieldErrors.address}
                                  aria-describedby={
                                    identifyFieldErrors.address
                                      ? "identify-client-address-err"
                                      : undefined
                                  }
                                  className="mt-1 w-full"
                                />
                                <FieldValidationError id="identify-client-address-err">
                                  {identifyFieldErrors.address}
                                </FieldValidationError>
                              </div>
                            </>
                          )}

                          <div className="flex gap-2">
                            <Button
                              type="submit"
                              variant="secondary"
                              size="sm"
                              disabled={identifying}
                              data-testid="sifen-identify-client-confirm-button"
                            >
                              {identifying
                                ? t("femme.billing.history.detail.sifen.identifyClientSubmitting")
                                : t("femme.billing.history.detail.sifen.identifyClientSubmit")}
                            </Button>
                          </div>
                        </form>
                      )}
                    </>
                  )}
                  {/* SIFEN HU-11 AC-05/AC-06: last client-identification attempt, either outcome */}
                  {identifyHistoryVisible && (
                    <div
                      className={
                        invoice.sifenClientIdentificationEligible
                          ? "pt-2 border-t border-[rgb(var(--color-border))]"
                          : undefined
                      }
                      data-testid="sifen-client-identification-history"
                    >
                      <Text className="font-medium">
                        {t("femme.billing.history.detail.sifen.identifyClientHistoryTitle")}
                      </Text>
                      {!invoice.sifenClientIdentified && invoice.sifenClientIdentificationMessage && (
                        <Alert
                          variant="destructive"
                          title={t("femme.billing.history.detail.sifen.identifyClientRejectedMessage")}
                          data-testid="sifen-client-identification-rejected"
                        >
                          {invoice.sifenClientIdentificationMessage}
                        </Alert>
                      )}
                      <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                        {t("femme.billing.history.detail.sifen.identifyClientHistoryRequestedAt")}:{" "}
                        {formatParaguayDateTime(invoice.sifenClientIdentificationRequestedAt!, dateLocale)}
                      </Text>
                      {invoice.sifenClientIdentificationRequestedByEmail && (
                        <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                          {t("femme.billing.history.detail.sifen.identifyClientHistoryRequestedBy")}:{" "}
                          {invoice.sifenClientIdentificationRequestedByEmail}
                        </Text>
                      )}
                      {invoice.sifenClientIdentificationName && (
                        <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                          {t("femme.billing.history.detail.sifen.identifyClientHistoryName")}:{" "}
                          {invoice.sifenClientIdentificationName}
                        </Text>
                      )}
                      {invoice.sifenClientIdentificationRuc && (
                        <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                          {t("femme.billing.history.detail.sifen.identifyClientHistoryRuc")}:{" "}
                          {invoice.sifenClientIdentificationRuc}
                        </Text>
                      )}
                      {invoice.sifenClientIdentificationIdentityDocument && (
                        <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                          {t("femme.billing.history.detail.sifen.identifyClientHistoryDocument")}:{" "}
                          {invoice.sifenClientIdentificationIdentityDocument}
                        </Text>
                      )}
                      {invoice.sifenClientIdentificationAddress && (
                        <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                          {t("femme.billing.history.detail.sifen.identifyClientHistoryAddress")}:{" "}
                          {invoice.sifenClientIdentificationAddress}
                        </Text>
                      )}
                    </div>
                  )}
                </SifenSection>
              )}
              </>
            ),
            document: (
              <>
              {(invoice.sifenSubmissionStatus === "APPROVED" ||
                invoice.sifenSubmissionStatus === "APPROVED_WITH_OBSERVATION") &&
                invoice.sifenQueryDocumentContent && (
                <SifenSection
                  data-testid="sifen-tab-document"
                  title={t("femme.billing.history.detail.sifen.documentContent")}
                >
                  <pre className="max-h-40 overflow-auto rounded border border-[rgb(var(--color-border))] bg-[rgb(var(--color-muted))] p-2 text-xs whitespace-pre-wrap break-all">
                    {invoice.sifenQueryDocumentContent}
                  </pre>
                </SifenSection>
              )}
              </>
            ),
            kudeEligible,
            cancelEligible,
            cancelHistoryVisible,
            identifyHistoryVisible,
          };
        })()
      : null;

  // ── Redesigned detail: one view ─────────────────────────────────────────────────────────────
  const detailBody = invoice
    ? (() => {
        const voidAvailable =
          allowVoid &&
          invoice.status === "ISSUED" &&
          !sifenCancelEligible &&
          invoice.sifenSubmissionStatus !== "REJECTED";
        // Without SIFEN the comprobante is the non-fiscal receipt: it can be shared too (the same
        // condition under which its PDF is offered, below).
        const receiptShareAvailable =
          invoice.status === "ISSUED" && !sifenEnabled && receiptEnabled && !sifenSections;
        const shareAvailable = !!sifenSections?.kudeEligible || receiptShareAvailable;
        const receiptSharePanel = (
          <section className="flex flex-col gap-3" data-testid="receipt-share-section">
            <Heading as="h3" className="sr-only">
              {t("femme.billing.history.detail.receiptShare.title")}
            </Heading>
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
              onSubmit={(e) => void handleSendReceiptEmail(e)}
              noValidate
            >
              <div className="min-w-0 flex-1">
                <Label htmlFor="receipt-share-email">
                  <span aria-hidden="true">✉ </span>
                  {t("femme.billing.history.detail.receiptShare.emailLabel")}
                </Label>
                <Input
                  id="receipt-share-email"
                  type="email"
                  data-testid="receipt-share-email-input"
                  value={receiptEmail}
                  onChange={(e) => {
                    setReceiptEmail(e.target.value);
                    setReceiptEmailSuccess(false);
                  }}
                  placeholder={t("femme.billing.history.detail.receiptShare.emailPlaceholder")}
                  className="mt-1 w-full"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                className="min-h-11 w-full whitespace-nowrap sm:w-auto"
                disabled={receiptEmailSending}
                data-testid="receipt-share-send-email-button"
              >
                {receiptEmailSending
                  ? t("femme.billing.history.detail.receiptShare.emailSending")
                  : t("femme.billing.history.detail.receiptShare.emailButton")}
              </Button>
            </form>
            <div className="flex items-center gap-3 text-sm text-ink-3" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              {t("femme.billing.history.detail.receiptShare.or")}
              <span className="h-px flex-1 bg-line" />
            </div>
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 w-full sm:w-auto sm:self-start"
              disabled={receiptWhatsappSending}
              data-testid="receipt-share-send-whatsapp-button"
              onClick={() => void handleSendReceiptWhatsapp()}
            >
              {receiptWhatsappSending
                ? t("femme.billing.history.detail.receiptShare.whatsappSending")
                : t("femme.billing.history.detail.receiptShare.whatsappButton")}
            </Button>
            {receiptEmailError && (
              <Alert
                variant="destructive"
                title={t("femme.billing.errorTitle")}
                data-testid="receipt-share-email-error"
              >
                {receiptEmailError}
              </Alert>
            )}
            {receiptEmailSuccess && !receiptEmailError && (
              <Alert
                variant="success"
                title={t("femme.billing.history.detail.receiptShare.emailSuccess")}
                data-testid="receipt-share-email-success"
              >
                {t("femme.billing.history.detail.receiptShare.emailSuccess")}
              </Alert>
            )}
            {receiptWhatsappError && (
              <Alert
                variant="destructive"
                title={t("femme.billing.errorTitle")}
                data-testid="receipt-share-whatsapp-error"
              >
                {receiptWhatsappError}
              </Alert>
            )}
          </section>
        );
        const cancelAvailable =
          !!sifenSections && (sifenSections.cancelEligible || sifenSections.cancelHistoryVisible);
        const revalidateAvailable = !!sifenSections && !!invoice.sifenVerificationUrl;
        const identifyAvailable =
          !!sifenSections &&
          (!!invoice.sifenClientIdentificationEligible || sifenSections.identifyHistoryVisible);
        const sampleAvailable = sifenEnvironment === "TEST" && kudeRowShown;

        // HU-126: picking an option swaps the «Más acciones» sheet for that option's own sheet; the
        // ones that open another dialog or download a file close the sheet first.
        const pickPanel = (panel: DetailPanel) => () => setActivePanel(panel);
        const runAndClose = (action: () => void) => () => {
          setActivePanel(null);
          action();
        };
        const menuItems: MoreActionsItem[] = [];
        if (voidAvailable) {
          menuItems.push({
            id: "void",
            icon: <ActionIcon name="ban" />,
            destructive: true,
            label: t("femme.billing.history.detail.voidButton"),
            hint: t("femme.billing.history.detail.actions.voidHint"),
            testId: "invoice-menu-void",
            onSelect: pickPanel("void"),
          });
        }
        if (cancelAvailable) {
          menuItems.push({
            id: "cancel",
            icon: <ActionIcon name="ban" />,
            destructive: true,
            label: t("femme.billing.history.detail.sifen.cancelButton"),
            hint: t("femme.billing.history.detail.actions.cancelHint"),
            testId: "invoice-menu-cancel-sifen",
            onSelect: pickPanel("cancel"),
          });
        }
        if (revalidateAvailable) {
          menuItems.push({
            id: "revalidate",
            icon: <ActionIcon name="refresh" />,
            label: t("femme.billing.history.detail.sifen.revalidateButton"),
            hint: t("femme.billing.history.detail.actions.revalidateHint"),
            testId: "invoice-menu-revalidate",
            onSelect: pickPanel("revalidate"),
          });
        }
        if (identifyAvailable) {
          menuItems.push({
            id: "identify",
            icon: <ActionIcon name="user" />,
            label: t("femme.billing.history.detail.sifen.identifyClientButton"),
            hint: t("femme.billing.history.detail.actions.identifyHint"),
            testId: "invoice-menu-identify",
            onSelect: pickPanel("identify"),
          });
        }
        if (canAssignProfessionals) {
          menuItems.push({
            id: "assign",
            icon: <ActionIcon name="user" />,
            label: t("femme.billing.history.detail.assignProfessionals.button"),
            hint: t("femme.billing.history.detail.actions.assignHint"),
            testId: "invoice-assign-professionals-button",
            onSelect: runAndClose(() => {
              setAssignProfessionalsSuccess(false);
              setShowAssignProfessionals(true);
            }),
          });
        }
        if (sampleAvailable) {
          menuItems.push({
            id: "sample",
            icon: <ActionIcon name="download" />,
            label: sampleKudeDownloading
              ? t("femme.billing.history.detail.sifen.kudeSampleDownloading")
              : t("femme.billing.history.detail.sifen.kudeSampleDownloadButton"),
            testId: "sifen-kude-sample-download-button",
            hint: t("femme.billing.history.detail.actions.sampleHint"),
            hintTestId: "sifen-kude-sample-hint",
            disabled: sampleKudeDownloading,
            onSelect: runAndClose(() => void handleDownloadSampleKude()),
          });
        }
        menuItems.push({
          id: "tech",
          icon: <ActionIcon name="code" />,
          label: t("femme.billing.history.detail.technicalDetail"),
          hint: t("femme.billing.history.detail.actions.techHint"),
          testId: "invoice-menu-technical-detail",
          onSelect: pickPanel("tech"),
        });

        const grossDiscount = (l: InvoiceLine) => discountMonetaryAmount(l);
        // HU-109: the tips that count (not voided) of an issued invoice; the summary strip and the
        // «incluye … de propina» line of «Pagos» follow them, also after registering or voiding one.
        const liveTips =
          initialTips?.invoiceStatus === "ISSUED" ? initialTips.items.filter((i) => !i.voided) : [];
        const tipsTotalNow = liveTips.reduce((acc, i) => acc + Number(i.amount), 0);
        const issuanceTipsTotal = liveTips
          .filter((i) => i.source === "ISSUANCE")
          .reduce((acc, i) => acc + Number(i.amount), 0);
        // HU-120: panels rise as a sheet over the bottom of the dialog instead of opening below the buttons.
        // HU-126: the header holds the title. HU-143: the options of «Más acciones ▾» open their own sheet
        // (no list to go back to: the menu is one tap away on its button).
        const framed = (panel: DetailPanel, content: ReactNode) => (
          <InvoicePanelSheet
            key={panel}
            panel={panel}
            title={t(`femme.billing.history.detail.panels.${panel}`)}
            onClose={() => closePanel(panel)}
          >
            <InvoiceSheetBareProvider value={panel !== "tech"}>{content}</InvoiceSheetBareProvider>
          </InvoicePanelSheet>
        );
        // SIFEN invoices keep the container the SIFEN specs already use; an invoice never sent to
        // SIFEN has no SIFEN section at all.
        const wrapPanels = (children: ReactNode) =>
          sifenSections ? (
            <div className="flex flex-col gap-4" data-testid="sifen-status-section">
              {children}
            </div>
          ) : (
            <>{children}</>
          );

        return (
          <div className="flex flex-col gap-4" data-testid="invoice-detail-view">
            {/* Header: who, when and what SIFEN is doing (one soft line); then the invoice amount and its tip chip in their own band. */}
            <div className="flex flex-col gap-3">
              <div className="min-w-0">
                <div className="break-words font-heading text-lg font-extrabold text-ink">
                  {invoice.clientDisplayName || t("femme.billing.invoice.noName")}
                </div>
                <div className="text-sm text-ink-3">
                  {formatParaguayDateTime(invoice.issuedAt, dateLocale)}
                  {invoice.clientRucOverride ? ` · ${invoice.clientRucOverride}` : ""}
                </div>
                {/* HU-123: «En cola» / «Enviado a SIFEN» + a soft pill (Pendiente · Aprobado · Rechazado), all on one line. */}
                {hasInvoiceStatusLine(invoice) ? (
                  <InvoiceStatusLine invoice={invoice} />
                ) : (
                  <span className="mt-1 inline-block" data-testid="invoice-status-badge">
                    <InvoiceStatePill invoice={invoice} />
                  </span>
                )}
              </div>
              {/* HU-149: the amount never competes with the name for the line (a long name used to push it down and leave a
                  gap): it lives in a band of its own, «Factura» + amount at the left and the tip chip at the right. */}
              <div
                className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 border-t border-line pt-2.5"
                data-testid="invoice-detail-amount"
              >
                <span className="text-xs font-semibold text-ink-3">
                  {t("femme.billing.history.detail.invoiceLabel")}
                </span>
                <span className="font-heading text-2xl font-extrabold tabular-nums text-ink">
                  {formatAmountDecimal(invoice.total)}
                </span>
                {/* HU-121: the tip is not part of the invoice: a soft chip beside the amount opens who got it. */}
                <div className="ml-auto">
                  <InvoiceTipsPanel
                    variant="line"
                    invoiceId={invoice.id}
                    initialTips={initialTips}
                    served={servedProfessionals(invoice.lines)}
                    onGoToCash={onClose}
                    onChanged={onTipsChanged}
                    onTipsChange={setInitialTips}
                  />
                </div>
              </div>
            </div>
            {invoice.status === "VOIDED" && invoice.voidReason && (
              <Text variant="small" className="text-ink-3">
                {t("femme.billing.history.detail.voidReason2")}: {invoice.voidReason}
              </Text>
            )}

            {/* A rejection is the one thing that needs the user to act: it sits on top. */}
            {sifenSections?.correct}

            {/* What was charged */}
            <section className="flex flex-col gap-2">
              <Heading as="h3" className="text-base">
                {t("femme.billing.history.detail.items")}
              </Heading>
              {invoice.clientIdentityDocumentTypeOverride === "TARJETA_DIPLOMATICA" && (
                <Text
                  variant="small"
                  data-testid="invoice-detail-tax-exempt-note"
                  className="text-ink-3"
                >
                  {t("femme.billing.history.detail.taxExemptNote")}
                </Text>
              )}
              <ul className="divide-y divide-line" data-testid="invoice-detail-lines">
                {invoice.lines.map((l) => {
                  const off = grossDiscount(l);
                  return (
                    <li key={l.id} className="flex items-start justify-between gap-3 py-2">
                      <span className="min-w-0">
                        <span className="break-words">{l.description}</span>{" "}
                        <span className="text-ink-3">× {l.quantity}</span>
                        {off && (
                          <span className="block text-xs text-ink-3">
                            {t("femme.billing.history.detail.lineDiscount")}:{" "}
                            {discountTypeLabel(l.discountType ?? "", l.discountValue ?? null) === "FIXED"
                              ? t("femme.billing.history.detail.fixedAmount")
                              : discountTypeLabel(l.discountType ?? "", l.discountValue ?? null)}{" "}
                            (−{formatAmountDecimal(off)})
                          </span>
                        )}
                      </span>
                      <span className="font-semibold tabular-nums">{formatAmountDecimal(l.lineTotal)}</span>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-col items-end gap-1 border-t border-line pt-2 text-sm">
                {hasInvoiceDiscount(invoice.discountType, invoice.discountValue) && (
                  <>
                    <div className="flex gap-8">
                      <span className="text-ink-3">{t("femme.billing.history.detail.subtotal")}</span>
                      <span className="tabular-nums">{formatAmountDecimal(invoice.subtotal)}</span>
                    </div>
                    <div className="flex gap-8">
                      <span className="text-ink-3">{t("femme.billing.history.detail.discount")}</span>
                      <span className="tabular-nums">
                        {discountLabel(invoice.discountType, invoice.discountValue)}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex gap-8 font-semibold">
                  <span>{t("femme.billing.history.detail.invoiceTotal")}</span>
                  <span className="tabular-nums">{formatAmountDecimal(invoice.total)}</span>
                </div>
              </div>
            </section>

            {/* How it was paid */}
            <section className="flex flex-col gap-1">
              <Heading as="h3" className="text-base">
                {t("femme.billing.history.detail.payments")}
              </Heading>
              {invoice.payments.map((p, i) => (
                <div key={i} className="flex justify-between gap-3 text-sm">
                  <span>
                    {t(`femme.billing.invoice.paymentMethod${capitalize(p.method)}`)}
                    {p.cardBrand &&
                      ` — ${
                        p.cardBrand === "OTHER"
                          ? p.cardBrandOtherDescription
                          : t(`femme.billing.invoice.cardBrand${capitalize(p.cardBrand)}`)
                      }`}
                  </span>
                  <span className="tabular-nums">{formatAmountDecimal(p.amount)}</span>
                </div>
              ))}
              {issuanceTipsTotal > 0 && (
                <div className="-mt-0.5 text-xs text-ink-3" data-testid="invoice-payments-include-tip">
                  {t("femme.billing.invoiceTips.paymentsInclude", {
                    amount: formatAmountDecimal(issuanceTipsTotal.toFixed(2)),
                  })}
                </div>
              )}
              {/* HU-121: with a tip, «Cobrado con propina» says what the person actually handed over. */}
              {tipsTotalNow > 0 && (
                <div
                  className="mt-1 flex items-baseline justify-between gap-3 border-t border-line pt-2"
                  data-testid="invoice-collected-row"
                >
                  <span className="font-semibold">{t("femme.billing.history.detail.collectedWithTip")}</span>
                  <span className="font-heading text-xl font-extrabold tabular-nums text-ink">
                    {formatAmountDecimal((Number(invoice.total) + tipsTotalNow).toFixed(2))}
                  </span>
                </div>
              )}
            </section>

            {assignProfessionalsSuccess && (
              <Alert variant="success" data-testid="invoice-assign-professionals-success">
                {t("femme.billing.history.detail.assignProfessionals.success")}
              </Alert>
            )}

            {/* Actions: one primary, "Share" on its own, everything else behind "⋯" */}
            {(invoice.sifenSubmissionStatus === "QUEUED" ||
              invoice.sifenSubmissionStatus === "PENDING_VERIFICATION") && (
              <Text
                variant="small"
                className="text-xs text-ink-3"
                data-testid="sifen-kude-pending-validation-note"
              >
                {t("femme.billing.history.detail.sifen.kudePendingValidationNote")}
              </Text>
            )}
            {kudeError && (
              <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
                {kudeError}
              </Alert>
            )}
            {sampleKudeError && (
              <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
                {sampleKudeError}
              </Alert>
            )}
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              {kudeRowShown ? (
                <Button
                  variant="primary"
                  size="md"
                  className={`${ACTION_BUTTON} w-full`}
                  disabled={kudeDownloading}
                  data-testid="sifen-kude-download-button"
                  onClick={() => void handleDownloadKude()}
                >
                  {kudeDownloading
                    ? t("femme.billing.history.detail.sifen.kudeDownloading")
                    : t("femme.billing.history.detail.sifen.kudeDownloadButton")}
                </Button>
              ) : (
                invoice.status === "ISSUED" &&
                !sifenEnabled &&
                receiptEnabled && (
                  <ReceiptDownloadButton
                    testId="invoice-download-pdf-button"
                    className={`${ACTION_BUTTON} w-full`}
                    onDownload={(format) => handleDownloadPdf(format)}
                  />
                )
              )}
              {/* «Cerrar» on the left like every dialog, then «Compartir» and, at the far right, the «⋯»
                  menu, the same one as the ficha and the turno dialogs; all the same height. */}
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="md" className={ACTION_BUTTON} onClick={onClose}>
                  {t("femme.billing.history.detail.close")}
                </Button>
                {shareAvailable && (
                  <Button
                    variant="outline"
                    size="md"
                    className={ACTION_BUTTON}
                    aria-expanded={activePanel === "share"}
                    data-testid="invoice-share-button"
                    onClick={() => togglePanel("share")}
                  >
                    {t("femme.billing.history.detail.share")}
                  </Button>
                )}
                <span className="flex-1" aria-hidden="true" />
                <MoreActionsMenu
                  label={t("femme.billing.history.detail.moreActions")}
                  items={menuItems}
                  open={menuOpen}
                  onOpenChange={setMenuOpen}
                  triggerTestId="invoice-more-actions-button"
                  menuTestId="invoice-more-actions-menu"
                  menuWidth={320}
                  menuAlign="end"
                />
              </div>
            </div>

            {/* Panels (the container keeps the testid the SIFEN specs already use) */}
            {wrapPanels(
              <>
            {activePanel === "share" &&
              shareAvailable &&
              framed("share", sifenSections?.kudeEligible ? sifenSections.email : receiptSharePanel)}

            {activePanel === "void" &&
              voidAvailable &&
              framed(
                "void",
              <form className="flex flex-col gap-3" onSubmit={(e) => void handleVoid(e)} noValidate>
                <Heading as="h3" className="sr-only">
                  {t("femme.billing.history.detail.voidTitle")}
                </Heading>
                <div>
                  <Label htmlFor="void-reason">{t("femme.billing.history.detail.voidReason")}</Label>
                  <Textarea
                    id="void-reason"
                    value={voidReason}
                    onChange={(e) => {
                      setVoidReason(e.target.value);
                      setVoidReasonError(null);
                    }}
                    placeholder={t("femme.billing.history.detail.voidReasonPlaceholder")}
                    rows={2}
                    aria-invalid={!!voidReasonError}
                    aria-describedby={voidReasonError ? "void-reason-err" : undefined}
                    className="mt-1 w-full"
                  />
                  <FieldValidationError id="void-reason-err">{voidReasonError}</FieldValidationError>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" size="sm" onClick={() => closePanel("void")}>
                    {t("femme.billing.history.detail.voidCancel")}
                  </Button>
                  <Button type="submit" variant="danger" size="sm" disabled={voiding}>
                    {voiding
                      ? t("femme.billing.history.detail.voiding")
                      : t("femme.billing.history.detail.voidConfirm")}
                  </Button>
                </div>
              </form>,
              )}

            {activePanel === "revalidate" && revalidateAvailable && framed("revalidate", sifenSections?.revalidate)}
            {activePanel === "cancel" && cancelAvailable && framed("cancel", sifenSections?.cancel)}
            {activePanel === "identify" && identifyAvailable && framed("identify", sifenSections?.identify)}

            {activePanel === "tech" &&
              framed(
                "tech",
              <div className="flex flex-col gap-4" data-testid="invoice-detail-technical">
                <SifenSection
                  data-testid="invoice-technical-base"
                  title={t("femme.billing.history.detail.technicalDetail")}
                >
                  <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-medium text-ink-3">
                        {t("femme.billing.history.detail.fiscalStamp")}
                      </dt>
                      <dd>{invoice.fiscalStampNumber}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-ink-3">
                        {t("femme.billing.history.detail.issuedAt")}
                      </dt>
                      <dd>{formatParaguayDateTime(invoice.issuedAt, dateLocale)}</dd>
                    </div>
                  </dl>
                </SifenSection>
                {sifenSections?.status}
                {sifenSections?.document}
              </div>,
              )}
              </>,
            )}
          </div>
        );
      })()
    : null;

  return (
    <>
    <Modal
      open
      onClose={onClose}
      title={
        invoice ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {t("femme.billing.history.detail.title", {
              number: invoice.invoiceNumberFormatted,
            })}
            {/* Without SIFEN the comprobante is the NON-fiscal receipt: say so right beside its number. */}
            {invoice.status === "ISSUED" && !sifenEnabled && receiptEnabled && (
              <span
                data-testid="invoice-non-fiscal-badge"
                className="rounded-full border border-warning/40 bg-warning-lt px-2.5 py-0.5 text-[11px] font-extrabold text-warning"
              >
                {t("femme.billing.receipt.nonFiscalBadge")}
              </span>
            )}
          </span>
        ) : (
          t("femme.billing.history.detail.loading")
        )
      }
    >
      <div className="flex flex-col gap-4">
        {loading && <InvoiceDetailSkeleton label={t("femme.billing.history.detail.loading")} />}
        {loadError && (
          <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
            {loadError}
          </Alert>
        )}
        {voidError && (
          <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
            {voidError}
          </Alert>
        )}
        {voidSuccess && (
          <Alert variant="success" title={t("femme.billing.history.detail.voidSuccess")}>
            {t("femme.billing.history.detail.voidSuccess")}
          </Alert>
        )}
        {pdfError && (
          <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
            {pdfError}
          </Alert>
        )}
        {invoice && detailBody}
      </div>
    </Modal>
    {showAssignProfessionals && invoice && (
      <AssignInvoiceProfessionalsDialog
        invoiceId={invoice.id}
        lines={invoice.lines}
        onClose={() => setShowAssignProfessionals(false)}
        onAssigned={() => {
          setShowAssignProfessionals(false);
          setAssignProfessionalsSuccess(true);
          refreshInvoiceSilently();
        }}
      />
    )}
    {showSifenHistory && (
      <Modal
        open
        onClose={() => setShowSifenHistory(false)}
        title={t("femme.billing.history.detail.sifen.historyTitle")}
      >
        <div className="flex flex-col gap-3" data-testid="sifen-history-list">
          {sifenHistoryLoading && (
            <div className="flex items-center gap-2">
              <Spinner size="sm" />
              <Text>{t("femme.billing.history.detail.sifen.historyLoading")}</Text>
            </div>
          )}
          {sifenHistoryError && (
            <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
              {sifenHistoryError}
            </Alert>
          )}
          {!sifenHistoryLoading && !sifenHistoryError && sifenHistory?.length === 0 && (
            <Text variant="muted">{t("femme.billing.history.detail.sifen.historyEmpty")}</Text>
          )}
          {!sifenHistoryLoading &&
            sifenHistory?.map((entry, idx) => (
              <div
                key={idx}
                className="rounded border border-[rgb(var(--color-border))] p-2"
                data-testid="sifen-history-entry"
              >
                <Text variant="small" className="font-medium">
                  {formatParaguayDateTime(entry.occurredAt, dateLocale)} ·{" "}
                  {t(`femme.billing.history.detail.sifen.historyEventType.${entry.eventType}`)}
                </Text>
                {entry.message && (
                  <Text variant="small" className="text-[rgb(var(--color-muted-foreground))]">
                    {entry.message}
                  </Text>
                )}
              </div>
            ))}
        </div>
      </Modal>
    )}
    </>
  );
}
