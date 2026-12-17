import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  Input,
  PageSizeSelect,
  Pagination,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Text,
} from "@design-system";
import { ACTION_BUTTON } from "./actionButtons";
import { FieldValidationError } from "./FieldValidationError";
import { MoreActionsMenu } from "./MoreActionsMenu";
import { Link } from "react-router-dom";

export type SifenNumberVoidingStatus =
  | "PENDING"
  | "APPROVED"
  | "APPROVED_WITH_OBSERVATION"
  | "REJECTED"
  | "CANCELLED"
  | "RESOLVED_MANUALLY";

export type ResolutionReasonCode = "ALREADY_REPORTED" | "NOT_APPLICABLE" | "OTHER";

export type SifenNumberVoidingRow = {
  id: number;
  documentType: string;
  rangeFrom: number;
  rangeTo: number;
  reason: string | null;
  status: SifenNumberVoidingStatus;
  deadlineDate: string;
  message: string | null;
  invoiceId: number | null;
  // Issue #205 AC-4: true when a PENDING/REJECTED event's range is already fully covered by a
  // separate, approved voiding — nothing left to resolve even though its own status looks
  // actionable.
  supersededByApproved: boolean;
  // HU-80: a recognised SIFEN rejection cause the UI explains ("STAMP_NOT_OWNED"), and the data of a
  // manual resolution (an administrator declared the voiding resolved outside the app).
  rejectionKind: "STAMP_NOT_OWNED" | null;
  resolutionReasonCode: ResolutionReasonCode | null;
  resolutionDetail: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
};

/** HU-84: the list's tabs. Same words as the backend's `filter` parameter. */
export type VoidingTab = "ACTION" | "APPROVED" | "RESOLVED" | "ALL";
export const VOIDING_TABS: VoidingTab[] = ["ACTION", "APPROVED", "RESOLVED", "ALL"];

// Issue #194: the "Numeración inutilizada" list paginates server-side. `pendingCount` /
// `soonestPendingDeadline` are tenant-wide (every page) so the dashboard alert stays correct; HU-84
// adds the per-tab `counts` and the summary of what still needs doing (also tenant-wide, and
// independent of the search text).
export type PagedNumberVoiding = {
  content: SifenNumberVoidingRow[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  pendingCount: number;
  soonestPendingDeadline: string | null;
  counts: { action: number; approved: number; resolved: number; all: number };
  overdueActionCount: number;
  soonestActionDeadline: string | null;
};

const COUNT_KEY: Record<VoidingTab, keyof PagedNumberVoiding["counts"]> = {
  ACTION: "action",
  APPROVED: "approved",
  RESOLVED: "resolved",
  ALL: "all",
};

/** A row has nothing left to do once SIFEN approved it, it was resolved by hand, or a covering range was. */
export function isVoidingResolved(row: SifenNumberVoidingRow): boolean {
  return (
    row.status === "RESOLVED_MANUALLY" ||
    row.status === "CANCELLED" ||
    row.status === "APPROVED" ||
    row.status === "APPROVED_WITH_OBSERVATION" ||
    row.supersededByApproved
  );
}

export function isVoidingSubmittable(row: SifenNumberVoidingRow): boolean {
  return (row.status === "PENDING" || row.status === "REJECTED") && !row.supersededByApproved;
}

type Props = {
  data: PagedNumberVoiding | null;
  loadError: string | null;
  tab: VoidingTab;
  onTabChange: (tab: VoidingTab) => void;
  /** The text applied to the list (what the server is filtering by). */
  search: string;
  onSearch: (text: string) => void;
  pageNum: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  /** Rows whose last send got no answer from SIFEN: the button reads "Retry sending". */
  noResponse: Record<number, boolean>;
  errors: Record<number, string>;
  reopening: number | null;
  onSend: (row: SifenNumberVoidingRow) => void;
  onResolve: (row: SifenNumberVoidingRow) => void;
  onReopen: (row: SifenNumberVoidingRow) => void;
  fmtDate: (iso: string) => string;
  deadlineLabel: (deadlineDate: string) => { text: string; overdue: boolean };
  statusBadge: (status: SifenNumberVoidingStatus) => JSX.Element;
};

/**
 * HU-84: the compact list of «Numeración inutilizada». One line per number (document · status ·
 * deadline · action), tabs by what is left to do and a search, instead of one tall card per row.
 * The reason is asked in the «Enviar a SIFEN» dialog, not inline; «Marcar como resuelta» and
 * «Reabrir» live in the row's «⋯» menu.
 */
export function SifenNumberVoidingList(p: Props) {
  const { t } = useTranslation();
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [draft, setDraft] = useState(p.search);

  function submitSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    p.onSearch(draft.trim());
  }

  const rows = p.data?.content ?? null;
  const total = p.data?.totalElements ?? 0;
  const showingFrom = total === 0 ? 0 : p.pageNum * p.pageSize + 1;
  const showingTo = Math.min((p.pageNum + 1) * p.pageSize, total);
  const gridCols = "md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_auto]";

  const emptyText =
    p.search !== ""
      ? t("femme.sifenNumberVoiding.emptySearch")
      : t(`femme.sifenNumberVoiding.emptyTab.${p.tab}`);

  return (
    <Tabs
      value={p.tab}
      onValueChange={(v) => p.onTabChange(v as VoidingTab)}
      className="flex flex-col gap-3"
      data-testid="sifen-number-voiding-list"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* The four tabs do not fit a phone's width: scroll them instead of cutting the last one. */}
        <div className="max-w-full min-w-0 overflow-x-auto">
          <TabsList aria-label={t("femme.sifenNumberVoiding.tabsLabel")}>
            {VOIDING_TABS.map((k) => (
              <TabsTrigger
                key={k}
                value={k}
                className="px-3 sm:px-4"
                data-testid={`sifen-number-voiding-tab-${k}`}
              >
                {t(`femme.sifenNumberVoiding.tab.${k}`)}
                {p.data ? (
                  <span
                    className="ml-1.5 text-xs font-bold opacity-80 sm:ml-2"
                    data-testid={`sifen-number-voiding-tab-${k}-count`}
                  >
                    {p.data.counts[COUNT_KEY[k]]}
                  </span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <form
          role="search"
          onSubmit={submitSearch}
          className="flex w-full min-w-0 items-center gap-2 sm:w-80"
          data-testid="sifen-number-voiding-search-form"
        >
          <Input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("femme.sifenNumberVoiding.searchPlaceholder")}
            aria-label={t("femme.sifenNumberVoiding.searchPlaceholder")}
            className="min-w-0 flex-1"
            data-testid="sifen-number-voiding-search"
          />
          <Button
            type="submit"
            variant="secondary"
            className={ACTION_BUTTON}
            data-testid="sifen-number-voiding-search-submit"
          >
            {t("femme.sifenNumberVoiding.searchSubmit")}
          </Button>
        </form>
      </div>

      <TabsContent value={p.tab} className="mt-0">
        {p.loadError ? (
          <Alert variant="destructive" title={t("femme.sifenCertificates.errorTitle")}>
            {p.loadError}
          </Alert>
        ) : rows == null ? (
          <Text variant="small" className="text-ink-3">
            {t("femme.sifenNumberVoiding.loading")}
          </Text>
        ) : rows.length === 0 ? (
          <div className="flex flex-col gap-3">
            <Text variant="muted" data-testid="sifen-number-voiding-empty">
              {emptyText}
            </Text>
            {p.pageNum > 0 ? (
              <Pagination
                page={p.pageNum + 1}
                pageCount={Math.max(p.data?.totalPages ?? 0, p.pageNum + 1)}
                onPageChange={(n) => p.onPageChange(n - 1)}
                previousLabel={t("femme.pagination.previous")}
                nextLabel={t("femme.pagination.next")}
              />
            ) : null}
          </div>
        ) : (
          <div className="rounded-card border border-line bg-surface shadow-sm">
            <div
              aria-hidden
              className={`hidden gap-3 border-b border-line bg-page px-4 py-2 text-xs font-bold uppercase tracking-wide text-ink-3 md:grid ${gridCols}`}
            >
              <span>{t("femme.sifenNumberVoiding.colDocument")}</span>
              <span>{t("femme.sifenNumberVoiding.colStatus")}</span>
              <span>{t("femme.sifenNumberVoiding.colDeadline")}</span>
              <span className="text-right">{t("femme.sifenNumberVoiding.colActions")}</span>
            </div>
            <ul>
              {rows.map((row) => {
                const resolvedManually = row.status === "RESOLVED_MANUALLY";
                const resolved = isVoidingResolved(row);
                const deadline = p.deadlineLabel(row.deadlineDate);
                const submittable = isVoidingSubmittable(row);
                // HU-80: only a rejected one can be declared resolved outside the app.
                const canResolve = row.status === "REJECTED" && !row.supersededByApproved;
                const noResponse = p.noResponse[row.id] === true;
                const items = [
                  ...(canResolve
                    ? [
                        {
                          id: "resolve",
                          label: t("femme.sifenNumberVoiding.resolve"),
                          testId: "sifen-number-voiding-resolve",
                          onSelect: () => {
                            setMenuFor(null);
                            p.onResolve(row);
                          },
                        },
                      ]
                    : []),
                  ...(resolvedManually
                    ? [
                        {
                          id: "reopen",
                          label: p.reopening === row.id
                            ? t("femme.sifenNumberVoiding.reopening")
                            : t("femme.sifenNumberVoiding.reopen"),
                          testId: "sifen-number-voiding-reopen",
                          disabled: p.reopening === row.id,
                          onSelect: () => {
                            setMenuFor(null);
                            p.onReopen(row);
                          },
                        },
                      ]
                    : []),
                ];
                const label = `${row.documentType} ${row.rangeFrom}${
                  row.rangeTo !== row.rangeFrom ? `–${row.rangeTo}` : ""
                }`;
                return (
                  <li
                    key={row.id}
                    data-testid="sifen-number-voiding-row"
                    className={`grid gap-2 border-t border-line px-4 py-3 first:border-t-0 md:items-center md:gap-3 ${gridCols}`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-ink">{label}</div>
                      {row.invoiceId != null || row.supersededByApproved ? (
                        <div className="text-sm text-ink-3">
                          {[
                            row.invoiceId != null ? t("femme.sifenNumberVoiding.automaticBadge") : null,
                            row.supersededByApproved ? t("femme.sifenNumberVoiding.supersededBadge") : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      ) : null}
                      {row.message ? (
                        <Text variant="small" className="text-ink-3">
                          {t("femme.sifenNumberVoiding.resultMessage", { message: row.message })}
                        </Text>
                      ) : null}
                      {resolvedManually ? (
                        <Text variant="small" className="text-ink-3" data-testid="sifen-number-voiding-resolved-info">
                          {t("femme.sifenNumberVoiding.resolvedMeta", {
                            name: row.resolvedBy ?? "",
                            date: row.resolvedAt ? p.fmtDate(row.resolvedAt) : "",
                            detail: row.resolutionDetail ?? "",
                          })}
                        </Text>
                      ) : null}
                      {submittable && row.rejectionKind === "STAMP_NOT_OWNED" ? (
                        <Text variant="small" className="text-ink-2" data-testid="sifen-number-voiding-stamp-hint">
                          {t("femme.sifenNumberVoiding.stampNotOwnedHint")}{" "}
                          <Link
                            to="/app/settings/fiscal-stamp"
                            className="font-bold text-primary underline underline-offset-4"
                          >
                            {t("femme.sifenNumberVoiding.stampNotOwnedLink")}
                          </Link>
                        </Text>
                      ) : null}
                      <FieldValidationError id={`voiding-row-${row.id}-err`}>
                        {resolvedManually ? p.errors[row.id] || null : null}
                      </FieldValidationError>
                    </div>
                    <div>{p.statusBadge(row.status)}</div>
                    <div
                      className={`text-sm ${!resolved && deadline.overdue ? "font-semibold text-danger" : "text-ink-3"}`}
                      data-testid="sifen-number-voiding-deadline"
                    >
                      {resolved ? "—" : deadline.text}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 md:justify-end">
                      {submittable ? (
                        <Button
                          type="button"
                          variant="secondary"
                          className={`${ACTION_BUTTON} flex-1 md:flex-none`}
                          data-testid="sifen-number-voiding-submit"
                          onClick={() => p.onSend(row)}
                        >
                          {noResponse
                            ? t("femme.sifenNumberVoiding.retry")
                            : t("femme.sifenNumberVoiding.submit")}
                        </Button>
                      ) : null}
                      {items.length > 0 ? (
                        <MoreActionsMenu
                          compact
                          label={t("femme.sifenNumberVoiding.moreAria", { label })}
                          open={menuFor === row.id}
                          onOpenChange={(o) => setMenuFor(o ? row.id : null)}
                          triggerTestId="sifen-number-voiding-more"
                          items={items}
                        />
                      ) : (
                        // Keeps «Submit to SIFEN» on the same column in rows without the «⋯» menu.
                        submittable && (
                          <span aria-hidden className="hidden h-11 w-11 shrink-0 md:block" />
                        )
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
              <PageSizeSelect
                value={p.pageSize}
                onChange={p.onPageSizeChange}
                label={t("femme.pagination.rowsPerPage")}
              />
              <Text variant="small" className="text-ink-3">
                {t("femme.pagination.showingRange", { from: showingFrom, to: showingTo, total })}
              </Text>
              <Pagination
                page={p.pageNum + 1}
                pageCount={p.data?.totalPages ?? 0}
                onPageChange={(n) => p.onPageChange(n - 1)}
                previousLabel={t("femme.pagination.previous")}
                nextLabel={t("femme.pagination.next")}
              />
            </div>
          </div>
        )}
      </TabsContent>
    </Tabs>
  );
}
