import { useTranslation } from "react-i18next";
import { deriveInvoiceState } from "../InvoiceStatePill";

type InvoiceLike = { status: string; sifenSubmissionStatus?: string | null };

/**
 * HU-121: what SIFEN is doing with the invoice, said once and softly — one line of text under the
 * date, no box. While SIFEN works it is a gray «Enviando a SIFEN…» with a small spinner; once SIFEN
 * answers it turns into a green «Aprobado por SIFEN» or a red «Requiere atención». It only exists
 * for invoices that went to SIFEN (voided ones and the ones that never went keep the plain pill).
 */
export function hasInvoiceStatusLine(invoice: InvoiceLike): boolean {
  const state = deriveInvoiceState(invoice);
  if (state === "voided") return false;
  if (state === "processing" || state === "attention") return true;
  return !!invoice.sifenSubmissionStatus;
}

const TEXT_TONE = { processing: "text-ink-2", issued: "text-success", attention: "text-danger" } as const;

export function InvoiceStatusLine({ invoice }: { invoice: InvoiceLike }) {
  const { t } = useTranslation();
  if (!hasInvoiceStatusLine(invoice)) return null;
  const state = deriveInvoiceState(invoice) as "processing" | "issued" | "attention";
  return (
    <div
      role="status"
      data-testid="invoice-status-line"
      data-invoice-state={state}
      className={`mt-1 flex items-center gap-1.5 text-sm font-semibold ${TEXT_TONE[state]}`}
    >
      <span aria-hidden className="flex h-4 w-4 shrink-0 items-center justify-center">
        {state === "processing" ? (
          <svg
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="motion-safe:animate-spin"
          >
            <path d="M21 12a9 9 0 11-6.2-8.55" />
            <path d="M21 4v5h-5" />
          </svg>
        ) : state === "issued" ? (
          <svg
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 13l4 4L19 7" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v5M12 16.5v.01" />
          </svg>
        )}
      </span>
      <span data-testid="invoice-status-line-text">{t(`femme.billing.history.detail.statusLine.${state}`)}</span>
    </div>
  );
}
