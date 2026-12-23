import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { Alert, Button, Input, KebabMenu, Label, Modal, PageSizeSelect, Pagination, Select, Spinner, Text, Textarea } from "@design-system";
import {
  addAdjustment,
  approveSettlement,
  downloadCommissionFile,
  getSettlement,
  paySettlement,
  settlementPdfPath,
  voidSettlement,
  type EntryView,
  type SettlementDetail,
} from "../../api/commissions";
import { translateApiError } from "../../api/parseApiErrorMessage";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { FieldValidationError } from "../../components/FieldValidationError";
import { LocalizedDateInput } from "../../components/LocalizedDateInput";
import { useDateLocale } from "../../i18n/dateLocale";
import { formatGuaraniesGs } from "../../lib/formatMoney";
import { PARAGUAY_TIMEZONE, formatParaguayDate, formatParaguayDateTime } from "../../lib/paraguayDateTime";
import { ActionIcon } from "../../components/actionIcons";
import { ACTION_BUTTON } from "../../components/actionButtons";
import { MoreActionsMenu } from "../../components/MoreActionsMenu";
import { MovementChangeSteps } from "./MovementChangeSteps";
import { useKeepScrollOnChange } from "../../hooks/useKeepScrollOnChange";
import { ReassignDialog } from "./ReassignDialog";
import { SettlementStatusBadge, formatPercent, todayYmd } from "./common";
import { changeNote, changeTag, isVoidedGroup, type MovementGroup } from "./movementGroups";
import { buildSettlementDays, compose, type Composition as CompositionData } from "./settlementDays";

/**
 * HU-COM-06: settlement detail, adjustments (Draft), approve, pay, void, PDF.
 * HU-COM-32: the detail is told day by day; a sale whose commission changed is ONE row with its history.
 * HU-COM-35: the same detail, as a full page (this route) or inside the side panel of Liquidar.
 * HU-COM-43: the lines are ONE flat table like Movimientos: search, type filter, sortable date and pages; a paid
 * settlement no longer shows the sales that were voided inside it.
 */
export default function CommissionSettlementPage() {
  const { id } = useParams();
  return <SettlementDetailView id={Number(id)} />;
}

type LineKind = "all" | "SERVICE" | "PRODUCT" | "ADJUSTMENT";
/** One row of the lines table: a sale (with its history) or an adjustment. */
type LineRow =
  | { type: "sale"; key: string; iso: string; id: number; g: MovementGroup }
  | { type: "adjustment"; key: string; iso: string; id: number; a: EntryView };

/** What the list already knows about the settlement: the panel shows it while the lines load. */
export type SettlementPreview = { professionalName: string; amount: number; status: string };

export type SettlementDetailViewProps = {
  id: number;
  /** Inside the side panel: no «back» link and no name (the panel's title carries it). */
  embedded?: boolean;
  preview?: SettlementPreview;
  /** Called with the new detail after an action (approve, pay, void, adjustment) so the list can follow. */
  onChanged?: (detail: SettlementDetail) => void;
  /** Where the detail comes from; the list may hand over one it already asked for. */
  loader?: (id: number) => Promise<SettlementDetail>;
};

export function SettlementDetailView({ id: settlementId, embedded = false, preview, onChanged, loader }: SettlementDetailViewProps) {
  const { t, i18n } = useTranslation();
  const dateLocale = useDateLocale();
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const [detail, setDetail] = useState<SettlementDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adjAmount, setAdjAmount] = useState("");
  const [adjSign, setAdjSign] = useState<"+" | "-">("+");
  const [adjReason, setAdjReason] = useState("");
  const [adjError, setAdjError] = useState<string | null>(null);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [payMethod, setPayMethod] = useState("CASH");
  const [payDate, setPayDate] = useState(todayYmd());
  const [payRef, setPayRef] = useState("");
  const [voidOpen, setVoidOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const [toReassign, setToReassign] = useState<EntryView | null>(null);
  const [adjOpen, setAdjOpen] = useState(false);
  /** Sales whose «Ver cambios» is open. */
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const [historyOpen, setHistoryOpen] = useState(false);
  // HU-COM-43: the lines table (search, type, order and page).
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [kind, setKind] = useState<LineKind>("all");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  // Search, type, order and page change the height of the lines table: keep the control just used where it is.
  const keepScroll = useKeepScrollOnChange([appliedQuery, kind, order, page, size]);

  const load = useCallback(async () => {
    try {
      const d = await (loaderRef.current ?? getSettlement)(settlementId);
      setDetail(d);
      setError(null);
    } catch (err) {
      setError(translateApiError(err, t));
    }
  }, [settlementId, t]);

  useEffect(() => {
    // Another settlement (the panel's ‹ ›): forget the previous one so nobody reads the wrong person's lines.
    setDetail(null);
    setOpenKeys(new Set());
    setHistoryOpen(false);
    setQuery("");
    setAppliedQuery("");
    setKind("all");
    setPage(0);
    void load();
  }, [load]);

  async function run(action: () => Promise<SettlementDetail>) {
    try {
      const d = await action();
      setDetail(d);
      setError(null);
      onChanged?.(d);
    } catch (err) {
      setError(translateApiError(err, t));
    }
  }

  async function submitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    const digits = adjAmount.replace(/\D+/g, "");
    if (!adjReason.trim()) {
      setAdjError(t("femme.apiErrors.SETTLEMENT_ADJUSTMENT_REASON_REQUIRED"));
      return;
    }
    if (!digits || Number(digits) === 0) {
      setAdjError(t("femme.commissions.settlement.adjustmentAmountInvalid"));
      return;
    }
    setAdjError(null);
    const amount = Number(digits) * (adjSign === "-" ? -1 : 1);
    setAdjOpen(false);
    await run(() => addAdjustment(settlementId, amount, adjReason.trim()));
    setAdjAmount("");
    setAdjReason("");
  }

  if (error && !detail) return <Alert variant="destructive">{error}</Alert>;
  if (!detail && embedded && preview) {
    // The header is known from the list: show it now and let only the lines wait.
    return (
      <div className="flex w-full min-w-0 flex-col gap-4" data-testid="commission-settlement-detail" aria-busy="true">
        <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-ink-3">#{settlementId}</p>
            <SettlementStatusBadge status={preview.status} />
          </div>
          <div className="font-heading text-3xl font-extrabold tabular-nums text-ink" data-testid="settlement-total">
            {formatGuaraniesGs(preview.amount)}
          </div>
        </section>
        <div className="flex flex-col gap-3" data-testid="settlement-skeleton" role="status" aria-label={t("femme.commissions.settlement.loading")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-card border border-line bg-page" />
          ))}
        </div>
      </div>
    );
  }
  if (!detail) return <Spinner />;
  const s = detail.settlement;
  const isDraft = s.status === "DRAFT";

  const days = buildSettlementDays(detail.entries, detail.adjustments);
  // A paid settlement is history: the sales voided inside it (original and reversal cancelled out, Gs. 0) are not shown.
  const hideVoided = s.status === "PAID";
  const shownDays = hideVoided ? days.map((d) => ({ ...d, sales: d.sales.filter((g) => !(g.netted !== null && isVoidedGroup(g))) })) : days;
  const hiddenVoided = days.reduce((n, d) => n + d.sales.length, 0) - shownDays.reduce((n, d) => n + d.sales.length, 0);
  const comp = compose(shownDays);
  const allRows: LineRow[] = shownDays.flatMap((d) => [
    ...d.sales.map((g): LineRow => ({ type: "sale", key: g.key, iso: g.rep.accrualAt, id: g.rep.id, g })),
    ...d.adjustments.map((a): LineRow => ({ type: "adjustment", key: `adj-${a.id}`, iso: a.accrualAt, id: a.id, a })),
  ]);
  const q = appliedQuery.trim().toLowerCase();
  const matching = allRows.filter((r) => {
    if (!q) return true;
    if (r.type === "adjustment") return (r.a.note ?? "").toLowerCase().includes(q);
    return r.g.entries.some((e) => (e.invoiceNumber ?? "").toLowerCase().includes(q) || (e.itemName ?? "").toLowerCase().includes(q));
  });
  const kindOf = (r: LineRow): Exclude<LineKind, "all"> => (r.type === "adjustment" ? "ADJUSTMENT" : r.g.rep.itemKind === "PRODUCT" ? "PRODUCT" : "SERVICE");
  const kindCounts = {
    all: matching.length,
    SERVICE: matching.filter((r) => kindOf(r) === "SERVICE").length,
    PRODUCT: matching.filter((r) => kindOf(r) === "PRODUCT").length,
    ADJUSTMENT: matching.filter((r) => kindOf(r) === "ADJUSTMENT").length,
  };
  const sign = order === "asc" ? 1 : -1;
  const visibleRows = matching
    .filter((r) => kind === "all" || kindOf(r) === kind)
    .sort((a, b) => {
      const byDate = Date.parse(a.iso) - Date.parse(b.iso);
      return sign * (byDate !== 0 ? byDate : a.id - b.id);
    });
  const totalPages = Math.max(1, Math.ceil(visibleRows.length / size));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = visibleRows.slice(safePage * size, (safePage + 1) * size);
  const rowsTotal = visibleRows.reduce((sum, r) => sum + (r.type === "sale" ? r.g.net : r.a.commissionAmount), 0);
  const dayPart = (iso: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(dateLocale, { timeZone: PARAGUAY_TIMEZONE, ...opts }).format(new Date(iso));

  const chip = "inline-flex rounded-full px-2 py-0.5 text-xs font-extrabold";
  const rowGrid =
    "grid grid-cols-[3.25rem_minmax(0,1fr)_auto_2.25rem] items-center gap-x-3 px-3 py-2.5 sm:grid-cols-[3.5rem_minmax(0,1fr)_3.5rem_7.5rem_2.25rem] sm:px-4";
  const dateLabel = (iso: string) => dayPart(iso, { day: "numeric", month: "short" }).replace(".", "");

  function renderSale(g: MovementGroup) {
    // The commission in force; a sale that ended up with none shows its last one.
    const e = g.current ?? g.rep;
    const hasCalc = g.current !== null || !g.changed;
    const open = g.changed && openKeys.has(g.key);
    const note = changeNote(t, g);
    const baseShort = e.baseType ? t(`femme.commissions.baseShort.${e.baseType}`) : "";
    const invoiceRef = e.invoiceNumber ? t("femme.commissions.settlement.invoiceRef", { number: e.invoiceNumber }) : null;
    const calc = hasCalc
      ? `${formatGuaraniesGs(e.baseAmount)}${baseShort ? ` ${baseShort}` : ""} × ${formatPercent(e.percentApplied)}`
      : null;
    return (
      <li key={g.key} data-testid="settlement-line" data-changed={g.changed} className="border-t border-line first:border-t-0">
        <div className={rowGrid}>
          <span data-testid="settlement-line-date" className="text-sm font-extrabold text-primary-dk">
            {dateLabel(g.rep.accrualAt)}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="break-words font-semibold text-ink">{e.itemName}</span>
              {g.rep.itemKind === "PRODUCT" && (
                <span className={`${chip} bg-primary-lt text-primary-dk`} data-testid="settlement-line-product">
                  {t("femme.commissions.settlement.productTag")}
                </span>
              )}
              {g.changed && (
                <span
                  className={`${chip} ${g.reason === "VOID" ? "bg-page text-ink-2" : "bg-warning-lt text-warning"}`}
                  data-testid="settlement-line-tag"
                >
                  {changeTag(t, g)}
                </span>
              )}
            </div>
            {(invoiceRef || calc || note) && (
              <div className="text-sm text-ink-3">
                {invoiceRef}
                {invoiceRef && (calc || note) ? " · " : ""}
                {calc && <span data-testid="settlement-line-base">{calc}</span>}
                {calc && note ? " · " : ""}
                {note}
              </div>
            )}
            {hasCalc && (e.fixedAmount !== 0 || e.retentionAmount !== 0) && (
              <div className="text-sm text-ink-3" data-testid="settlement-line-extra">
                {e.fixedAmount !== 0 &&
                  t("femme.commissions.settlement.lineProductCost", { amount: formatGuaraniesGs(e.fixedAmount) })}
                {e.fixedAmount !== 0 && e.retentionAmount !== 0 ? " · " : ""}
                {e.retentionAmount !== 0 &&
                  t("femme.commissions.settlement.lineRetention", {
                    percent: formatPercent(e.retentionPercent),
                    amount: formatGuaraniesGs(e.retentionAmount),
                  })}
              </div>
            )}
            {g.changed && (
              <button
                type="button"
                aria-expanded={open}
                data-testid="settlement-line-changes-toggle"
                onClick={() =>
                  setOpenKeys((prev) => {
                    const next = new Set(prev);
                    if (next.has(g.key)) next.delete(g.key);
                    else next.add(g.key);
                    return next;
                  })
                }
                className="inline-flex min-h-11 items-center gap-1 text-[13px] font-extrabold text-primary-dk underline underline-offset-4"
              >
                {open
                  ? t("femme.commissions.movements.group.hide")
                  : t("femme.commissions.movements.group.show", { count: g.entries.length })}
                <span aria-hidden>{open ? "⌃" : "⌄"}</span>
              </button>
            )}
          </div>
          <span className="hidden text-right text-sm tabular-nums text-ink-2 sm:block" data-testid="settlement-line-percent">{hasCalc ? formatPercent(e.percentApplied) : "—"}</span>
          <span
            data-testid="settlement-line-amount"
            className={`text-right font-heading font-extrabold tabular-nums ${g.net < 0 ? "text-danger" : g.changed && g.net === 0 ? "text-ink-3" : "text-ink"}`}
          >
            {formatGuaraniesGs(g.net)}
          </span>
          {isDraft && g.current?.reassignable ? (
            <KebabMenu
              id={`settlement-line-${g.current.id}`}
              triggerAriaLabel={t("femme.commissions.settlement.lineActions")}
              items={[
                {
                  id: "reassign",
                  label: t("femme.commissions.reassign.action"),
                  onSelect: () => setToReassign(g.current),
                },
              ]}
            />
          ) : (
            <span className="w-11" aria-hidden />
          )}
        </div>
        {open && <MovementChangeSteps group={g} testIdPrefix="settlement-sale" />}
      </li>
    );
  }

  function renderAdjustment(a: EntryView) {
    return (
      <li key={a.id} data-testid="settlement-adjustment" className="border-t border-line first:border-t-0">
        <div className={rowGrid}>
          <span data-testid="settlement-line-date" className="text-sm font-extrabold text-primary-dk">
            {dateLabel(a.accrualAt)}
          </span>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="break-words font-semibold text-ink">{a.note ?? t(`femme.commissions.reason.${a.reasonCode}`)}</span>
            <span className={`${chip} bg-success-lt text-success`}>{t("femme.commissions.settlement.adjustmentTag")}</span>
          </div>
          <span
            data-testid="settlement-adjustment-amount"
            className={`col-start-3 text-right font-heading font-extrabold tabular-nums sm:col-start-4 ${a.commissionAmount < 0 ? "text-danger" : "text-success"}`}
          >
            {a.commissionAmount > 0 ? "+" : ""}
            {formatGuaraniesGs(a.commissionAmount)}
          </span>
        </div>
      </li>
    );
  }

  const sectionTitle = "mt-1 font-heading text-xs font-extrabold uppercase tracking-wider text-primary";
  const foldBtn =
    "flex min-h-12 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 text-left font-heading font-extrabold text-ink";

  return (
    <div
      className={`flex w-full min-w-0 flex-col gap-4 ${embedded ? "" : "mx-auto max-w-3xl"}`}
      data-testid="commission-settlement-detail"
    >
      {!embedded && (
        <Link to="/app/commissions/liquidar" className="inline-flex min-h-11 items-center text-sm font-bold text-primary" data-testid="settlement-back">
          ← {t("femme.commissions.pageTitle")}
        </Link>
      )}

      <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4 shadow-sm sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {embedded ? (
              <span className="sr-only">{s.professionalName}</span>
            ) : (
              <h1 className="break-words font-heading text-xl font-extrabold text-ink">{s.professionalName}</h1>
            )}
            <p className="text-sm text-ink-3">
              {t("femme.commissions.settlement.subtitle", {
                id: s.id,
                from: formatParaguayDate(s.periodFrom + "T12:00:00", dateLocale),
                to: formatParaguayDate(s.periodTo + "T12:00:00", dateLocale),
              })}
            </p>
          </div>
          <SettlementStatusBadge status={s.status} />
        </div>
        <div className="font-heading text-3xl font-extrabold tabular-nums text-ink" data-testid="settlement-total">
          {formatGuaraniesGs(s.totalAmount)}
        </div>
        <Composition comp={comp} />
        {(s.retentionAmount !== 0 || s.fixedAmount !== 0) && (
          <div className="flex flex-col gap-0.5 text-sm" data-testid="settlement-breakdown">
            {s.fixedAmount !== 0 && (
              <div className="flex justify-between gap-3 text-ink-2">
                <span>{t("femme.commissions.settlement.productCost")}</span>
                <b className="tabular-nums" data-testid="settlement-product-cost">
                  {formatGuaraniesGs(s.fixedAmount)}
                </b>
              </div>
            )}
            {s.retentionAmount !== 0 && (
              <>
                <div className="flex justify-between gap-3 text-warning">
                  <span>{t("femme.commissions.settlement.retained")}</span>
                  <b className="tabular-nums" data-testid="settlement-retained">
                    {formatGuaraniesGs(s.retentionAmount)}
                  </b>
                </div>
                <span className="text-xs text-ink-3">{t("femme.commissions.settlement.retainedNote")}</span>
              </>
            )}
          </div>
        )}
        {s.paidAt && (
          <p className="text-sm text-ink-3" data-testid="settlement-paid-info">
            {t("femme.commissions.settlement.paidInfo", {
              date: formatParaguayDateTime(s.paidAt, dateLocale),
              method: t(`femme.commissions.paymentMethod.${s.paymentMethod}`),
              reference: s.paymentReference ?? "—",
            })}
          </p>
        )}
        {s.voidReason && (
          <p className="text-sm text-ink-3">{t("femme.commissions.settlement.voidedInfo", { reason: s.voidReason })}</p>
        )}
        {detail.mixedBases && (
          <Alert variant="warning" data-testid="settlement-mixed-bases">
            {t("femme.commissions.settlement.mixedBases")}
          </Alert>
        )}
        {error && <Alert variant="destructive">{error}</Alert>}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {isDraft && (
            <Button type="button" className={ACTION_BUTTON} onClick={() => setConfirmApprove(true)} data-testid="settlement-approve">
              {t("femme.commissions.settlement.approve")}
            </Button>
          )}
          {s.status === "APPROVED" && (
            <Button type="button" className={ACTION_BUTTON} onClick={() => setPayOpen(true)} data-testid="settlement-pay">
              {t("femme.commissions.settlement.markPaid")}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            className={ACTION_BUTTON}
            onClick={() =>
              void downloadCommissionFile(settlementPdfPath(s.id, i18n.language), `liquidacion-${s.id}.pdf`).catch((err) =>
                setError(translateApiError(err, t)),
              )
            }
            data-testid="settlement-pdf"
          >
            {t("femme.commissions.settlement.pdf")}
          </Button>
          {isDraft && (
            <Button
              type="button"
              variant="secondary"
              className={ACTION_BUTTON}
              onClick={() => setAdjOpen(true)}
              data-testid="settlement-adjustment-open"
            >
              + {t("femme.commissions.settlement.addAdjustment")}
            </Button>
          )}
          {(isDraft || s.status === "APPROVED") && (
            <MoreActionsMenu
              label={t("femme.commissions.settlement.moreActions")}
              open={moreOpen}
              onOpenChange={setMoreOpen}
              triggerTestId="settlement-more-trigger"
              items={[
                {
                  id: "void",
                  testId: "settlement-more-item-void",
                  icon: <ActionIcon name="ban" />,
                  label: t("femme.commissions.settlement.void"),
                  destructive: true,
                  onSelect: () => setVoidOpen(true),
                },
              ]}
            />
          )}
        </div>
      </section>

      <h2 className={sectionTitle}>{t("femme.commissions.settlement.timeline")}</h2>
      {days.length === 0 ? (
        <p className="rounded-card border border-line bg-surface px-4 py-3 text-sm text-ink-3" data-testid="settlement-no-days">
          {t("femme.commissions.settlement.noDays")}
        </p>
      ) : (
        <div ref={keepScroll} className="flex flex-col gap-3">
          <form
            className="flex flex-col gap-3"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(query);
              setPage(0);
            }}
          >
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Label htmlFor={`settlement-query-${settlementId}`} className="sr-only">
                  {t("femme.commissions.settlement.search")}
                </Label>
                <Input
                  id={`settlement-query-${settlementId}`}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("femme.commissions.settlement.searchPlaceholder")}
                  data-testid="settlement-query"
                />
              </div>
              <Button type="submit" className="min-h-11" data-testid="settlement-search">
                {t("femme.commissions.common.search")}
              </Button>
            </div>
            <div role="group" aria-label={t("femme.commissions.settlement.kindAria")} className="flex flex-wrap gap-1 self-start rounded-full bg-primary-lt p-1">
              {(["all", "SERVICE", "PRODUCT", "ADJUSTMENT"] as const)
                .filter((k) => k !== "ADJUSTMENT" || allRows.some((r) => r.type === "adjustment"))
                .map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={kind === k}
                    data-testid={`settlement-kind-${k}`}
                    onClick={() => {
                      setKind(k);
                      setPage(0);
                    }}
                    className={`min-h-11 rounded-full px-4 text-sm font-extrabold ${kind === k ? "bg-primary text-primary-fg" : "text-ink-2"}`}
                  >
                    {t(`femme.commissions.settlement.kind.${k}`)} · {kindCounts[k]}
                  </button>
                ))}
            </div>
          </form>
          <div className="overflow-hidden rounded-card border border-line bg-surface shadow-sm" data-testid="settlement-table">
            <div className={`${rowGrid} border-b border-line bg-primary-lt py-2 text-xs font-extrabold uppercase tracking-wider text-ink-2`} data-testid="settlement-head">
              <button
                type="button"
                data-testid="settlement-sort"
                data-order={order}
                aria-label={t("femme.commissions.settlement.sortAria")}
                onClick={() => {
                  setOrder((o) => (o === "asc" ? "desc" : "asc"));
                  setPage(0);
                }}
                className="inline-flex min-h-11 items-center gap-1 text-left font-extrabold uppercase tracking-wider text-primary-dk"
              >
                {t("femme.commissions.settlement.colDate")}
                <span aria-hidden>{order === "asc" ? "↑" : "↓"}</span>
              </button>
              <span>{t("femme.commissions.settlement.colItem")}</span>
              <span className="hidden text-right sm:block">%</span>
              <span className="text-right">{t("femme.commissions.settlement.colAmount")}</span>
              <span aria-hidden />
            </div>
            {pageRows.length === 0 ? (
              <p className="border-b border-line px-4 py-6 text-center text-sm text-ink-3" data-testid="settlement-no-matches">
                {t("femme.commissions.settlement.noMatches")}
              </p>
            ) : (
              <ul data-testid="settlement-lines">{pageRows.map((r) => (r.type === "sale" ? renderSale(r.g) : renderAdjustment(r.a)))}</ul>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm text-ink-2">
              <span>
                {t("femme.commissions.settlement.total")}{" "}
                <b className="font-heading text-ink tabular-nums" data-testid="settlement-lines-total">
                  {formatGuaraniesGs(rowsTotal)}
                </b>{" "}
                <span className="text-ink-3" data-testid="settlement-lines-count">
                  · {t("femme.commissions.settlement.linesCount", { count: visibleRows.length })}
                </span>
              </span>
            </div>
            {visibleRows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-3 py-3" data-testid="settlement-pager">
                <PageSizeSelect
                  value={size}
                  onChange={(n) => {
                    setSize(n);
                    setPage(0);
                  }}
                  label={t("femme.pagination.rowsPerPage")}
                />
                <Text variant="small" className="text-ink-3">
                  {t("femme.pagination.showingRange", {
                    from: safePage * size + 1,
                    to: Math.min((safePage + 1) * size, visibleRows.length),
                    total: visibleRows.length,
                  })}
                </Text>
                <Pagination
                  page={safePage + 1}
                  pageCount={totalPages}
                  onPageChange={(p) => setPage(p - 1)}
                  previousLabel={t("femme.pagination.previous")}
                  nextLabel={t("femme.pagination.next")}
                />
              </div>
            )}
            {hiddenVoided > 0 && (
              <p className="border-t border-line bg-page px-4 py-2.5 text-[13px] text-ink-3" data-testid="settlement-hidden-voided">
                {t("femme.commissions.settlement.hiddenVoided", { count: hiddenVoided })}
              </p>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        aria-expanded={historyOpen}
        aria-controls="settlement-history"
        data-testid="settlement-history-toggle"
        className={foldBtn}
        onClick={() => setHistoryOpen((o) => !o)}
      >
        {t("femme.commissions.settlement.historyTitle")}
        <span aria-hidden className={`text-ink-3 transition-transform ${historyOpen ? "rotate-180" : ""}`}>
          ⌄
        </span>
      </button>
      {historyOpen && (
        <ul id="settlement-history" className="rounded-card border border-line bg-surface p-4 text-sm" data-testid="settlement-history">
          {detail.history.map((h, i) => (
            <li key={i} className="py-1">
              {formatParaguayDateTime(h.changedAt, dateLocale)} ·{" "}
              {h.fromStatus ? t(`femme.commissions.settlementStatus.${h.fromStatus}`) + " → " : ""}
              {t(`femme.commissions.settlementStatus.${h.toStatus}`)} · {h.changedByEmail}
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={adjOpen}
        onClose={() => setAdjOpen(false)}
        title={t("femme.commissions.settlement.addAdjustment")}
        footer={
          <>
            <Button type="button" variant="secondary" className="min-h-11 w-full sm:w-auto" onClick={() => setAdjOpen(false)}>
              {t("femme.commissions.common.cancel")}
            </Button>
            <Button
              type="submit"
              form="settlement-adjustment-form"
              className="min-h-11 w-full sm:w-auto"
              data-testid="settlement-add-adjustment"
            >
              {t("femme.commissions.settlement.addAdjustment")}
            </Button>
          </>
        }
      >
        <form id="settlement-adjustment-form" onSubmit={(e) => void submitAdjustment(e)} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="adj-sign">{t("femme.commissions.settlement.adjustmentType")}</Label>
              <Select id="adj-sign" value={adjSign} onChange={(e) => setAdjSign(e.target.value as "+" | "-")}>
                <option value="+">{t("femme.commissions.settlement.bonus")}</option>
                <option value="-">{t("femme.commissions.settlement.deduction")}</option>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="adj-amount">{t("femme.commissions.settlement.amount")}</Label>
              <Input id="adj-amount" inputMode="numeric" value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="adj-reason" required>
              {t("femme.commissions.settlement.reason")}
            </Label>
            <Input
              id="adj-reason"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              invalid={!!adjError}
              aria-describedby={adjError ? "adj-error" : undefined}
            />
          </div>
          <FieldValidationError id="adj-error">{adjError}</FieldValidationError>
        </form>
      </Modal>

      <ReassignDialog
        entry={toReassign}
        onClose={() => setToReassign(null)}
        onDone={() => {
          setToReassign(null);
          void load();
        }}
      />

      <ConfirmDialog
        open={confirmApprove}
        title={t("femme.commissions.settlement.approveTitle")}
        description={t("femme.commissions.settlement.approveDescription")}
        cancelLabel={t("femme.commissions.common.cancel")}
        confirmLabel={t("femme.commissions.settlement.approve")}
        confirmVariant="primary"
        onCancel={() => setConfirmApprove(false)}
        onConfirm={() => {
          setConfirmApprove(false);
          void run(() => approveSettlement(settlementId));
        }}
      />

      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title={t("femme.commissions.settlement.markPaid")}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setPayOpen(false)}>
              {t("femme.commissions.common.cancel")}
            </Button>
            <Button
              type="button"
              data-testid="settlement-pay-confirm"
              onClick={() => {
                setPayOpen(false);
                void run(() => paySettlement(settlementId, payMethod, payDate || null, payRef));
              }}
            >
              {t("femme.commissions.settlement.markPaid")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="pay-method">{t("femme.commissions.settlement.paymentMethod")}</Label>
            <Select id="pay-method" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              {["CASH", "TRANSFER", "OTHER"].map((m) => (
                <option key={m} value={m}>
                  {t(`femme.commissions.paymentMethod.${m}`)}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="pay-date">{t("femme.commissions.settlement.paidOn")}</Label>
            <LocalizedDateInput id="pay-date" value={payDate} onChange={setPayDate} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="pay-ref">{t("femme.commissions.settlement.reference")}</Label>
            <Input id="pay-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
          </div>
        </div>
      </Modal>

      <Modal
        open={voidOpen}
        onClose={() => setVoidOpen(false)}
        title={t("femme.commissions.settlement.void")}
        description={t(isDraft ? "femme.commissions.settlement.voidDescriptionDraft" : "femme.commissions.settlement.voidDescription")}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setVoidOpen(false)}>
              {t("femme.commissions.common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              data-testid="settlement-void-confirm"
              onClick={() => {
                // HU-COM-19: the reason is optional for a draft, required once it was approved.
                if (!isDraft && !voidReason.trim()) {
                  setVoidError(t("femme.apiErrors.SETTLEMENT_VOID_REASON_REQUIRED"));
                  return;
                }
                setVoidOpen(false);
                void run(() => voidSettlement(settlementId, voidReason.trim()));
              }}
            >
              {t("femme.commissions.settlement.void")}
            </Button>
          </>
        }
      >
        <Label htmlFor="void-reason" required={!isDraft}>
          {t("femme.commissions.settlement.reason")}
        </Label>
        <Textarea
          id="void-reason"
          value={voidReason}
          onChange={(e) => setVoidReason(e.target.value)}
          aria-describedby={voidError ? "void-error" : undefined}
        />
        <FieldValidationError id="void-error">{voidError}</FieldValidationError>
      </Modal>
    </div>
  );
}

/** Services + products + adjustments = total: one bar and its legend, so it is clear where the total comes from. */
function Composition({ comp }: { comp: CompositionData }) {
  const { t } = useTranslation();
  const parts = [
    { id: "services", label: t("femme.commissions.settlement.compServices"), count: t("femme.commissions.settlement.compCount", { count: comp.services.count }), amount: comp.services.amount, color: "bg-primary", n: comp.services.count },
    { id: "products", label: t("femme.commissions.settlement.compProducts"), count: t("femme.commissions.settlement.compCount", { count: comp.products.count }), amount: comp.products.amount, color: "bg-secondary", n: comp.products.count },
    { id: "adjustments", label: t("femme.commissions.settlement.compAdjustments"), count: t("femme.commissions.settlement.adjCount", { count: comp.adjustments.count }), amount: comp.adjustments.amount, color: comp.adjustments.amount < 0 ? "bg-danger" : "bg-success", n: comp.adjustments.count },
  ].filter((p) => p.n > 0);
  if (parts.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 pt-1" data-testid="settlement-composition">
      <div role="img" aria-label={t("femme.commissions.settlement.composition")} className="flex h-4 gap-0.5 overflow-hidden rounded-full">
        {parts.map((p) => (
          <span key={p.id} className={`${p.color} min-w-2`} style={{ flexGrow: Math.max(Math.abs(p.amount), 1), flexBasis: 0 }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink">
        {parts.map((p) => (
          <li key={p.id} data-testid={`settlement-comp-${p.id}`} className="inline-flex items-center gap-2">
            <span aria-hidden className={`size-3 rounded-[3px] ${p.color}`} />
            <b>{p.label}</b>
            <span className="text-ink-3">· {p.count}</span>
            <span className="tabular-nums">
              {p.id === "adjustments" && p.amount > 0 ? "+" : ""}
              {formatGuaraniesGs(p.amount)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
