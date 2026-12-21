import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card, Text } from "@design-system";
import type { CashSession, CashSessionDetail } from "../../api/cashSessions";
import { CashSessionInvoicesButton } from "../../components/CashSessionInvoicesModal";
import { CashSessionSummaryCard } from "../../components/CashSessionSummaryCard";
import { Disclosure, Row } from "../../components/CashDisclosure";
import {
  CashLateTipRow,
  CashMovementRow,
  lateTipsMethodsNote,
  mergeCashEntries,
} from "../../components/CashMovementRow";
import { useDateLocale } from "../../i18n/dateLocale";
import { formatGuaraniesGs, formatSignedGs } from "../../lib/formatMoney";
import { formatParaguayDateTime } from "../../lib/paraguayDateTime";
import { capitalize } from "./billingShared";


/**
 * Open cash register, minimalist: one number (the cash that should be in the drawer), a one-line
 * summary of the day, and everything else folded.
 */
export function CashPanelSummary({
  session,
  detail,
}: {
  session: CashSession;
  detail: CashSessionDetail | null;
}) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const [open, setOpen] = useState<"methods" | "movements" | "opening" | null>(null);
  const toggle = (k: "methods" | "movements" | "opening") => setOpen((o) => (o === k ? null : k));
  const movements = detail?.movements ?? [];
  const lateTips = detail?.lateTips ?? [];
  const entries = mergeCashEntries(movements, lateTips);
  const lateTipsNote = lateTipsMethodsNote(lateTips, t);
  const methods = detail?.paymentSummary ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-success">
        <span aria-hidden className="h-2 w-2 rounded-full bg-success" />
        {t("femme.billing.cash.openSince", { when: formatParaguayDateTime(session.openedAt, dateLocale) })}
      </div>

      {detail && (
        <div className="flex flex-col gap-0.5">
          <span className="text-sm text-ink-3">{t("femme.billing.cash.expectedLabel")}</span>
          <span
            className={`font-heading text-4xl font-extrabold tabular-nums ${Number(detail.expectedCashAmount) < 0 ? "text-danger" : "text-ink"}`}
            data-testid="cash-summary-expected-cash"
          >
            {formatSignedGs(detail.expectedCashAmount)}
          </span>
          <span className="text-sm tabular-nums text-ink-3" data-testid="cash-panel-day-line">
            {t("femme.billing.cash.invoicedLine", {
              count: detail.invoiceCount,
              amount: formatGuaraniesGs(detail.totalInvoiced),
            })}
          </span>
        </div>
      )}

      {detail && <CashSessionInvoicesButton detail={detail} />}

      <div>
        <Disclosure
          id="methods"
          label={t("femme.billing.cash.methods")}
          open={open === "methods"}
          onToggle={() => toggle("methods")}
        >
          {methods.length === 0 ? (
            <Text variant="muted">{t("femme.billing.cash.noPayments")}</Text>
          ) : (
            methods.map((m, i) => (
              <Row
                key={i}
                label={t(`femme.billing.invoice.paymentMethod${capitalize(m.method)}`)}
                value={formatGuaraniesGs(m.total)}
              />
            ))
          )}
          {lateTipsNote ? (
            <Text variant="small" className="text-ink-3" data-testid="cash-late-tips-note">
              {lateTipsNote}
            </Text>
          ) : null}
        </Disclosure>
        <Disclosure
          id="movements"
          label={t("femme.billing.movements.title")}
          count={entries.length}
          open={open === "movements"}
          onToggle={() => toggle("movements")}
        >
          {entries.length === 0 ? (
            <Text variant="muted">{t("femme.billing.movements.emptyToday")}</Text>
          ) : (
            entries.map((e) =>
              e.kind === "movement" ? (
                <CashMovementRow key={e.key} movement={e.movement} />
              ) : (
                <CashLateTipRow key={e.key} tip={e.tip} />
              ),
            )
          )}
        </Disclosure>
        <Disclosure
          id="opening"
          label={t("femme.billing.cash.openingData")}
          open={open === "opening"}
          onToggle={() => toggle("opening")}
        >
          <Row label={t("femme.billing.session.metricOpenedBy")} value={session.openedByEmail} />
          <Row
            label={t("femme.billing.session.metricOpeningAmount")}
            value={formatGuaraniesGs(session.openingCashAmount)}
          />
        </Disclosure>
      </div>
    </div>
  );
}

/** Difference between counted and expected cash, as a short plain-language verdict. */
export function cashVerdict(
  t: (k: string, o?: Record<string, unknown>) => string,
  diff: number,
): { text: string; balanced: boolean } {
  if (diff === 0) return { text: t("femme.billing.cash.balanced"), balanced: true };
  const amount = formatGuaraniesGs(Math.abs(diff));
  return {
    text:
      diff > 0
        ? t("femme.billing.cash.surplusAmount", { amount })
        : t("femme.billing.cash.shortageAmount", { amount }),
    balanced: false,
  };
}

/**
 * Summary shown after closing the register: the verdict first, the numbers one tap away.
 * Replaces the old full-page block of metrics.
 */
export function CashClosedSummary({
  detail,
  onDismiss,
}: {
  detail: CashSessionDetail;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const [open, setOpen] = useState(false);
  const diff = detail.cashDifference !== null ? parseFloat(detail.cashDifference) : 0;
  const verdict = cashVerdict(t as never, diff);

  return (
    <Card className="flex flex-col gap-3 p-4 sm:p-6" data-testid="billing-close-result">
      <div className="flex items-center gap-4">
        <span
          aria-hidden
          className={`flex size-12 shrink-0 items-center justify-center rounded-full text-xl font-extrabold ${
            verdict.balanced ? "bg-success-lt text-success" : "bg-warning-lt text-warning"
          }`}
        >
          {verdict.balanced ? "✓" : "!"}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-[22px] font-extrabold leading-tight text-ink">
            {t("femme.billing.cash.closedNotice")}
          </h2>
          <p className="text-sm text-ink-3">
            {detail.closedAt ? formatParaguayDateTime(detail.closedAt, dateLocale) : ""}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 min-w-11 px-0"
          aria-label={t("femme.billing.cash.dismiss")}
          data-testid="billing-close-result-dismiss"
          onClick={onDismiss}
        >
          ✕
        </Button>
      </div>
      <div>
        <div
          className={`font-heading text-xl font-extrabold ${verdict.balanced ? "text-ink" : "text-warning"}`}
          data-testid="billing-close-verdict"
        >
          {verdict.text}
        </div>
        <div className="text-sm tabular-nums text-ink-3">
          {t("femme.billing.cash.closedInvoicedLine", {
            count: detail.invoiceCount,
            amount: formatGuaraniesGs(detail.totalInvoiced),
          })}
        </div>
      </div>
      <div className="border-t border-line">
        <button
          type="button"
          aria-expanded={open}
          data-testid="billing-close-result-toggle"
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-12 w-full items-center justify-between text-left font-bold text-ink"
        >
          {t("femme.billing.cash.viewDetail")}
          <span aria-hidden className={`text-ink-3 transition-transform ${open ? "rotate-180" : ""}`}>
            ⌄
          </span>
        </button>
        {open ? (
          <div className="flex flex-col gap-3 pb-2" data-testid="billing-close-result-detail">
            <div className="text-sm text-ink-3">
              {t("femme.billing.close.closedBy")}: {detail.closedByEmail}
            </div>
            <CashSessionSummaryCard detail={detail} hideHero />
          </div>
        ) : null}
      </div>
    </Card>
  );
}
