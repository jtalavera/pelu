import { useState, type FormEvent } from "react";
import { useKeepScrollOnChange } from "../hooks/useKeepScrollOnChange";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  DataTable,
  type DataTableColumn,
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
  createdAt: string;
  submittedAt: string | null;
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
  const keepScroll = useKeepScrollOnChange([p.tab, p.search, p.data]);

  function submitSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    p.onSearch(draft.trim());
  }

  const rows = p.data?.content ?? null;
  const total = p.data?.totalElements ?? 0;
  const showingFrom = total === 0 ? 0 : p.pageNum * p.pageSize + 1;
  const showingTo = Math.min((p.pageNum + 1) * p.pageSize, total);

  const emptyText =
    p.search !== ""
      ? t("femme.sifenNumberVoiding.emptySearch")
      : t(`femme.sifenNumberVoiding.emptyTab.${p.tab}`);

  const rowLabel = (row: SifenNumberVoidingRow) =>
    `${row.documentType} ${row.rangeFrom}${row.rangeTo !== row.rangeFrom ? `–${row.rangeTo}` : ""}`;
  const rowOrigin = (row: SifenNumberVoidingRow) =>
    [
      row.invoiceId != null ? t("femme.sifenNumberVoiding.automaticBadge") : null,
      row.supersededByApproved ? t("femme.sifenNumberVoiding.supersededBadge") : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const submittable = isVoidingSubmittable;
  // HU-80: only a rejected one can be declared resolved outside the app.
  const canResolve = (row: SifenNumberVoidingRow) => row.status === "REJECTED" && !row.supersededByApproved;
  const menuItems = (row: SifenNumberVoidingRow) => [
    ...(canResolve(row)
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
    ...(row.status === "RESOLVED_MANUALLY"
      ? [
          {
            id: "reopen",
            label:
              p.reopening === row.id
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
  const renderMenu = (row: SifenNumberVoidingRow) => {
    const items = menuItems(row);
    return items.length > 0 ? (
      <MoreActionsMenu
        compact
        label={t("femme.sifenNumberVoiding.moreAria", { label: rowLabel(row) })}
        open={menuFor === row.id}
        onOpenChange={(o) => setMenuFor(o ? row.id : null)}
        triggerTestId="sifen-number-voiding-more"
        items={items}
      />
    ) : null;
  };
  const hasMenu = (rows ?? []).some((row) => menuItems(row).length > 0);
  const hasSend = (rows ?? []).some(submittable);

  // What the row says besides its status: SIFEN's answer, who resolved it, or what to fix. One line when it
  // is just the answer (the long ones are cut and the whole text is in the tooltip).
  const detailCell = (row: SifenNumberVoidingRow) => {
    const resolvedManually = row.status === "RESOLVED_MANUALLY";
    const message = row.message ? t("femme.sifenNumberVoiding.resultMessage", { message: row.message }) : null;
    return (
      <div className="flex min-w-0 flex-col gap-0.5">
        {message ? (
          <span className="block max-w-full truncate text-sm text-ink-3" title={message}>
            {message}
          </span>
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
        {submittable(row) && row.rejectionKind === "STAMP_NOT_OWNED" ? (
          <Text variant="small" className="text-ink-2" data-testid="sifen-number-voiding-stamp-hint">
            {t("femme.sifenNumberVoiding.stampNotOwnedHint")}{" "}
            <Link to="/app/settings/fiscal-stamp" className="font-bold text-primary underline underline-offset-4">
              {t("femme.sifenNumberVoiding.stampNotOwnedLink")}
            </Link>
          </Text>
        ) : null}
        <FieldValidationError id={`voiding-row-${row.id}-err`}>
          {resolvedManually ? p.errors[row.id] || null : null}
        </FieldValidationError>
      </div>
    );
  };
  // Deadline while there is something to do; the date it was sent (or resolved) once there is not.
  const whenCell = (row: SifenNumberVoidingRow) => {
    if (!isVoidingResolved(row)) {
      const deadline = p.deadlineLabel(row.deadlineDate);
      return (
        <span
          className={deadline.overdue ? "font-semibold text-danger" : "text-ink-3"}
          data-testid="sifen-number-voiding-deadline"
        >
          {deadline.text}
        </span>
      );
    }
    const iso = row.resolvedAt ?? row.submittedAt ?? row.createdAt;
    return (
      <span className="text-ink-3" data-testid="sifen-number-voiding-date">
        {iso ? p.fmtDate(iso) : "—"}
      </span>
    );
  };
  // With actions (send / «⋯») the table has little room: the deadline or date goes under the status
  // instead of a column of its own. A tab without actions (Aprobadas) keeps its «Fecha» column.
  const whenInStatus = hasMenu || hasSend;
  const columns: DataTableColumn<SifenNumberVoidingRow>[] = [
    {
      id: "document",
      header: t("femme.sifenNumberVoiding.colDocument"),
      cell: (row) => (
        <span className="flex flex-col leading-tight">
          <span className="font-semibold text-ink">{rowLabel(row)}</span>
          {rowOrigin(row) ? <span className="text-[11px] font-semibold text-ink-3">{rowOrigin(row)}</span> : null}
        </span>
      ),
    },
    {
      id: "status",
      header: whenInStatus ? t("femme.sifenNumberVoiding.colStatusDeadline") : t("femme.sifenNumberVoiding.colStatus"),
      cell: (row) =>
        whenInStatus ? (
          <span className="flex flex-col items-start gap-0.5">
            {p.statusBadge(row.status)}
            <span className="text-[11px] text-ink-3">{whenCell(row)}</span>
          </span>
        ) : (
          p.statusBadge(row.status)
        ),
    },
    {
      id: "detail",
      header: p.tab === "APPROVED" ? t("femme.sifenNumberVoiding.colResponse") : t("femme.sifenNumberVoiding.colDetail"),
      wrap: true,
      cellClassName: "max-w-[12rem] 2xl:max-w-[24rem]",
      cell: detailCell,
    },
    ...(whenInStatus
      ? []
      : [
          {
            id: "when",
            header: t("femme.sifenNumberVoiding.colDate"),
            align: "right" as const,
            cell: whenCell,
          },
        ]),
    ...(hasSend
      ? [
          {
            id: "send",
            header: t("femme.sifenNumberVoiding.colActions"),
            align: "right" as const,
            cell: (row: SifenNumberVoidingRow) =>
              submittable(row) ? (
                <Button
                  type="button"
                  variant="secondary"
                  className={`${ACTION_BUTTON} px-3`}
                  data-testid="sifen-number-voiding-submit"
                  onClick={() => p.onSend(row)}
                >
                  {p.noResponse[row.id] === true
                    ? t("femme.sifenNumberVoiding.retry")
                    : t("femme.sifenNumberVoiding.submit")}
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <div ref={keepScroll}>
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
            <DataTable<SifenNumberVoidingRow>
              className="px-2 pt-2"
              minWidthClassName="min-w-[40rem]"
              testId="sifen-number-voiding-table"
              mobileTestId="sifen-number-voiding-cards"
              rows={rows}
              getRowId={(row) => row.id}
              rowTestId={() => "sifen-number-voiding-row"}
              columns={columns}
              rowActions={hasMenu ? (row) => renderMenu(row) : undefined}
              actionsHeader={t("femme.sifenNumberVoiding.colMore")}
              mobileCard={(row) => (
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold text-ink">{rowLabel(row)}</span>
                    {p.statusBadge(row.status)}
                  </div>
                  {rowOrigin(row) ? <span className="text-xs text-ink-3">{rowOrigin(row)}</span> : null}
                  {detailCell(row)}
                  <span className="text-xs text-ink-3">{whenCell(row)}</span>
                  {submittable(row) ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className={`${ACTION_BUTTON} w-full`}
                      data-testid="sifen-number-voiding-submit"
                      onClick={() => p.onSend(row)}
                    >
                      {p.noResponse[row.id] === true
                        ? t("femme.sifenNumberVoiding.retry")
                        : t("femme.sifenNumberVoiding.submit")}
                    </Button>
                  ) : null}
                </div>
              )}
            />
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
    </div>
  );
}
