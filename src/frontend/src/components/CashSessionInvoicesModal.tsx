import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStableMinHeight } from "../hooks/useStableMinHeight";
import { Alert, Button, Input, Modal, Spinner, Text } from "@design-system";
import { ACTION_BUTTON } from "./actionButtons";
import { StatusPill } from "./StatusPill";
import { translateApiError } from "../api/parseApiErrorMessage";
import {
  getSessionInvoices,
  type CashSessionDetail,
  type CashSessionInvoiceRow,
  type CashSessionInvoices,
} from "../api/cashSessions";
import { useDateLocale } from "../i18n/dateLocale";
import { formatAmountDecimal, formatGuaraniesGs } from "../lib/formatMoney";
import { formatParaguayDateTime } from "../lib/paraguayDateTime";
import { capitalize } from "../pages/billing/billingShared";

type FilterKey = "all" | "cash" | "card" | "other" | "withTip";

const PAGE_SIZE = 20;
const CARD_METHODS = ["DEBIT_CARD", "CREDIT_CARD"];
const OTHER_METHODS = ["TRANSFER", "OTHER"];
/** Same column track on the header, the rows and the totals so they line up on wide screens. */
const GRID = "md:grid md:grid-cols-[96px_132px_minmax(0,1fr)_150px_104px_176px_104px] md:items-center md:gap-3";

const num = (v: string | number | null | undefined) => Number(v ?? 0);

function usesMethod(row: CashSessionInvoiceRow, methods: string[]): boolean {
  return row.payments.some((p) => methods.includes(p.method));
}

function matches(row: CashSessionInvoiceRow, filter: FilterKey): boolean {
  switch (filter) {
    case "cash":
      return usesMethod(row, ["CASH"]);
    case "card":
      return usesMethod(row, CARD_METHODS);
    case "other":
      return usesMethod(row, OTHER_METHODS);
    case "withTip":
      return num(row.issuanceTip) > 0 || num(row.lateTip) > 0;
    default:
      return true;
  }
}

function SummaryTile({
  testId,
  label,
  value,
  hint,
  primary = false,
}: {
  testId: string;
  label: string;
  value: string;
  hint: string;
  primary?: boolean;
}) {
  return (
    <div
      data-testid={testId}
      className={`flex min-w-0 flex-col gap-1 rounded-card border p-4 ${
        primary ? "border-primary bg-primary-lt" : "border-line bg-surface"
      }`}
    >
      <span className="text-sm font-bold text-ink-3">{label}</span>
      <b className={`font-heading font-extrabold tabular-nums text-ink ${primary ? "text-2xl" : "text-xl"}`}>
        {value}
      </b>
      <span className="text-xs leading-snug text-ink-3">{hint}</span>
    </div>
  );
}

/**
 * HU-115 · «Detalle de la caja»: every invoice that entered one register with the tip that came with
 * it (or the one left afterwards) and the payment method, so the figures of the register can be
 * checked line by line. Filters and search work on the loaded rows; the totals row matches the
 * register's own summary.
 */
export function CashSessionInvoicesModal({
  detail,
  onClose,
}: {
  detail: CashSessionDetail;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const [data, setData] = useState<CashSessionInvoices | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");
  // HU-150: the list never gets shorter than it has been, so the (centered) dialog does not move when a filter leaves fewer rows.
  const listBox = useStableMinHeight<HTMLDivElement>();
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    getSessionInvoices(detail.id)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(translateApiError(err, t, "femme.billing.cashDetail.loadError"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detail.id, t]);

  const rows = data?.rows ?? [];
  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = { all: 0, cash: 0, card: 0, other: 0, withTip: 0 };
    for (const r of rows) {
      (Object.keys(c) as FilterKey[]).forEach((k) => {
        if (matches(r, k)) c[k] += 1;
      });
    }
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (!matches(r, filter)) return false;
      if (!q) return true;
      return (
        r.invoiceNumberFormatted.includes(q) ||
        String(Number(r.invoiceNumberFormatted)).includes(q) ||
        (r.clientDisplayName ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, filter, query]);

  useEffect(() => setVisible(PAGE_SIZE), [filter, query]);

  const methodTotal = (methods: string[]) =>
    (detail.paymentSummary ?? []).filter((m) => methods.includes(m.method)).reduce((a, m) => a + num(m.total), 0);
  const cashCollected = methodTotal(["CASH"]);
  const otherCollected = (detail.paymentSummary ?? []).reduce((a, m) => a + num(m.total), 0) - cashCollected;
  const methodLabel = (m: string) => t(`femme.billing.invoice.paymentMethod${capitalize(m)}`);

  const filterKeys: FilterKey[] = ["all", "cash", "card", "other", "withTip"].filter(
    (k) => k === "all" || k === "withTip" || counts[k as FilterKey] > 0,
  ) as FilterKey[];

  const shown = filtered.slice(0, visible);

  return (
    <Modal
      open
      onClose={onClose}
      title={t("femme.billing.cashDetail.title")}
      description={t("femme.billing.cashDetail.subtitle", {
        date: formatParaguayDateTime(detail.openedAt, dateLocale),
        count: data?.invoiceCount ?? detail.invoiceCount,
      })}
      className="max-w-6xl"
      footer={
        <Button variant="secondary" className={ACTION_BUTTON} onClick={onClose}>
          {t("femme.billing.movements.form.closeButton")}
        </Button>
      }
    >
      <div className="flex flex-col gap-4" data-testid="cash-detail-modal">
        {loading && (
          <div className="flex items-center gap-2" data-testid="cash-detail-loading">
            <Spinner size="sm" />
            <Text>{t("femme.billing.cashDetail.loading")}</Text>
          </div>
        )}
        {loadError && (
          <Alert variant="destructive" title={t("femme.billing.errorTitle")}>
            {loadError}
          </Alert>
        )}
        {data && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <SummaryTile
                primary
                testId="cash-detail-card-expected"
                label={t("femme.billing.cashDetail.cards.expectedCash")}
                value={formatGuaraniesGs(detail.expectedCashAmount)}
                hint={t("femme.billing.cashDetail.cards.expectedCashHint", {
                  opening: formatAmountDecimal(detail.openingCashAmount),
                })}
              />
              <SummaryTile
                testId="cash-detail-card-cash"
                label={t("femme.billing.cashDetail.cards.collectedCash")}
                value={formatGuaraniesGs(cashCollected)}
                hint={t("femme.billing.cashDetail.cards.collectedCashHint")}
              />
              <SummaryTile
                testId="cash-detail-card-other"
                label={t("femme.billing.cashDetail.cards.collectedOther")}
                value={formatGuaraniesGs(otherCollected)}
                hint={t("femme.billing.cashDetail.cards.collectedOtherHint")}
              />
              <SummaryTile
                testId="cash-detail-card-tips"
                label={t("femme.billing.cashDetail.cards.tips")}
                value={formatGuaraniesGs(num(data.totalIssuanceTips) + num(data.totalLateTips))}
                hint={t("femme.billing.cashDetail.cards.tipsHint", {
                  issuance: formatAmountDecimal(data.totalIssuanceTips),
                  late: formatAmountDecimal(data.totalLateTips),
                })}
              />
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="group"
                aria-label={t("femme.billing.cashDetail.filters.label")}
                className="flex flex-wrap gap-2"
              >
                {filterKeys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={filter === k}
                    data-testid={`cash-detail-filter-${k}`}
                    onClick={() => setFilter(k)}
                    className={`inline-flex min-h-11 items-center gap-2.5 rounded-full border px-4 text-sm font-extrabold transition-colors ${
                      filter === k
                        ? "border-primary bg-primary-lt text-primary"
                        : "border-line bg-surface text-ink hover:bg-line/40"
                    }`}
                  >
                    {t(`femme.billing.cashDetail.filters.${k}`)}
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[13px] ${
                        filter === k ? "bg-primary text-surface" : "bg-line text-ink-3"
                      }`}
                    >
                      {counts[k]}
                    </span>
                  </button>
                ))}
              </div>
              <form role="search" onSubmit={(e) => e.preventDefault()} className="w-full sm:w-72">
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("femme.billing.cashDetail.search.placeholder")}
                  aria-label={t("femme.billing.cashDetail.search.label")}
                  data-testid="cash-detail-search"
                />
              </form>
            </div>

            {rows.length === 0 ? (
              <Text variant="muted" data-testid="cash-detail-empty">
                {t("femme.billing.cashDetail.empty")}
              </Text>
            ) : (
              <div ref={listBox} className="flex flex-col overflow-hidden rounded-card border border-line">
                <div
                  className={`hidden bg-line/40 px-4 py-3 text-xs font-extrabold uppercase tracking-wide text-ink-3 ${GRID}`}
                >
                  <span>{t("femme.billing.cashDetail.columns.number")}</span>
                  <span>{t("femme.billing.cashDetail.columns.date")}</span>
                  <span>{t("femme.billing.cashDetail.columns.client")}</span>
                  <span>{t("femme.billing.cashDetail.columns.method")}</span>
                  <span className="text-right">{t("femme.billing.cashDetail.columns.billed")}</span>
                  <span className="text-right">{t("femme.billing.cashDetail.columns.tip")}</span>
                  <span className="text-right">{t("femme.billing.cashDetail.columns.collected")}</span>
                </div>
                {shown.length === 0 ? (
                  <p className="flex-1 px-4 py-6 text-sm text-ink-3" data-testid="cash-detail-empty-filtered">
                    {t("femme.billing.cashDetail.emptyFiltered")}
                  </p>
                ) : (
                  <ul className="flex-1">
                    {shown.map((r) => (
                      <li
                        key={`${r.invoiceId}-${r.tipOnly ? "tip" : "inv"}`}
                        data-testid="cash-detail-row"
                        data-invoice-id={r.invoiceId}
                        data-tip-only={r.tipOnly ? "true" : "false"}
                        className={`flex flex-col gap-1.5 border-t border-line px-4 py-3 text-sm first:border-t-0 ${GRID}`}
                      >
                        <span className="font-mono text-ink-3" data-testid="cash-detail-row-number">
                          {r.invoiceNumberFormatted}
                        </span>
                        <span className="text-ink-3">
                          {r.issuedAt ? formatParaguayDateTime(r.issuedAt, dateLocale) : "—"}
                        </span>
                        <span className="min-w-0 font-bold text-ink">
                          <span className="block truncate">{r.clientDisplayName ?? "—"}</span>
                          {r.tipOnly && (
                            <span className="text-xs font-semibold text-ink-3" data-testid="cash-detail-row-tip-only">
                              {t("femme.billing.cashDetail.tipOnlyBadge")}
                            </span>
                          )}
                        </span>
                        <span className="text-ink-3" data-testid="cash-detail-row-methods">
                          {r.payments.map((p) => methodLabel(p.method)).join(" + ")}
                        </span>
                        <span className="tabular-nums text-ink md:text-right">
                          {r.tipOnly ? "—" : formatAmountDecimal(r.total)}
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5 md:flex-col md:items-end">
                          {num(r.issuanceTip) > 0 && (
                            <StatusPill tone="success" data-testid="cash-detail-row-tip-issuance">
                              {t("femme.billing.cashDetail.tipWithInvoice", {
                                amount: formatAmountDecimal(r.issuanceTip),
                              })}
                            </StatusPill>
                          )}
                          {num(r.lateTip) > 0 && (
                            <StatusPill tone="warning" data-testid="cash-detail-row-tip-late">
                              {t("femme.billing.cashDetail.tipLate", { amount: formatAmountDecimal(r.lateTip) })}
                            </StatusPill>
                          )}
                          {num(r.issuanceTip) === 0 && num(r.lateTip) === 0 && (
                            <span className="text-ink-3" aria-label={t("femme.billing.cashDetail.noTip")}>
                              —
                            </span>
                          )}
                        </span>
                        <span
                          className="font-extrabold tabular-nums text-ink md:text-right"
                          data-testid="cash-detail-row-collected"
                        >
                          {formatAmountDecimal(r.collected)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {filtered.length > visible && (
                  <button
                    type="button"
                    data-testid="cash-detail-show-more"
                    onClick={() => setVisible((v) => v + PAGE_SIZE)}
                    className="min-h-11 w-full border-t border-line px-4 text-sm font-extrabold text-primary underline"
                  >
                    {t("femme.billing.cashDetail.showMore", { count: filtered.length - visible })}
                  </button>
                )}
                <div
                  data-testid="cash-detail-total"
                  className={`flex flex-col gap-1 border-t border-line bg-line/40 px-4 py-3 text-sm font-extrabold text-ink ${GRID}`}
                >
                  <span className="md:col-span-4">
                    {t("femme.billing.cashDetail.total", { count: data.invoiceCount })}
                  </span>
                  <span className="tabular-nums md:text-right" data-testid="cash-detail-total-billed">
                    {formatAmountDecimal(data.totalInvoiced)}
                  </span>
                  <span className="tabular-nums md:text-right" data-testid="cash-detail-total-tips">
                    {formatAmountDecimal(num(data.totalIssuanceTips) + num(data.totalLateTips))}
                  </span>
                  <span className="tabular-nums md:text-right" data-testid="cash-detail-total-collected">
                    {formatAmountDecimal(data.totalCollected)}
                  </span>
                </div>
              </div>
            )}
            <Text variant="small" className="text-ink-3">
              {t("femme.billing.cashDetail.footnote")}
            </Text>
          </>
        )}
      </div>
    </Modal>
  );
}

/** «Ver detalle de la caja»: the entry point shared by the open register panel and the summary card. */
export function CashSessionInvoicesButton({ detail }: { detail: CashSessionDetail }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        className={`${ACTION_BUTTON} w-full`}
        data-testid="cash-open-detail"
        onClick={() => setOpen(true)}
      >
        {t("femme.billing.cashDetail.openButton")}
      </Button>
      {open && <CashSessionInvoicesModal detail={detail} onClose={() => setOpen(false)} />}
    </>
  );
}
