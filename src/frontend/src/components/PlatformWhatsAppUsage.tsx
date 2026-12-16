import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Heading, Input, Text } from "@design-system";
import { translateApiError } from "../api/parseApiErrorMessage";
import { fetchUsageReportCsv, getUsageReport, type UsageReport } from "../api/platformWhatsapp";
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

  const th = "px-3 py-2 text-left text-[11px] font-medium uppercase text-[var(--color-ink-3)]";
  const thNum = `${th} text-right`;
  const td = "px-3 py-2 align-top text-[12px] text-[var(--color-ink)]";
  const tdNum = `${td} text-right tabular-nums`;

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
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse" data-testid="whatsapp-usage-table">
              <thead>
                <tr>
                  <th className={th}>{t("femme.platform.whatsapp.usage.colSalon")}</th>
                  <th className={thNum}>{t("femme.platform.whatsapp.controls.purpose.OTP")}</th>
                  <th className={thNum}>{t("femme.platform.whatsapp.controls.purpose.BOOKING")}</th>
                  <th className={thNum}>{t("femme.platform.whatsapp.controls.purpose.REMINDER")}</th>
                  <th className={thNum}>{t("femme.platform.whatsapp.controls.purpose.OTHER")}</th>
                  <th className={thNum}>{t("femme.platform.whatsapp.controls.todayTotal")}</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr
                    key={r.tenantId}
                    data-testid={`whatsapp-usage-row-${r.tenantId}`}
                    className="border-t border-[var(--color-stone-md)]"
                  >
                    <td className={td}>{r.tenantName}</td>
                    <td className={tdNum}>{r.otp}</td>
                    <td className={tdNum}>{r.booking}</td>
                    <td className={tdNum}>{r.reminder}</td>
                    <td className={tdNum}>{r.other}</td>
                    <td className={`${tdNum} font-bold`}>{r.total}</td>
                  </tr>
                ))}
                <tr className="border-t border-[var(--color-stone-md)]">
                  <td className={`${td} font-bold`} colSpan={5}>
                    {t("femme.platform.whatsapp.usage.total")}
                  </td>
                  <td className={`${tdNum} font-bold`} data-testid="whatsapp-usage-total">
                    {report.total}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )
      ) : null}
    </section>
  );
}
