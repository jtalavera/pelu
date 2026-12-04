import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Checkbox, Input, Label, Spinner, Switch, Text } from "@design-system";
import { getPatchSettings, savePatchSettings, type PatchSettings } from "../api/patchTests";
import { translateApiError } from "../api/parseApiErrorMessage";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { ACTION_BUTTON } from "./actionButtons";
import { FieldValidationError } from "./FieldValidationError";

/**
 * HU-FTE-06 criterios 3, 4 y 6 — Configuración → Catálogo → Servicios: how many months a patch test
 * is valid (6 by default), the «Requiere test de parche vigente» of each service and the optional
 * block with a positive test. Only with the `TECHNICAL_RECORD` flag on; administrator only.
 */
export function PatchTestSettingsSection() {
  const { t } = useTranslation();
  const enabled = useFeatureFlag("TECHNICAL_RECORD");
  const [view, setView] = useState<PatchSettings | null>(null);
  const [months, setMonths] = useState("6");
  const [block, setBlock] = useState(false);
  const [required, setRequired] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [monthsError, setMonthsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    getPatchSettings()
      .then((v) => {
        if (cancelled) return;
        setView(v);
        setMonths(String(v.validityMonths));
        setBlock(v.blockOnPositive);
        setRequired(v.services.filter((s) => s.requiresPatchTest).map((s) => s.id));
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, t]);

  if (!enabled) return null;
  if (error && !view) return <Alert variant="destructive">{error}</Alert>;
  if (!view) return <Spinner size="sm" />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    setError(null);
    const n = Number(months);
    if (!Number.isInteger(n) || n < 1 || n > 60) {
      setMonthsError(t("femme.patch.settings.validityError"));
      return;
    }
    setMonthsError(null);
    setSaving(true);
    try {
      await savePatchSettings({ validityMonths: n, blockOnPositive: block, requiredServiceIds: required });
      setSaved(true);
    } catch (err) {
      setError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4"
      aria-labelledby="patch-settings-title"
      data-testid="patch-settings"
    >
      <div>
        <h2 id="patch-settings-title" className="font-heading text-lg font-extrabold text-ink">
          {t("femme.patch.settings.title")}
        </h2>
        <Text variant="muted">{t("femme.patch.settings.lead")}</Text>
      </div>
      <form className="flex flex-col gap-4" onSubmit={(e) => void onSubmit(e)}>
        <div className="flex max-w-xs flex-col gap-1">
          <Label htmlFor="patch-validity">{t("femme.patch.settings.validity")}</Label>
          <Input
            id="patch-validity"
            inputMode="numeric"
            value={months}
            invalid={!!monthsError}
            aria-describedby={monthsError ? "patch-validity-err" : undefined}
            onChange={(e) => {
              setMonths(e.target.value);
              setSaved(false);
            }}
          />
          {monthsError ? <FieldValidationError id="patch-validity-err">{monthsError}</FieldValidationError> : null}
        </div>
        <div className="flex min-h-11 items-center gap-3">
          <Switch
            id="patch-block-switch"
            checked={block}
            onChange={(e) => {
              setBlock(e.target.checked);
              setSaved(false);
            }}
            data-testid="patch-block-switch"
          />
          <Label htmlFor="patch-block-switch" className="text-sm font-normal text-ink">
            {t("femme.patch.settings.block")}
          </Label>
        </div>
        <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
          <legend className="mb-1 text-sm font-semibold text-ink">{t("femme.patch.settings.services")}</legend>
          {view.services.length === 0 ? (
            <Text variant="muted">{t("femme.patch.settings.noServices")}</Text>
          ) : (
            <ul className="m-0 grid list-none grid-cols-1 gap-1 p-0 sm:grid-cols-2">
              {view.services.map((s) => (
                <li key={s.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
                    <Checkbox
                      data-testid={`patch-required-${s.id}`}
                      checked={required.includes(s.id)}
                      onChange={(e) => {
                        setRequired((r) => (e.target.checked ? [...r, s.id] : r.filter((x) => x !== s.id)));
                        setSaved(false);
                      }}
                    />
                    <span className="min-w-0 break-words">{s.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
        {error ? <Alert variant="destructive">{error}</Alert> : null}
        {saved ? <Alert variant="success" data-testid="patch-settings-saved">{t("femme.patch.settings.saved")}</Alert> : null}
        <div className="flex justify-end">
          <Button type="submit" className={ACTION_BUTTON} disabled={saving} data-testid="patch-settings-save">
            {t("femme.patch.settings.save")}
          </Button>
        </div>
      </form>
    </section>
  );
}
