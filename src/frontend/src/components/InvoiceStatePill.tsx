import { useTranslation } from "react-i18next";
import { StatusPill, type StatusTone } from "./StatusPill";

export type InvoiceState = "issued" | "processing" | "attention" | "voided";

/**
 * Billing redesign: the lists show one plain-language state per invoice instead of the raw
 * invoice status plus the raw SIFEN status. The technical detail stays in the invoice dialog.
 */
export function deriveInvoiceState(inv: {
  status: string;
  sifenSubmissionStatus?: string | null;
}): InvoiceState {
  const sifen = inv.sifenSubmissionStatus;
  if (inv.status === "VOIDED" || sifen === "CANCELLED") return "voided";
  if (sifen === "REJECTED") return "attention";
  if (!sifen || sifen === "APPROVED" || sifen === "APPROVED_WITH_OBSERVATION") return "issued";
  return "processing";
}

const TONE: Record<InvoiceState, StatusTone> = {
  issued: "success",
  processing: "warning",
  attention: "danger",
  voided: "neutral",
};

export function InvoiceStatePill({
  invoice,
  className,
}: {
  invoice: { status: string; sifenSubmissionStatus?: string | null };
  className?: string;
}) {
  const { t } = useTranslation();
  const state = deriveInvoiceState(invoice);
  return (
    <StatusPill tone={TONE[state]} className={className} data-invoice-state={state}>
      {t(`femme.billing.state.${state}`)}
    </StatusPill>
  );
}
