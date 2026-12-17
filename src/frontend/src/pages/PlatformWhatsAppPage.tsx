import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, DataTable, Heading, Input, Select, Spinner, Text } from "@design-system";
import type { DataTableColumn } from "@design-system";
import { translateApiError } from "../api/parseApiErrorMessage";
import {
  acknowledgeWhatsAppAlert,
  getWhatsAppStatus,
  refreshWhatsAppTemplates,
  sendWhatsAppTest,
  type WhatsAppStatus,
  type WhatsAppTemplateRow,
} from "../api/platformWhatsapp";
import { ACTION_BUTTON } from "../components/actionButtons";
import { FieldValidationError } from "../components/FieldValidationError";
import { PlatformWhatsAppControls } from "../components/PlatformWhatsAppControls";
import { StatusPill, type StatusTone } from "../components/StatusPill";
import { PlatformWhatsAppUsage } from "../components/PlatformWhatsAppUsage";
import { useDateLocale } from "../i18n/dateLocale";

const STATUS_TONE: Record<string, StatusTone> = {
  APPROVED: "success",
  PENDING: "warning",
  REJECTED: "danger",
  PAUSED: "warning",
  DISABLED: "danger",
  MISSING: "warning",
  UNKNOWN: "neutral",
};

/**
 * HU-WAP-01/02: Platform → WhatsApp. Shows whether the shared channel is on and configured (only
 * the NAMES of missing values, never a secret), the template catalog with the approval status Meta
 * reports, the open platform alerts, and a test send with the example values of the submission.
 */
export default function PlatformWhatsAppPage() {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [testTemplate, setTestTemplate] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await getWhatsAppStatus();
      setStatus(s);
      setTestTemplate((cur) => cur || s.templates[0]?.name || "");
    } catch (e) {
      setError(translateApiError(e, t, "femme.platform.whatsapp.loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    setError(null);
    try {
      setStatus(await refreshWhatsAppTemplates());
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setRefreshing(false);
    }
  }

  async function acknowledge(id: number) {
    setError(null);
    try {
      setStatus(await acknowledgeWhatsAppAlert(id));
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    }
  }

  async function onTestSubmit(ev: FormEvent) {
    ev.preventDefault();
    setTestResult(null);
    setTestError(null);
    if (testPhone.trim() === "") {
      setPhoneError(t("femme.platform.whatsapp.testPhoneRequired"));
      return;
    }
    setPhoneError(null);
    setTesting(true);
    try {
      const r = await sendWhatsAppTest(testPhone.trim(), testTemplate);
      setTestResult(t("femme.platform.whatsapp.testSent", { wamid: r.wamid }));
    } catch (e) {
      setTestError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setTesting(false);
    }
  }

  const fmt = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat(dateLocale, { dateStyle: "short", timeStyle: "short" }).format(
          new Date(iso),
        )
      : "—";

  const templateColumns: DataTableColumn<WhatsAppTemplateRow>[] = [
    { id: "name", header: t("femme.platform.whatsapp.colName"), cell: (tpl) => <span className="font-mono">{tpl.name}</span> },
    {
      id: "category",
      header: t("femme.platform.whatsapp.colCategory"),
      cell: (tpl) => t(`femme.platform.whatsapp.category.${tpl.category}`, tpl.category),
    },
    { id: "variables", header: t("femme.platform.whatsapp.colVariables"), cell: (tpl) => tpl.bodyVariables },
    { id: "buttons", header: t("femme.platform.whatsapp.colButtons"), cell: (tpl) => tpl.buttons },
    {
      id: "status",
      header: t("femme.platform.whatsapp.colStatus"),
      cell: (tpl) => (
        <div data-testid={`whatsapp-template-status-${tpl.name}`}>
          <StatusPill tone={STATUS_TONE[tpl.status] ?? "neutral"} data-status={tpl.status}>
            {t(`femme.platform.whatsapp.status.${tpl.status}`, tpl.status)}
          </StatusPill>
        </div>
      ),
    },
    {
      id: "reason",
      header: t("femme.platform.whatsapp.colReason"),
      wrap: true,
      cellClassName: "max-w-[14rem] break-words",
      cell: (tpl) => tpl.reason ?? "—",
    },
    { id: "checked", header: t("femme.platform.whatsapp.colChecked"), cell: (tpl) => fmt(tpl.checkedAt) },
  ];
  const card =
    "rounded-[var(--radius-xl)] border border-[var(--color-stone-md)] bg-[var(--color-white)] p-4";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <div>
        <Heading as="h1">{t("femme.platform.whatsapp.title")}</Heading>
        <Text variant="muted">{t("femme.platform.whatsapp.lead")}</Text>
      </div>

      {error ? (
        <Alert variant="destructive" data-testid="whatsapp-error">
          {error}
        </Alert>
      ) : null}

      {loading && !status ? (
        <div className="flex items-center gap-2">
          <Spinner size="md" />
          <Text variant="muted">{t("femme.platform.loading")}</Text>
        </div>
      ) : null}

      {status ? (
        <>
          <section className={card} aria-labelledby="whatsapp-channel-title">
            <Heading as="h2" id="whatsapp-channel-title">
              {t("femme.platform.whatsapp.channelTitle")}
            </Heading>
            <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-sm text-[var(--color-ink-2)]">
                  {t("femme.platform.whatsapp.switch")}
                </dt>
                <dd data-testid="whatsapp-switch">
                  <StatusPill tone={status.enabled ? "success" : "neutral"}>
                    {status.enabled
                      ? t("femme.platform.whatsapp.switchOn")
                      : t("femme.platform.whatsapp.switchOff")}
                  </StatusPill>
                </dd>
              </div>
              <div>
                <dt className="text-sm text-[var(--color-ink-2)]">
                  {t("femme.platform.whatsapp.provider")}
                </dt>
                <dd data-testid="whatsapp-provider">
                  {status.provider === "fake"
                    ? t("femme.platform.whatsapp.providerFake")
                    : t("femme.platform.whatsapp.providerMeta")}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-[var(--color-ink-2)]">
                  {t("femme.platform.whatsapp.operational")}
                </dt>
                <dd data-testid="whatsapp-operational">
                  <StatusPill tone={status.operational ? "success" : "danger"}>
                    {status.operational
                      ? t("femme.platform.whatsapp.yes")
                      : t("femme.platform.whatsapp.no")}
                  </StatusPill>
                </dd>
              </div>
              <div>
                <dt className="text-sm text-[var(--color-ink-2)]">
                  {t("femme.platform.whatsapp.apiVersion")}
                </dt>
                <dd>{status.apiVersion}</dd>
              </div>
            </dl>
            {status.configurationProblems.length > 0 ? (
              <Alert variant="destructive" className="mt-3" data-testid="whatsapp-config-problems">
                <p>{t("femme.platform.whatsapp.missingTitle")}</p>
                <ul className="mt-1 list-disc pl-5 font-mono text-[12px]">
                  {status.configurationProblems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
          </section>

          {/* HU-WAP-08 (C5b): emergency switch, number health, consumption and limits */}
          <PlatformWhatsAppControls />

          <section className={card} aria-labelledby="whatsapp-alerts-title">
            <Heading as="h2" id="whatsapp-alerts-title">
              {t("femme.platform.whatsapp.alertsTitle")}
            </Heading>
            {status.alerts.length === 0 ? (
              <Text variant="muted" data-testid="whatsapp-no-alerts">
                {t("femme.platform.whatsapp.noAlerts")}
              </Text>
            ) : (
              <ul className="mt-2 flex flex-col gap-2" data-testid="whatsapp-alerts">
                {status.alerts.map((a) => (
                  <li
                    key={a.id}
                    data-testid={`whatsapp-alert-${a.id}`}
                    className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <Text className="font-medium">
                        {t(`femme.platform.whatsapp.alertCategory.${a.category}`, a.category)} —{" "}
                        <span className="font-mono text-[12px]">{a.subject}</span>
                      </Text>
                      {a.detail ? (
                        <Text variant="muted" className="break-words text-[12px]">
                          {a.detail}
                        </Text>
                      ) : null}
                      <Text variant="muted" className="text-[11px]">
                        {fmt(a.createdAt)}
                      </Text>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      className={ACTION_BUTTON}
                      onClick={() => void acknowledge(a.id)}
                    >
                      {t("femme.platform.whatsapp.acknowledge")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <PlatformWhatsAppUsage />

          <section className={card} aria-labelledby="whatsapp-templates-title">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <Heading as="h2" id="whatsapp-templates-title">
                  {t("femme.platform.whatsapp.templatesTitle")}
                </Heading>
                <Text variant="muted">{t("femme.platform.whatsapp.templatesLead")}</Text>
              </div>
              <Button
                type="button"
                variant="secondary"
                className={ACTION_BUTTON}
                disabled={refreshing}
                data-testid="whatsapp-refresh"
                onClick={() => void refresh()}
              >
                {refreshing
                  ? t("femme.platform.whatsapp.refreshing")
                  : t("femme.platform.whatsapp.refresh")}
              </Button>
            </div>
            <div className="mt-3 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-default)]">
              <DataTable
                className="px-2"
                testId="whatsapp-templates"
                columns={templateColumns}
                rows={status.templates}
                getRowId={(tpl) => tpl.name}
                rowTestId={(tpl) => `whatsapp-template-${tpl.name}`}
                minWidthClassName="min-w-[48rem]"
                mobileCard={(tpl) => (
                  <div className="flex min-w-0 flex-col gap-1 py-1">
                    <span className="font-mono text-[12px] font-medium">{tpl.name}</span>
                    <div data-testid={`whatsapp-template-status-${tpl.name}`}>
                      <StatusPill tone={STATUS_TONE[tpl.status] ?? "neutral"} data-status={tpl.status}>
                        {t(`femme.platform.whatsapp.status.${tpl.status}`, tpl.status)}
                      </StatusPill>
                    </div>
                    {tpl.reason ? <span className="text-[12px] break-words">{tpl.reason}</span> : null}
                    <span className="text-[11px] text-[var(--color-ink-3)]">{fmt(tpl.checkedAt)}</span>
                  </div>
                )}
              />
            </div>
          </section>

          <section className={card} aria-labelledby="whatsapp-test-title">
            <Heading as="h2" id="whatsapp-test-title">
              {t("femme.platform.whatsapp.testTitle")}
            </Heading>
            <Text variant="muted">{t("femme.platform.whatsapp.testLead")}</Text>
            <form
              className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end"
              onSubmit={(ev) => void onTestSubmit(ev)}
              noValidate
            >
              <div className="w-full min-w-0 sm:max-w-xs">
                <label htmlFor="whatsapp-test-template" className="text-sm text-[var(--color-ink-2)]">
                  {t("femme.platform.whatsapp.testTemplate")}
                </label>
                <Select
                  id="whatsapp-test-template"
                  className="mt-1 w-full"
                  value={testTemplate}
                  onChange={(e) => setTestTemplate(e.target.value)}
                >
                  {status.templates.map((tpl) => (
                    <option key={tpl.name} value={tpl.name}>
                      {tpl.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="w-full min-w-0 sm:max-w-xs">
                <label htmlFor="whatsapp-test-phone" className="text-sm text-[var(--color-ink-2)]">
                  {t("femme.platform.whatsapp.testPhone")}
                </label>
                <Input
                  id="whatsapp-test-phone"
                  className="mt-1"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder={t("femme.platform.whatsapp.testPhonePlaceholder")}
                  value={testPhone}
                  invalid={phoneError != null}
                  aria-describedby={phoneError ? "whatsapp-test-phone-error" : undefined}
                  onChange={(e) => setTestPhone(e.target.value)}
                />
                <FieldValidationError id="whatsapp-test-phone-error">
                  {phoneError}
                </FieldValidationError>
              </div>
              <Button
                type="submit"
                className={ACTION_BUTTON}
                disabled={testing || testTemplate === ""}
                data-testid="whatsapp-test-send"
              >
                {testing
                  ? t("femme.platform.whatsapp.testSending")
                  : t("femme.platform.whatsapp.testSend")}
              </Button>
            </form>
            {testResult ? (
              <Alert variant="success" className="mt-3" data-testid="whatsapp-test-result">
                {testResult}
              </Alert>
            ) : null}
            {testError ? (
              <Alert variant="destructive" className="mt-3" data-testid="whatsapp-test-error">
                {testError}
              </Alert>
            ) : null}
          </section>
        </>
      ) : null}
    </div>
  );
}
