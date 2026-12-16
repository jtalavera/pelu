import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Label, Select, Spinner, Switch, Text } from "@design-system";
import { translateApiError } from "../api/parseApiErrorMessage";
import {
  getTechnicalTemplates,
  saveTechnicalTemplates,
  type TechnicalTemplateName,
  type TechnicalTemplatesView,
} from "../api/technicalRecord";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { ACTION_BUTTON } from "./actionButtons";

/**
 * HU-FTE-01 criterios 1, 2 y 8 — Configuración → Catálogo → Servicios: which template each category of
 * services uses for its technical record (none = no record is asked), the template proposed from the
 * category's name (the administrator accepts or changes it), and the salon's switch «Avisar si falta el
 * registro técnico antes de cobrar». Only with the `TECHNICAL_RECORD` flag on.
 */
export function TechnicalTemplatesSection() {
  const { t } = useTranslation();
  const enabled = useFeatureFlag("TECHNICAL_RECORD");
  const [view, setView] = useState<TechnicalTemplatesView | null>(null);
  const [choice, setChoice] = useState<Record<number, TechnicalTemplateName | "">>({});
  const [warn, setWarn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const apply = useCallback((v: TechnicalTemplatesView) => {
    setView(v);
    setChoice(Object.fromEntries(v.categories.map((c) => [c.id, c.template ?? ""])));
    setWarn(v.warnBeforeCharge);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    getTechnicalTemplates()
      .then((v) => {
        if (!cancelled) apply(v);
      })
      .catch(() => {
        if (!cancelled) setView(null); // informational: never an error on the catalog
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, apply]);

  if (!enabled || !view) return null;

  const changed =
    warn !== view.warnBeforeCharge || view.categories.some((c) => (choice[c.id] ?? "") !== (c.template ?? ""));

  async function save() {
    if (!view) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      apply(
        await saveTechnicalTemplates({
          assignments: view.categories
            .filter((c) => (choice[c.id] ?? "") !== (c.template ?? ""))
            .map((c) => ({ categoryId: c.id, template: choice[c.id] === "" ? null : (choice[c.id] as TechnicalTemplateName) })),
          warnBeforeCharge: warn,
        }),
      );
      setSaved(true);
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4"
      aria-labelledby="technical-templates-title"
      data-testid="technical-templates"
    >
      <div>
        <h2 id="technical-templates-title" className="font-heading text-lg font-extrabold text-ink">
          {t("femme.technical.templates.title")}
        </h2>
        <Text variant="muted">{t("femme.technical.templates.lead")}</Text>
      </div>

      {view.categories.length === 0 ? (
        <Text variant="muted" data-testid="technical-templates-empty">
          {t("femme.technical.templates.empty")}
        </Text>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
          {view.categories.map((c) => {
            const current = choice[c.id] ?? "";
            return (
              <li
                key={c.id}
                data-testid={`technical-template-row-${c.id}`}
                className="flex min-w-0 flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <Label htmlFor={`technical-template-${c.id}`} className="break-words font-semibold">
                    {c.name}
                  </Label>
                  {c.suggestion && current === "" ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-ink-3">
                      <span>
                        {t("femme.technical.templates.suggested", {
                          template: t(`femme.technical.template.${c.suggestion}`),
                        })}
                      </span>
                      <button
                        type="button"
                        className="min-h-11 font-bold text-primary underline"
                        data-testid={`technical-template-accept-${c.id}`}
                        onClick={() => {
                          setChoice((o) => ({ ...o, [c.id]: c.suggestion as TechnicalTemplateName }));
                          setSaved(false);
                        }}
                      >
                        {t("femme.technical.templates.accept")}
                      </button>
                    </div>
                  ) : null}
                </div>
                <Select
                  id={`technical-template-${c.id}`}
                  className="w-full sm:w-56"
                  value={current}
                  onChange={(e) => {
                    setChoice((o) => ({ ...o, [c.id]: e.target.value as TechnicalTemplateName | "" }));
                    setSaved(false);
                  }}
                  data-testid={`technical-template-select-${c.id}`}
                >
                  <option value="">{t("femme.technical.templates.none")}</option>
                  {view.availableTemplates.map((name) => (
                    <option key={name} value={name}>
                      {t(`femme.technical.template.${name}`)}
                    </option>
                  ))}
                </Select>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex min-w-0 items-start justify-between gap-3 border-t border-line pt-3">
        <div className="min-w-0">
          <Label htmlFor="technical-warn-switch">{t("femme.technical.templates.warn")}</Label>
          <p className="text-sm text-ink-3">{t("femme.technical.templates.warnHint")}</p>
        </div>
        <Switch
          id="technical-warn-switch"
          checked={warn}
          onChange={(e) => {
            setWarn(e.target.checked);
            setSaved(false);
          }}
          data-testid="technical-warn-switch"
        />
      </div>

      {error ? (
        <Alert variant="destructive" data-testid="technical-templates-error">
          <p role="alert">{error}</p>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          className={ACTION_BUTTON}
          disabled={saving || !changed}
          data-testid="technical-templates-save"
          onClick={() => void save()}
        >
          {saving ? <Spinner size="sm" /> : t("femme.technical.templates.save")}
        </Button>
        {saved ? (
          <Alert variant="success" data-testid="technical-templates-saved">
            {t("femme.technical.templates.saved")}
          </Alert>
        ) : null}
      </div>
    </section>
  );
}
