import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useKeepScrollOnChange } from "../hooks/useKeepScrollOnChange";
import { useTranslation } from "react-i18next";
import { Alert, Button, Input, Label, PageSizeSelect, Pagination, Spinner, Text } from "@design-system";
import { listClientNotices, type ClientNotice, type ClientNoticeQuery } from "../api/clientNotices";
import { translateApiError } from "../api/parseApiErrorMessage";
import { useDateLocale } from "../i18n/dateLocale";
import { oneMonthAgoYmd } from "../lib/dateRange";
import { ACTION_BUTTON } from "./actionButtons";
import { StatusPill, type StatusTone } from "./StatusPill";

/** HU-106: the log keeps three months; «Desde» cannot go further back (the server clamps it too). */
const RETENTION_DAYS = 90;

type Channel = "" | "WHATSAPP" | "EMAIL";

const TONE: Record<string, StatusTone> = {
  SENT: "success",
  DELIVERED: "success",
  READ: "success",
  PENDING: "info",
  FAILED: "danger",
  NOT_SENT: "warning",
  CANCELLED: "neutral",
};

/** `YYYY-MM-DD` of the oldest day the log can show (local). */
function retentionFloorYmd(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - RETENTION_DAYS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function defaultFilters() {
  return { from: oneMonthAgoYmd(), to: "", q: "" };
}

function ChannelIcon({ channel }: { channel: ClientNotice["channel"] }) {
  const common = {
    viewBox: "0 0 24 24",
    width: 20,
    height: 20,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  return channel === "WHATSAPP" ? (
    <svg {...common}>
      <path d="M4 20l1.3-4.2A8 8 0 1 1 8.4 19z" />
      <path d="M9.5 9.5c.3 2 2 3.7 4 4l1.2-1.2 1.6.8c-.3 1-1.2 1.6-2.2 1.5-3-.3-5.4-2.7-5.7-5.7 0-1 .6-1.8 1.5-2.2l.8 1.6z" />
    </svg>
  ) : (
    <svg {...common}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3.5 7l8.5 6 8.5-6" />
    </svg>
  );
}

/**
 * HU-106: «Avisos enviados» — every notice (or attempt) to the salon's clients, by WhatsApp and by
 * email, newest first, for a quick check of what went out and what did not. Two quick filters
 * (channel, «only problems») apply at once; the search box and the dates are under «Filtros».
 */
export function ClientNoticesPanel() {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();

  const [rows, setRows] = useState<ClientNotice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);

  const [channel, setChannel] = useState<Channel>("");
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [applied, setApplied] = useState(defaultFilters);
  const [draft, setDraft] = useState(defaultFilters);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const keepScroll = useKeepScrollOnChange([applied, channel, problemsOnly, filtersOpen, page, pageSize, rows]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query: ClientNoticeQuery = {
        channel,
        status: problemsOnly ? "PROBLEMS" : "",
        ...applied,
        page,
        size: pageSize,
      };
      const res = await listClientNotices(query);
      setRows(res.content);
      setTotalElements(res.totalElements);
      setTotalPages(res.totalPages);
    } catch (err) {
      setError(translateApiError(err, t, "femme.notices.loadError"));
    } finally {
      setLoading(false);
    }
  }, [channel, problemsOnly, applied, page, pageSize, t]);

  useEffect(() => {
    void load();
  }, [load]);

  function onSearch(e: FormEvent) {
    e.preventDefault();
    if (draft.from && draft.to && draft.from > draft.to) {
      setRangeError(t("femme.notices.rangeInvalid"));
      return;
    }
    setRangeError(null);
    setPage(0);
    setApplied({ ...draft });
  }

  function onClear() {
    const defaults = defaultFilters();
    setRangeError(null);
    setDraft(defaults);
    setApplied(defaults);
    setChannel("");
    setProblemsOnly(false);
    setPage(0);
  }

  function pickChannel(next: Channel) {
    setChannel(next);
    setPage(0);
  }

  function fmtDateTime(iso: string): string {
    try {
      return new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  function fmtTurno(iso: string): string {
    try {
      return new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  const showingFrom = totalElements === 0 ? 0 : page * pageSize + 1;
  const showingTo = Math.min(totalElements, (page + 1) * pageSize);
  const channels: { value: Channel; label: string }[] = [
    { value: "", label: t("femme.notices.channelAll") },
    { value: "WHATSAPP", label: t("femme.notices.channelWhatsapp") },
    { value: "EMAIL", label: t("femme.notices.channelEmail") },
  ];

  return (
    <div ref={keepScroll} className="flex flex-col gap-3" data-testid="notices-panel">
      <form role="search" onSubmit={onSearch} className="flex flex-col gap-3">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <Label htmlFor="notices-q" className="sr-only">
              {t("femme.notices.searchLabel")}
            </Label>
            <Input
              id="notices-q"
              type="search"
              value={draft.q}
              onChange={(e) => setDraft((d) => ({ ...d, q: e.target.value }))}
              placeholder={t("femme.notices.searchPlaceholder")}
            />
          </div>
          <Button type="submit" className="min-h-11" data-testid="notices-search">
            {t("femme.notices.search")}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2" data-testid="notices-quick-filters">
          <div role="group" aria-label={t("femme.notices.channelGroup")} className="flex flex-wrap gap-2">
            {channels.map((c) => (
              <Button
                key={c.value || "all"}
                type="button"
                variant={channel === c.value ? "primary" : "outline"}
                className={ACTION_BUTTON}
                aria-pressed={channel === c.value}
                data-testid={`notices-channel-${c.value || "all"}`}
                onClick={() => pickChannel(c.value)}
              >
                {c.label}
              </Button>
            ))}
          </div>
          <Button
            type="button"
            variant={problemsOnly ? "primary" : "outline"}
            className={ACTION_BUTTON}
            aria-pressed={problemsOnly}
            data-testid="notices-problems"
            onClick={() => {
              setProblemsOnly((v) => !v);
              setPage(0);
            }}
          >
            {t("femme.notices.onlyProblems")}
          </Button>
        </div>

        <button
          type="button"
          aria-expanded={filtersOpen}
          aria-controls="notices-filters"
          data-testid="notices-filters-toggle"
          onClick={() => setFiltersOpen((o) => !o)}
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 text-left font-heading font-extrabold text-ink"
        >
          {t("femme.notices.filtersToggle")}
          <span aria-hidden className={`text-ink-3 transition-transform ${filtersOpen ? "rotate-180" : ""}`}>
            ⌄
          </span>
        </button>
        {filtersOpen ? (
          <div id="notices-filters" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="notices-from">{t("femme.notices.filterFrom")}</Label>
                <Input
                  id="notices-from"
                  type="date"
                  min={retentionFloorYmd()}
                  value={draft.from}
                  onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
                  invalid={!!rangeError}
                  aria-describedby={rangeError ? "notices-range-err" : undefined}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="notices-to">{t("femme.notices.filterTo")}</Label>
                <Input
                  id="notices-to"
                  type="date"
                  value={draft.to}
                  onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                  invalid={!!rangeError}
                  aria-describedby={rangeError ? "notices-range-err" : undefined}
                />
              </div>
            </div>
            {rangeError ? (
              <p id="notices-range-err" role="alert" className="text-sm font-medium text-danger">
                {rangeError}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="secondary" className="min-h-11">
                {t("femme.notices.search")}
              </Button>
              <Button type="button" variant="ghost" className="min-h-11" onClick={onClear} data-testid="notices-clear">
                {t("femme.notices.clear")}
              </Button>
            </div>
          </div>
        ) : null}
      </form>

      {error ? (
        <Alert variant="destructive" title={t("femme.notices.errorTitle")}>
          {error}
        </Alert>
      ) : null}

      <div className="rounded-card border border-line bg-surface shadow-sm">
        {loading ? (
          <div className="flex items-center gap-3 p-4">
            <Spinner size="md" />
            <Text>{t("femme.notices.loading")}</Text>
          </div>
        ) : rows.length === 0 ? (
          <Text variant="muted" className="p-4" data-testid="notices-empty">
            {problemsOnly ? t("femme.notices.emptyProblems") : t("femme.notices.empty")}
          </Text>
        ) : (
          <ul data-testid="notices-list">
            {rows.map((row) => (
              <li
                key={row.id}
                data-testid="notice-row"
                data-channel={row.channel}
                data-status={row.status}
                data-purpose={row.purpose}
                className="grid min-h-16 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 border-t border-line px-4 py-3 first:border-t-0 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
              >
                <span
                  className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-lt text-primary"
                  title={row.channel === "WHATSAPP" ? t("femme.notices.channelWhatsapp") : t("femme.notices.channelEmail")}
                  data-testid="notice-row-channel"
                >
                  <ChannelIcon channel={row.channel} />
                  <span className="sr-only">
                    {row.channel === "WHATSAPP" ? t("femme.notices.channelWhatsapp") : t("femme.notices.channelEmail")}
                  </span>
                </span>
                <div className="min-w-0">
                  <div className="break-words font-semibold text-ink" data-testid="notice-row-title">
                    {t(`femme.notices.purposes.${row.purpose}`, { defaultValue: row.purpose })}
                    <span className="font-normal text-ink-3"> · </span>
                    <span data-testid="notice-row-client">{row.clientName ?? t("femme.notices.noClient")}</span>
                  </div>
                  <div className="break-words text-sm text-ink-3">
                    <span data-testid="notice-row-recipient">{row.recipient}</span>
                    {" · "}
                    <span data-testid="notice-row-when">{fmtDateTime(row.occurredAt)}</span>
                  </div>
                  {row.appointmentStartAt ? (
                    <div className="text-sm text-ink-3" data-testid="notice-row-turno">
                      {t("femme.notices.forTurno", { when: fmtTurno(row.appointmentStartAt) })}
                    </div>
                  ) : null}
                  {row.subject ? (
                    <div className="break-words text-sm text-ink-2" data-testid="notice-row-subject">
                      {row.subject}
                    </div>
                  ) : null}
                  {row.errorCode ? (
                    <div className="break-words text-sm font-medium text-danger" data-testid="notice-row-error">
                      {t("femme.notices.reason", {
                        reason: t(`femme.notices.errors.${row.errorCode}`, { defaultValue: row.errorCode }),
                      })}
                    </div>
                  ) : null}
                  {row.emailFallback ? (
                    <div className="text-sm text-ink-2" data-testid="notice-row-fallback">
                      {t("femme.notices.emailFallback")}
                    </div>
                  ) : null}
                </div>
                <div className="col-start-2 sm:col-start-3 sm:row-start-1">
                  <StatusPill tone={TONE[row.status] ?? "neutral"} data-testid="notice-row-status">
                    {t(`femme.notices.statuses.${row.status}`, { defaultValue: row.status })}
                  </StatusPill>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
          <PageSizeSelect
            value={pageSize}
            onChange={(s) => {
              setPageSize(s);
              setPage(0);
            }}
            label={t("femme.pagination.rowsPerPage")}
          />
          <Text variant="small" className="text-ink-3">
            {t("femme.pagination.showingRange", { from: showingFrom, to: showingTo, total: totalElements })}
          </Text>
          <Pagination
            page={page + 1}
            pageCount={Math.max(1, totalPages)}
            onPageChange={(p) => setPage(p - 1)}
            previousLabel={t("femme.pagination.previous")}
            nextLabel={t("femme.pagination.next")}
          />
        </div>
      </div>
      <Text variant="muted" className="text-xs" data-testid="notices-retention-note">
        {t("femme.notices.retentionNote")}
      </Text>
    </div>
  );
}
