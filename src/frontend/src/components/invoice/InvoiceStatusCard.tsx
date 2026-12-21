import { useTranslation } from "react-i18next";
import { deriveInvoiceState } from "../InvoiceStatePill";

type InvoiceLike = { status: string; sifenSubmissionStatus?: string | null };

/**
 * HU-120: «En proceso» and «Enviando a SIFEN» used to be said twice in the invoice detail (a pill
 * up top and a blue box further down). One status card says both and, once SIFEN answers, turns
 * green with «Aprobada». It only exists while SIFEN is working or has approved the invoice; every
 * other state (voided, needs attention, an invoice that never went to SIFEN) keeps the plain pill.
 */
export function hasInvoiceStatusCard(invoice: InvoiceLike): boolean {
  const state = deriveInvoiceState(invoice);
  return state === "processing" || (state === "issued" && !!invoice.sifenSubmissionStatus);
}

export function InvoiceStatusCard({ invoice }: { invoice: InvoiceLike }) {
  const { t } = useTranslation();
  if (!hasInvoiceStatusCard(invoice)) return null;
  const state = deriveInvoiceState(invoice);
  const processing = state === "processing";
  return (
    <div
      role="status"
      data-testid="invoice-status-card"
      data-invoice-state={state}
      className={`flex items-center gap-3 rounded-2xl px-3.5 py-2.5 ${
        processing ? "bg-warning-lt" : "bg-success-lt"
      }`}
    >
      <span
        aria-hidden
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface ${
          processing ? "text-warning" : "text-success"
        }`}
      >
        {processing ? (
          <svg
            viewBox="0 0 24 24"
            width="17"
            height="17"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="motion-safe:animate-spin"
          >
            <path d="M21 12a9 9 0 11-6.2-8.55" />
            <path d="M21 4v5h-5" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            width="17"
            height="17"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 13l4 4L19 7" />
          </svg>
        )}
      </span>
      <div className="min-w-0">
        <div
          data-testid="invoice-status-card-title"
          className={`text-sm font-extrabold leading-tight ${processing ? "text-warning" : "text-success"}`}
        >
          {t(`femme.billing.state.${state}`)}
        </div>
        <div
          data-testid={processing ? "invoice-detail-processing-note" : "invoice-status-card-note"}
          className="mt-0.5 text-xs leading-snug text-ink-2"
        >
          {processing
            ? t("femme.billing.history.detail.processingNote")
            : t("femme.billing.history.detail.approvedNote")}
        </div>
      </div>
    </div>
  );
}
