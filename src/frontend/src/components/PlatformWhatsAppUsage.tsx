import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, DataTable, Heading, Input, Text } from "@design-system";
import type { DataTableColumn } from "@design-system";
import { translateApiError } from "../api/parseApiErrorMessage";
import {
  fetchUsageReportCsv,
  getUsageReport,
  type UsageReport,
  type UsageReportRow,
} from "../api/platformWhatsapp";
import { triggerBrowserDownload } from "../api/downloadSifenKude";
import { ACTION_BUTTON } from "./actionButtons";
import { FieldValidationError } from "./FieldValidationError";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * HU-WAP-08 criterio 5 (C5b): the monthly consumption per salon and purpose, with the CSV export.
 * Quantities only — no cost is calculated or charged here.
 */
export function PlatformWhatsAppUsage() {
  const { t } = useTranslation();
  const [month, setMonth] = useState("");
  const [report, setReport] = useState<UsageReport | null>(null);
  const [monthError, setMonthError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(
    async (m?: string) => {
      setError(null);
      try {
        const r = await getUsageReport(m);
        setReport(r);
        setMonth(r.month);
      } catch (e) {
        setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
      }
    },
    [t],
  );

  useEffect(() => {
    void load();
  }, [load]);

  function onMonth(value: string) {
    setMonth(value);
    if (!MONTH.test(value)) {
      setMonthError(t("femme.platform.whatsapp.usage.monthInvalid"));
      return;
    }
    setMonthError(null);
    void load(value);
  }

  async function download() {
    if (!report) return;
    setDownloading(true);
    setError(null);
    try {
      const { blob, filename } = await fetchUsageReportCsv(report.month);
      triggerBrowserDownload(blob, filename);
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setDownloading(false);
    }
  }

  /** The last line of the table: the month's total. */
  type UsageLine = UsageReportRow | { total: number; isTotal: true };
  const isTotalLine = (r: UsageLine): r is { total: number; isTotal: true } => "isTotal" in r;
  const num = (pick: (r: UsageReportRow) => number): DataTableColumn<UsageLine>["cell"] => (r) =>
    isTotalLine(r) ? "" : pick(r);
  const usageColumns: DataTableColumn<UsageLine>[] = [
    {
      id: "salon",
      header: t("femme.platform.whatsapp.usage.colSalon"),
      cell: (r) =>
        isTotalLine(r) ? (
          <span className="font-bold">{t("femme.platform.whatsapp.usage.total")}</span>
        ) : (
          r.tenantName
        ),
    },
    { id: "otp", header: t("femme.platform.whatsapp.controls.purpose.OTP"), align: "right", cell: num((r) => r.otp) },
    { id: "booking", header: t("femme.platform.whatsapp.controls.purpose.BOOKING"), align: "right", cell: num((r) => r.booking) },
    { id: "reminder", header: t("femme.platform.whatsapp.controls.purpose.REMINDER"), align: "right", cell: num((r) => r.reminder) },
    { id: "other", header: t("femme.platform.whatsapp.controls.purpose.OTHER"), align: "right", cell: num((r) => r.other) },
    {
      id: "total",
      header: t("femme.platform.whatsapp.controls.todayTotal"),
      align: "right",
      cell: (r) =>
        isTotalLine(r) ? (
          <span className="font-bold" data-testid="whatsapp-usage-total">
            {r.total}
          </span>
        ) : (
          <span className="font-bold">{r.total}</span>
        ),
    },
  ];

  return (
    <section
      className="rounded-[var(--radius-xl)] border border-[var(--color-stone-md)] bg-[var(--color-white)] p-4"
      aria-labelledby="whatsapp-usage-title"
      data-testid="whatsapp-usage"
    >
      <Heading as="h2" id="whatsapp-usage-title">
        {t("femme.platform.whatsapp.usage.title")}
      </Heading>
      <Text variant="muted">{t("femme.platform.whatsapp.usage.lead")}</Text>

      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full min-w-0 sm:max-w-xs">
          <label htmlFor="whatsapp-usage-month" className="text-sm text-[var(--color-ink-2)]">
            {t("femme.platform.whatsapp.usage.month")}
          </label>
          <Input
            id="whatsapp-usage-month"
            className="mt-1"
            type="month"
            value={month}
            invalid={monthError != null}
            aria-describedby={monthError ? "whatsapp-usage-month-error" : undefined}
            onChange={(e) => onMonth(e.target.value)}
          />
          <FieldValidationError id="whatsapp-usage-month-error">{monthError}</FieldValidationError>
        </div>
        <Button
          type="button"
          variant="secondary"
          className={ACTION_BUTTON}
          disabled={!report || downloading}
          data-testid="whatsapp-usage-csv"
          onClick={() => void download()}
        >
          {t("femme.platform.whatsapp.usage.download")}
        </Button>
      </div>

      {error ? (
        <Alert variant="destructive" className="mt-3" data-testid="whatsapp-usage-error">
          {error}
        </Alert>
      ) : null}

      {report ? (
        report.rows.length === 0 ? (
          <Text variant="muted" className="mt-3" data-testid="whatsapp-usage-empty">
            {t("femme.platform.whatsapp.usage.empty")}
          </Text>
        ) : (
          <div className="mt-3 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-default)]">
            <DataTable<UsageLine>
              className="px-2"
              testId="whatsapp-usage-table"
              columns={usageColumns}
              rows={[...report.rows, { total: report.total, isTotal: true }]}
              getRowId={(r) => (isTotalLine(r) ? "total" : r.tenantId)}
              rowTestId={(r) => (isTotalLine(r) ? "whatsapp-usage-total-row" : `whatsapp-usage-row-${r.tenantId}`)}
              minWidthClassName="min-w-[36rem]"
            />
          </div>
        )
      ) : null}
    </section>
  );
}
