import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Label, Modal, Select, Spinner, Switch, Text } from "@design-system";
import { translateApiError } from "../api/parseApiErrorMessage";
import {
  getTechnicalTemplates,
  saveTechnicalTemplates,
  type TechnicalTemplateName,
  type TechnicalTemplatesView,
} from "../api/technicalRecord";
import { useFeatureFlag, useFeatureFlagsReady } from "../hooks/useFeatureFlags";
import { ACTION_BUTTON } from "./actionButtons";

/**
 * HU-FTE-01 criterios 1, 2 y 8 — Configuración → Catálogo → Servicios: which template each category of
 * services uses for its technical record (none = no record is asked), the template proposed from the
 * category's name (the administrator accepts or changes it), and the salon's switch «Avisar si falta el
 * registro técnico antes de cobrar». Only with the `TECHNICAL_RECORD` flag on.
 *
 * HU-134: a strip always in sight above the services list says how many categories have a template and opens
 * a dialog («Asignar plantillas») with the categories, the suggestions and the warning switch.
 */
/**
 * HU-136: the templates are loaded by the screen that hosts the strip (Catálogo › Servicios), BEFORE it draws,
 * so the strip and the list appear together instead of the strip popping in after the list.
 * `active` = the screen that shows the strip is the one open; `ready` = nothing is left to wait for
 * (flags known and, with the feature on, the data answered — or failed, which is never an error there).
 */
export function useTechnicalTemplates(active: boolean) {
  const flag = useFeatureFlag("TECHNICAL_RECORD");
  const flagsReady = useFeatureFlagsReady();
  const enabled = flag && active;
  const [view, setView] = useState<TechnicalTemplatesView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    getTechnicalTemplates()
      .then((v) => {
        if (!cancelled) {
          setView(v);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true); // informational: never an error on the catalog
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const ready = !active || (flagsReady && (!flag || view !== null || failed));
  return { enabled, view, setView, failed, ready };
}

export type TechnicalTemplatesData = ReturnType<typeof useTechnicalTemplates>;

export function TechnicalTemplatesSection({ data }: { data: TechnicalTemplatesData }) {
  const { t } = useTranslation();
  const { enabled, view, setView, failed } = data;
  const [choice, setChoice] = useState<Record<number, TechnicalTemplateName | "">>(() =>
    view ? Object.fromEntries(view.categories.map((c) => [c.id, c.template ?? ""])) : {},
  );
  const [warn, setWarn] = useState(view?.warnBeforeCharge ?? false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);

  const apply = useCallback(
    (v: TechnicalTemplatesView) => {
      setView(v);
      setChoice(Object.fromEntries(v.categories.map((c) => [c.id, c.template ?? ""])));
      setWarn(v.warnBeforeCharge);
    },
    [setView],
  );

  // The data arrives from the screen (first load, or a later refresh): the form starts from it.
  useEffect(() => {
    if (view) {
      setChoice(Object.fromEntries(view.categories.map((c) => [c.id, c.template ?? ""])));
      setWarn(view.warnBeforeCharge);
    }
  }, [view]);

  if (!enabled || failed || !view) return null;

  const changed =
    warn !== view.warnBeforeCharge || view.categories.some((c) => (choice[c.id] ?? "") !== (c.template ?? ""));
  const assigned = view.categories.filter((c) => (c.template ?? "") !== "").length;
  const pendingSuggestions = view.categories.filter((c) => !c.template && c.suggestion).length;

  function close() {
    if (saving || !view) return;
    setOpen(false);
    apply(view); // what was not saved is discarded
    setError(null);
  }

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
      setOpen(false);
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSaving(false);
    }
  }

  const summary =
    view.categories.length === 0
      ? t("femme.technical.templates.empty")
      : assigned === 0
        ? t("femme.technical.templates.stripNone")
        : t("femme.technical.templates.stripSummary", { assigned, total: view.categories.length });

  return (
    <>
      <section
        className="flex min-w-0 flex-col gap-3 rounded-card border border-primary/30 bg-primary-lt p-4 sm:flex-row sm:items-center sm:justify-between"
        aria-labelledby="technical-templates-title"
        data-testid="technical-templates"
      >
        <div className="min-w-0">
          <h2 id="technical-templates-title" className="font-heading text-base font-extrabold text-ink">
            {t("femme.technical.templates.title")}
          </h2>
          <Text variant="muted" data-testid="technical-templates-summary">
            {summary}
            {pendingSuggestions > 0 ? ` ${t("femme.technical.templates.stripSuggested", { count: pendingSuggestions })}` : ""}
          </Text>
          {saved ? (
            <p role="status" className="m-0 text-sm font-bold text-success" data-testid="technical-templates-saved">
              {t("femme.technical.templates.saved")}
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          variant="secondary"
          className={ACTION_BUTTON}
          data-testid="technical-templates-open"
          onClick={() => {
            setSaved(false);
            setOpen(true);
          }}
        >
          {t("femme.technical.templates.assign")}
        </Button>
      </section>

      <Modal
        open={open}
        onClose={close}
        title={t("femme.technical.templates.title")}
        description={t("femme.technical.templates.lead")}
        className="max-w-2xl"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              className={ACTION_BUTTON}
              disabled={saving}
              data-testid="technical-templates-cancel"
              onClick={close}
            >
              {t("femme.technical.templates.cancel")}
            </Button>
            <Button
              type="button"
              className={ACTION_BUTTON}
              disabled={saving || !changed}
              data-testid="technical-templates-save"
              onClick={() => void save()}
            >
              {saving ? <Spinner size="sm" /> : t("femme.technical.templates.save")}
            </Button>
          </>
        }
      >
        <div className="flex min-w-0 flex-col gap-3" data-testid="technical-templates-dialog">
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
        </div>
      </Modal>
    </>
  );
}
