import { useTranslation } from "react-i18next";
import { formatAmountDecimal } from "../../lib/formatMoney";

/**
 * HU-109: the whole charge at a glance, right under the invoice header — «Comprobante 90.000 ·
 * + Propina 10.000 · = Cobrado 100.000». Only shown once a tip exists, so an invoice without tips
 * keeps the header it always had. Amounts are plain numbers (the tips are never part of the fiscal
 * total).
 */
export function InvoiceTipsStrip({ invoiceTotal, tipsTotal }: { invoiceTotal: number; tipsTotal: number }) {
  const { t } = useTranslation();
  const money = (n: number) => formatAmountDecimal(n.toFixed(2));
  const cell = "flex min-w-0 flex-1 flex-col gap-0.5 px-2.5 py-2.5 sm:px-4";
  const label = "truncate text-xs font-extrabold sm:uppercase sm:tracking-wide";
  const value = "truncate font-heading text-base font-extrabold tabular-nums sm:text-xl";
  return (
    <div
      role="group"
      aria-label={t("femme.billing.invoiceTips.stripAria")}
      data-testid="invoice-tips-strip"
      className="flex overflow-hidden rounded-2xl border-[1.5px] border-line"
    >
      <div className={`${cell} bg-surface text-ink`} data-testid="invoice-tips-strip-invoice">
        <span className={`${label} text-ink-3`}>{t("femme.billing.invoiceTips.stripInvoice")}</span>
        <span className={value}>{money(invoiceTotal)}</span>
      </div>
      <div className={`${cell} bg-primary-lt text-primary-dk`} data-testid="invoice-tips-strip-tip">
        <span className={label}>{t("femme.billing.invoiceTips.stripTip")}</span>
        <span className={value}>{money(tipsTotal)}</span>
      </div>
      <div className={`${cell} bg-primary text-primary-fg`} data-testid="invoice-tips-strip-total">
        <span className={`${label} opacity-80`}>{t("femme.billing.invoiceTips.stripTotal")}</span>
        <span className={value}>{money(invoiceTotal + tipsTotal)}</span>
      </div>
    </div>
  );
}
