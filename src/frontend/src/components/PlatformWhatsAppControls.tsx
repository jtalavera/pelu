import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Badge, Button, Heading, Input, Spinner, Text } from "@design-system";
import type { BadgeProps } from "@design-system";
import { translateApiError } from "../api/parseApiErrorMessage";
import {
  getPlatformControls,
  savePlatformLimits,
  setPlatformEmergency,
  type PlatformControls,
  type WhatsAppLimits,
} from "../api/platformWhatsapp";
import { useDateLocale } from "../i18n/dateLocale";
import { ACTION_BUTTON } from "./actionButtons";
import { ConfirmDialog } from "./ConfirmDialog";
import { FieldValidationError } from "./FieldValidationError";

const MAX = 1_000_000;

type LimitKey = keyof WhatsAppLimits;

/** The editable limits, in the order the screen shows them; `max` is the highest value the API takes. */
const FIELDS: Array<{ key: LimitKey; max: number; example: string }> = [
  { key: "otpPerSalonPerDay", max: MAX, example: "100" },
  { key: "otpGlobalPerDay", max: MAX, example: "1000" },
  { key: "messagesGlobalPerDay", max: MAX, example: "10000" },
  { key: "remindersAlertPerSalonDay", max: MAX, example: "300" },
  { key: "abusePhonesPerIpPerHour", max: MAX, example: "8" },
  { key: "abusePhonesPerSalonPerHour", max: MAX, example: "30" },
  { key: "failureRateMinMessages", max: MAX, example: "20" },
  { key: "failureRatePercent", max: 100, example: "30" },
];

const QUALITY_VARIANT: Record<string, NonNullable<BadgeProps["variant"]>> = {
  GREEN: "success",
  YELLOW: "warning",
  RED: "destructive",
  UNKNOWN: "secondary",
};

/**
 * HU-WAP-08 (C5b): the platform's controls over the shared WhatsApp number — the emergency switch
 * (stops every send at once, email takes over), what Meta says about the number's quality and
 * sending limit, today's consumption and the editable daily caps and thresholds (0 = no cap).
 */
export function PlatformWhatsAppControls() {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const [controls, setControls] = useState<PlatformControls | null>(null);
  const [form, setForm] = useState<Record<LimitKey, string> | null>(null);
  const [errors, setErrors] = useState<Partial<Record<LimitKey, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

  const apply = useCallback((c: PlatformControls) => {
    setControls(c);
    setForm(
      Object.fromEntries(FIELDS.map((f) => [f.key, String(c.limits[f.key])])) as Record<LimitKey, string>,
    );
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await getPlatformControls());
    } catch (e) {
      setError(translateApiError(e, t, "femme.platform.whatsapp.loadError"));
    }
  }, [apply, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const fmt = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat(dateLocale, { dateStyle: "short", timeStyle: "short" }).format(new Date(iso))
      : "—";

  async function switchTo(off: boolean) {
    setSwitching(true);
    setError(null);
    try {
      apply(await setPlatformEmergency(off));
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSwitching(false);
      setConfirmOff(false);
    }
  }

  async function onSave(ev: FormEvent) {
    ev.preventDefault();
    if (!form || !controls) return;
    setSaved(false);
    setError(null);
    const next: Partial<Record<LimitKey, string>> = {};
    const values = {} as WhatsAppLimits;
    for (const f of FIELDS) {
      const raw = form[f.key].trim();
      const n = Number(raw);
      if (raw === "" || !Number.isInteger(n) || n < 0 || n > f.max) {
        next[f.key] = t("femme.platform.whatsapp.controls.limitInvalid", {
          max: f.max.toLocaleString(dateLocale),
          example: f.example,
        });
      } else {
        values[f.key] = n;
      }
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    try {
      apply(await savePlatformLimits(values));
      setSaved(true);
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSaving(false);
    }
  }

  const card =
    "rounded-[var(--radius-xl)] border border-[var(--color-stone-md)] bg-[var(--color-white)] p-4";

  if (!controls || !form) {
    return error ? (
      <Alert variant="destructive" data-testid="whatsapp-controls-error">
        {error}
      </Alert>
    ) : (
      <div className="flex items-center gap-2">
        <Spinner size="md" />
        <Text variant="muted">{t("femme.platform.loading")}</Text>
      </div>
    );
  }

  const quality = controls.health.quality;

  return (
    <>
      {error ? (
        <Alert variant="destructive" data-testid="whatsapp-controls-error">
          {error}
        </Alert>
      ) : null}

      <section className={card} aria-labelledby="whatsapp-emergency-title" data-testid="whatsapp-emergency">
        <Heading as="h2" id="whatsapp-emergency-title">
          {t("femme.platform.whatsapp.controls.emergencyTitle")}
        </Heading>
        <Text variant="muted">{t("femme.platform.whatsapp.controls.emergencyLead")}</Text>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div data-testid="whatsapp-emergency-state">
            <Badge variant={controls.emergencyOff ? "destructive" : "success"}>
              {controls.emergencyOff
                ? t("femme.platform.whatsapp.controls.emergencyOff", { when: fmt(controls.emergencyOffAt) })
                : t("femme.platform.whatsapp.controls.emergencyOn")}
            </Badge>
          </div>
          {controls.emergencyOff ? (
            <Button
              type="button"
              className={ACTION_BUTTON}
              disabled={switching}
              data-testid="whatsapp-emergency-on"
              onClick={() => void switchTo(false)}
            >
              {t("femme.platform.whatsapp.controls.turnOn")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="danger"
              className={ACTION_BUTTON}
              disabled={switching}
              data-testid="whatsapp-emergency-off"
              onClick={() => setConfirmOff(true)}
            >
              {t("femme.platform.whatsapp.controls.turnOff")}
            </Button>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={confirmOff}
        title={t("femme.platform.whatsapp.controls.confirmTitle")}
        description={t("femme.platform.whatsapp.controls.confirmText")}
        cancelLabel={t("femme.platform.whatsapp.controls.confirmBack")}
        confirmLabel={t("femme.platform.whatsapp.controls.confirmOff")}
        onCancel={() => setConfirmOff(false)}
        onConfirm={() => void switchTo(true)}
      />

      <section className={card} aria-labelledby="whatsapp-health-title" data-testid="whatsapp-health">
        <Heading as="h2" id="whatsapp-health-title">
          {t("femme.platform.whatsapp.controls.healthTitle")}
        </Heading>
        <Text variant="muted">{t("femme.platform.whatsapp.controls.healthLead")}</Text>
        <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-sm text-[var(--color-ink-2)]">{t("femme.platform.whatsapp.controls.quality")}</dt>
            <dd data-testid="whatsapp-health-quality" data-quality={quality}>
              <Badge variant={QUALITY_VARIANT[quality] ?? "outline"}>
                {t(`femme.platform.whatsapp.controls.qualityValue.${quality}`, quality)}
              </Badge>
            </dd>
          </div>
          <div>
            <dt className="text-sm text-[var(--color-ink-2)]">{t("femme.platform.whatsapp.controls.messagingLimit")}</dt>
            <dd data-testid="whatsapp-health-limit">{controls.health.messagingLimit ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-sm text-[var(--color-ink-2)]">{t("femme.platform.whatsapp.controls.lastEvent")}</dt>
            <dd data-testid="whatsapp-health-event">{controls.health.lastEvent ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-sm text-[var(--color-ink-2)]">{t("femme.platform.whatsapp.controls.updatedAt")}</dt>
            <dd>{fmt(controls.health.updatedAt)}</dd>
          </div>
        </dl>
      </section>

      <section className={card} aria-labelledby="whatsapp-today-title" data-testid="whatsapp-today">
        <Heading as="h2" id="whatsapp-today-title">
          {t("femme.platform.whatsapp.controls.todayTitle", { date: controls.today.date })}
        </Heading>
        <Text variant="muted">{t("femme.platform.whatsapp.controls.todayLead")}</Text>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(["OTP", "BOOKING", "REMINDER", "OTHER"] as const).map((p) => (
            <div key={p}>
              <dt className="text-sm text-[var(--color-ink-2)]">{t(`femme.platform.whatsapp.controls.purpose.${p}`)}</dt>
              <dd className="text-lg font-bold tabular-nums" data-testid={`whatsapp-today-${p}`}>
                {controls.today.byPurpose[p] ?? 0}
              </dd>
            </div>
          ))}
          <div>
            <dt className="text-sm text-[var(--color-ink-2)]">{t("femme.platform.whatsapp.controls.todayTotal")}</dt>
            <dd className="text-lg font-bold tabular-nums" data-testid="whatsapp-today-total">
              {controls.today.total}
            </dd>
          </div>
        </dl>
      </section>

      <section className={card} aria-labelledby="whatsapp-limits-title" data-testid="whatsapp-limits">
        <Heading as="h2" id="whatsapp-limits-title">
          {t("femme.platform.whatsapp.controls.limitsTitle")}
        </Heading>
        <Text variant="muted">{t("femme.platform.whatsapp.controls.limitsLead")}</Text>
        <form className="mt-3 flex flex-col gap-4" onSubmit={(ev) => void onSave(ev)} noValidate>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {FIELDS.map((f) => (
              <div key={f.key} className="min-w-0">
                <label htmlFor={`whatsapp-limit-${f.key}`} className="text-sm font-medium text-[var(--color-ink)]">
                  {t(`femme.platform.whatsapp.controls.limit.${f.key}`)}
                </label>
                <Input
                  id={`whatsapp-limit-${f.key}`}
                  className="mt-1"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={f.max}
                  value={form[f.key]}
                  invalid={errors[f.key] != null}
                  aria-describedby={`whatsapp-limit-${f.key}-hint${errors[f.key] ? ` whatsapp-limit-${f.key}-error` : ""}`}
                  onChange={(e) => {
                    setForm({ ...form, [f.key]: e.target.value });
                    setSaved(false);
                  }}
                />
                <p id={`whatsapp-limit-${f.key}-hint`} className="mt-1 text-[12px] text-[var(--color-ink-3)]">
                  {t(`femme.platform.whatsapp.controls.limitHint.${f.key}`)}
                </p>
                <FieldValidationError id={`whatsapp-limit-${f.key}-error`}>{errors[f.key]}</FieldValidationError>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" className={ACTION_BUTTON} disabled={saving} data-testid="whatsapp-limits-save">
              {saving ? t("femme.platform.whatsapp.controls.saving") : t("femme.platform.whatsapp.controls.save")}
            </Button>
            {saved ? (
              <Alert variant="success" data-testid="whatsapp-limits-saved">
                {t("femme.platform.whatsapp.controls.saved")}
              </Alert>
            ) : null}
          </div>
        </form>
      </section>
    </>
  );
}
