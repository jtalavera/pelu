import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, DataTable, Heading, Input, Spinner, Text } from "@design-system";
import type { DataTableColumn } from "@design-system";
import {
  getQuotas,
  saveQuotaDefaults,
  saveSalonQuota,
  type QuotaDefaults,
  type QuotaScreen,
  type SalonQuota,
} from "../api/platformQuotas";
import { acknowledgeWhatsAppAlert } from "../api/platformWhatsapp";
import { translateApiError } from "../api/parseApiErrorMessage";
import { ACTION_BUTTON } from "../components/actionButtons";
import { FieldValidationError } from "../components/FieldValidationError";
import { StatusPill, type StatusTone } from "../components/StatusPill";
import { useDateLocale } from "../i18n/dateLocale";

const MAX = 1_000_000;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

type Status = "none" | "ok" | "warn" | "blocked" | "exceeded";

const STATUS_TONE: Record<Status, StatusTone> = {
  none: "neutral",
  ok: "success",
  warn: "warning",
  blocked: "danger",
  exceeded: "danger",
};

/** Where a salon stands against a quota. WhatsApp is cut at the quota; invoices only alert past it. */
function statusOf(kind: "whatsapp" | "invoices", used: number, limit: number, warnPercent: number): Status {
  if (limit <= 0) return "none";
  if (kind === "whatsapp" && used >= limit) return "blocked";
  if (kind === "invoices" && used > limit) return "exceeded";
  if (used * 100 >= limit * warnPercent) return "warn";
  return "ok";
}

/** A whole number in 0..max, or `null` when the text is not one. */
function parseLimit(raw: string, max: number): number | null {
  const s = raw.trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
}

/**
 * Platform → Monthly quotas: the default WhatsApp and invoices quota of every salon, an optional
 * quota of one salon, what each used this month and the open quota alerts. WhatsApp stops at the
 * quota (notices go by email); invoices only alert the platform owners — issuing is never blocked.
 */
export default function PlatformQuotasPage() {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const [screen, setScreen] = useState<QuotaScreen | null>(null);
  const [month, setMonth] = useState("");
  const [monthError, setMonthError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [defaultsForm, setDefaultsForm] = useState<Record<keyof QuotaDefaults, string> | null>(null);
  const [defaultsErrors, setDefaultsErrors] = useState<Partial<Record<keyof QuotaDefaults, string>>>({});
  const [defaultsSaved, setDefaultsSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const [editing, setEditing] = useState<SalonQuota | null>(null);
  const [ownForm, setOwnForm] = useState({ whatsapp: "", invoices: "" });
  const [ownErrors, setOwnErrors] = useState<{ whatsapp?: string; invoices?: string }>({});
  const [ownSaved, setOwnSaved] = useState(false);

  const apply = useCallback((s: QuotaScreen, resetDefaults: boolean) => {
    setScreen(s);
    setMonth(s.overview.month);
    if (resetDefaults) {
      const d = s.overview.defaults;
      setDefaultsForm({
        whatsappMonthlyPerSalon: String(d.whatsappMonthlyPerSalon),
        invoicesMonthlyPerSalon: String(d.invoicesMonthlyPerSalon),
        warnPercent: String(d.warnPercent),
      });
    }
  }, []);

  const load = useCallback(
    async (m?: string, resetDefaults = false) => {
      setError(null);
      try {
        apply(await getQuotas(m), resetDefaults);
      } catch (e) {
        setError(translateApiError(e, t, "femme.platform.quotas.loadError"));
      }
    },
    [apply, t],
  );

  useEffect(() => {
    void load(undefined, true);
  }, [load]);

  const fmt = (iso: string) =>
    new Intl.DateTimeFormat(dateLocale, { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

  function onMonth(value: string) {
    setMonth(value);
    if (!MONTH.test(value)) {
      setMonthError(t("femme.platform.quotas.monthInvalid"));
      return;
    }
    setMonthError(null);
    void load(value);
  }

  async function acknowledge(id: number) {
    setError(null);
    try {
      await acknowledgeWhatsAppAlert(id);
      await load(month && MONTH.test(month) ? month : undefined);
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    }
  }

  async function onSaveDefaults(ev: FormEvent) {
    ev.preventDefault();
    if (!defaultsForm) return;
    setDefaultsSaved(false);
    setError(null);
    const next: Partial<Record<keyof QuotaDefaults, string>> = {};
    const wa = parseLimit(defaultsForm.whatsappMonthlyPerSalon, MAX);
    const inv = parseLimit(defaultsForm.invoicesMonthlyPerSalon, MAX);
    const warn = parseLimit(defaultsForm.warnPercent, 100);
    const limitMsg = (example: string) =>
      t("femme.platform.quotas.limitInvalid", { max: MAX.toLocaleString(dateLocale), example });
    if (wa === null) next.whatsappMonthlyPerSalon = limitMsg("500");
    if (inv === null) next.invoicesMonthlyPerSalon = limitMsg("300");
    if (warn === null || warn < 1) next.warnPercent = t("femme.platform.quotas.percentInvalid");
    setDefaultsErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    try {
      apply(
        await saveQuotaDefaults({
          whatsappMonthlyPerSalon: wa as number,
          invoicesMonthlyPerSalon: inv as number,
          warnPercent: warn as number,
        }),
        true,
      );
      setDefaultsSaved(true);
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSaving(false);
    }
  }

  function startEdit(s: SalonQuota) {
    setEditing(s);
    setOwnForm({
      whatsapp: s.whatsappOverride == null ? "" : String(s.whatsappOverride),
      invoices: s.invoicesOverride == null ? "" : String(s.invoicesOverride),
    });
    setOwnErrors({});
    setOwnSaved(false);
  }

  async function submitOwn(wa: number | null, inv: number | null) {
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      apply(await saveSalonQuota(editing.tenantId, wa, inv), false);
      setOwnSaved(true);
      setEditing(null);
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSaving(false);
    }
  }

  function onSaveOwn(ev: FormEvent) {
    ev.preventDefault();
    const next: { whatsapp?: string; invoices?: string } = {};
    const wa = parseLimit(ownForm.whatsapp, MAX);
    const inv = parseLimit(ownForm.invoices, MAX);
    const msg = t("femme.platform.quotas.ownInvalid", { max: MAX.toLocaleString(dateLocale) });
    if (ownForm.whatsapp.trim() !== "" && wa === null) next.whatsapp = msg;
    if (ownForm.invoices.trim() !== "" && inv === null) next.invoices = msg;
    setOwnErrors(next);
    if (Object.keys(next).length > 0) return;
    void submitOwn(wa, inv);
  }

  const card =
    "rounded-[var(--radius-xl)] border border-[var(--color-stone-md)] bg-[var(--color-white)] p-4";

  if (!screen || !defaultsForm) {
    return error ? (
      <Alert variant="destructive" data-testid="quotas-error">
        {error}
      </Alert>
    ) : (
      <div className="flex items-center gap-2">
        <Spinner size="md" />
        <Text variant="muted">{t("femme.platform.loading")}</Text>
      </div>
    );
  }

  const { overview, alerts } = screen;
  const warnPercent = overview.defaults.warnPercent;

  function usageCell(kind: "whatsapp" | "invoices", s: SalonQuota) {
    const used = kind === "whatsapp" ? s.whatsappUsed : s.invoicesUsed;
    const limit = kind === "whatsapp" ? s.whatsappLimit : s.invoicesLimit;
    const own = kind === "whatsapp" ? s.whatsappOverride : s.invoicesOverride;
    const status = statusOf(kind, used, limit, warnPercent);
    return (
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1"
        data-testid={`quota-${kind}-${s.tenantId}`}
        data-status={status}
      >
        <span className="tabular-nums font-medium">
          {limit > 0
            ? t("femme.platform.quotas.usedOf", { used, limit })
            : t("femme.platform.quotas.usedNoLimit", { used })}
        </span>
        <StatusPill tone={STATUS_TONE[status]}>{t(`femme.platform.quotas.status.${status}`)}</StatusPill>
        <span className="text-[11px] text-[var(--color-ink-3)]">
          {own == null ? t("femme.platform.quotas.default") : t("femme.platform.quotas.own")}
        </span>
      </div>
    );
  }

  const isOver = (s: SalonQuota) =>
    statusOf("whatsapp", s.whatsappUsed, s.whatsappLimit, warnPercent) === "blocked" ||
    statusOf("invoices", s.invoicesUsed, s.invoicesLimit, warnPercent) === "exceeded";

  const editButton = (s: SalonQuota) => (
    <Button
      type="button"
      variant="secondary"
      className={ACTION_BUTTON}
      data-testid={`quota-edit-${s.tenantId}`}
      onClick={() => startEdit(s)}
    >
      {t("femme.platform.quotas.edit")}
    </Button>
  );

  const columns: DataTableColumn<SalonQuota>[] = [
    {
      id: "salon",
      header: t("femme.platform.quotas.colSalon"),
      cell: (s) => <span className="font-medium">{s.tenantName}</span>,
    },
    { id: "whatsapp", header: t("femme.platform.quotas.colWhatsapp"), cell: (s) => usageCell("whatsapp", s) },
    { id: "invoices", header: t("femme.platform.quotas.colInvoices"), cell: (s) => usageCell("invoices", s) },
    {
      id: "actions",
      header: t("femme.platform.quotas.colActions"),
      align: "right",
      cell: (s) => editButton(s),
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="platform-quotas">
      <div>
        <Heading as="h1">{t("femme.platform.quotas.title")}</Heading>
        <Text variant="muted">{t("femme.platform.quotas.lead")}</Text>
      </div>

      {error ? (
        <Alert variant="destructive" data-testid="quotas-error">
          {error}
        </Alert>
      ) : null}

      <section className={card} aria-labelledby="quotas-alerts-title">
        <Heading as="h2" id="quotas-alerts-title">
          {t("femme.platform.quotas.alertsTitle")}
        </Heading>
        {alerts.length === 0 ? (
          <Text variant="muted" data-testid="quotas-no-alerts">
            {t("femme.platform.quotas.noAlerts")}
          </Text>
        ) : (
          <ul className="mt-2 flex flex-col gap-2" data-testid="quotas-alerts">
            {alerts.map((a) => (
              <li
                key={a.id}
                data-testid={`quotas-alert-${a.id}`}
                data-category={a.category}
                className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <Text className="font-medium">
                    {t(`femme.platform.whatsapp.alertCategory.${a.category}`, a.category)}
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
                  {t("femme.platform.quotas.acknowledge")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card} aria-labelledby="quotas-defaults-title" data-testid="quotas-defaults">
        <Heading as="h2" id="quotas-defaults-title">
          {t("femme.platform.quotas.defaultsTitle")}
        </Heading>
        <Text variant="muted">{t("femme.platform.quotas.defaultsLead")}</Text>
        <form className="mt-3 flex flex-col gap-4" onSubmit={(ev) => void onSaveDefaults(ev)} noValidate>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {(
              [
                ["whatsappMonthlyPerSalon", "whatsappDefault"],
                ["invoicesMonthlyPerSalon", "invoicesDefault"],
                ["warnPercent", "warnPercent"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="min-w-0">
                <label htmlFor={`quota-default-${key}`} className="text-sm font-medium text-[var(--color-ink)]">
                  {t(`femme.platform.quotas.${label}`)}
                </label>
                <Input
                  id={`quota-default-${key}`}
                  className="mt-1"
                  type="number"
                  inputMode="numeric"
                  min={key === "warnPercent" ? 1 : 0}
                  max={key === "warnPercent" ? 100 : MAX}
                  value={defaultsForm[key]}
                  invalid={defaultsErrors[key] != null}
                  aria-describedby={`quota-default-${key}-hint${defaultsErrors[key] ? ` quota-default-${key}-error` : ""}`}
                  onChange={(e) => {
                    setDefaultsForm({ ...defaultsForm, [key]: e.target.value });
                    setDefaultsSaved(false);
                  }}
                />
                <p id={`quota-default-${key}-hint`} className="mt-1 text-[12px] text-[var(--color-ink-3)]">
                  {t(`femme.platform.quotas.${label}Hint`)}
                </p>
                <FieldValidationError id={`quota-default-${key}-error`}>{defaultsErrors[key]}</FieldValidationError>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" className={ACTION_BUTTON} disabled={saving} data-testid="quotas-defaults-save">
              {saving ? t("femme.platform.quotas.saving") : t("femme.platform.quotas.saveDefaults")}
            </Button>
            {defaultsSaved ? (
              <Alert variant="success" data-testid="quotas-defaults-saved">
                {t("femme.platform.quotas.savedDefaults")}
              </Alert>
            ) : null}
          </div>
        </form>
      </section>

      <section className={card} aria-labelledby="quotas-salons-title" data-testid="quotas-salons">
        <Heading as="h2" id="quotas-salons-title">
          {t("femme.platform.quotas.salonsTitle")}
        </Heading>
        <Text variant="muted">{t("femme.platform.quotas.salonsLead")}</Text>
        <div className="mt-3 flex flex-col gap-1 sm:max-w-xs">
          <label htmlFor="quotas-month" className="text-sm text-[var(--color-ink-2)]">
            {t("femme.platform.quotas.month")}
          </label>
          <Input
            id="quotas-month"
            type="month"
            value={month}
            invalid={monthError != null}
            aria-describedby={monthError ? "quotas-month-error" : undefined}
            onChange={(e) => onMonth(e.target.value)}
          />
          <FieldValidationError id="quotas-month-error">{monthError}</FieldValidationError>
        </div>
        {overview.salons.length === 0 ? (
          <Text variant="muted" className="mt-3">
            {t("femme.platform.quotas.empty")}
          </Text>
        ) : (
          <div className="mt-3 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-default)]">
            <DataTable
              className="px-2"
              testId="quotas-table"
              columns={columns}
              rows={overview.salons}
              getRowId={(s) => s.tenantId}
              rowTestId={(s) => `quota-row-${s.tenantId}`}
              rowAttributes={(s) => ({ "data-over": isOver(s) ? "true" : "false" })}
              minWidthClassName="min-w-[44rem]"
              mobileCard={(s) => (
                <div className="flex min-w-0 flex-col gap-2 py-1">
                  <span className="font-medium">{s.tenantName}</span>
                  <div className="flex flex-col gap-1 text-[12px]">
                    <span className="text-[11px] uppercase text-[var(--color-ink-3)]">
                      {t("femme.platform.quotas.colWhatsapp")}
                    </span>
                    {usageCell("whatsapp", s)}
                    <span className="text-[11px] uppercase text-[var(--color-ink-3)]">
                      {t("femme.platform.quotas.colInvoices")}
                    </span>
                    {usageCell("invoices", s)}
                  </div>
                  <div>{editButton(s)}</div>
                </div>
              )}
            />
          </div>
        )}
        {ownSaved ? (
          <Alert variant="success" className="mt-3" data-testid="quotas-own-saved">
            {t("femme.platform.quotas.savedOwn")}
          </Alert>
        ) : null}
      </section>

      {editing ? (
        <section className={card} aria-labelledby="quotas-edit-title" data-testid="quotas-edit">
          <Heading as="h2" id="quotas-edit-title">
            {t("femme.platform.quotas.editTitle", { name: editing.tenantName })}
          </Heading>
          <Text variant="muted">{t("femme.platform.quotas.editLead")}</Text>
          <form className="mt-3 flex flex-col gap-4" onSubmit={onSaveOwn} noValidate>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {(
                [
                  ["whatsapp", "whatsappOwn"],
                  ["invoices", "invoicesOwn"],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="min-w-0">
                  <label htmlFor={`quota-own-${key}`} className="text-sm font-medium text-[var(--color-ink)]">
                    {t(`femme.platform.quotas.${label}`)}
                  </label>
                  <Input
                    id={`quota-own-${key}`}
                    className="mt-1"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX}
                    placeholder={t("femme.platform.quotas.ownPlaceholder")}
                    value={ownForm[key]}
                    invalid={ownErrors[key] != null}
                    aria-describedby={ownErrors[key] ? `quota-own-${key}-error` : undefined}
                    onChange={(e) => setOwnForm({ ...ownForm, [key]: e.target.value })}
                  />
                  <FieldValidationError id={`quota-own-${key}-error`}>{ownErrors[key]}</FieldValidationError>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" className={ACTION_BUTTON} disabled={saving} data-testid="quotas-own-save">
                {t("femme.platform.quotas.saveOwn")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className={ACTION_BUTTON}
                disabled={saving}
                data-testid="quotas-own-clear"
                onClick={() => void submitOwn(null, null)}
              >
                {t("femme.platform.quotas.clearOwn")}
              </Button>
              <Button type="button" variant="secondary" className={ACTION_BUTTON} onClick={() => setEditing(null)}>
                {t("femme.platform.quotas.cancel")}
              </Button>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}
