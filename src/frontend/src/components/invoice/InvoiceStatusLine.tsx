import { useTranslation } from "react-i18next";
import { StatusPill, type StatusTone } from "../StatusPill";
import { deriveInvoiceState } from "../InvoiceStatePill";

type InvoiceLike = { status: string; sifenSubmissionStatus?: string | null };

/**
 * HU-121 / HU-123: what SIFEN is doing with the invoice, said once and softly, on ONE line under the
 * date: a short text («qué pasó») followed by a soft pill («cómo está»). The text says whether the
 * invoice already left — «En cola» (signed, not transmitted yet) or «Enviado a SIFEN» — and the pill
 * says how it stands: «Pendiente» while SIFEN has not answered, «Aprobado» or «Rechazado» once it
 * did. Nothing spins: «Enviando…» with a turning icon was wrong for an invoice that had already left.
 * It only exists for invoices that went to SIFEN (voided ones and the ones that never went keep the
 * plain pill).
 */
export function hasInvoiceStatusLine(invoice: InvoiceLike): boolean {
  const state = deriveInvoiceState(invoice);
  if (state === "voided") return false;
  if (state === "processing" || state === "attention") return true;
  return !!invoice.sifenSubmissionStatus;
}

const PILL = {
  processing: { tone: "warning", key: "pending" },
  issued: { tone: "success", key: "approved" },
  attention: { tone: "danger", key: "rejected" },
} as const satisfies Record<string, { tone: StatusTone; key: string }>;

export function InvoiceStatusLine({ invoice }: { invoice: InvoiceLike }) {
  const { t } = useTranslation();
  if (!hasInvoiceStatusLine(invoice)) return null;
  const state = deriveInvoiceState(invoice) as keyof typeof PILL;
  const queued = invoice.sifenSubmissionStatus === "QUEUED";
  const pill = PILL[state];
  return (
    <div
      role="status"
      data-testid="invoice-status-line"
      data-invoice-state={state}
      data-sifen-stage={queued ? "queued" : "sent"}
      className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2"
    >
      <span data-testid="invoice-status-line-text">
        {t(`femme.billing.history.detail.statusLine.${queued ? "queued" : "sent"}`)}
      </span>
      <StatusPill tone={pill.tone} data-testid="invoice-status-line-pill">
        {t(`femme.billing.history.detail.statusLine.${pill.key}`)}
      </StatusPill>
    </div>
  );
}
