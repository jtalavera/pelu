import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Text, cn } from "@design-system";
import type { BookingCatalog } from "../api/bookingSettings";
import { BookingCatalogCategories } from "./BookingCatalogCategories";
import { BookingCatalogProfessionals } from "./BookingCatalogProfessionals";
import { BookingCatalogServices } from "./BookingCatalogServices";
import { groupByCategory } from "./bookingCatalogGroups";

type ProState = { bookable: boolean; serviceIds: number[] };

/** What the administrator has marked; saved together with the rest of the screen («Guardar cambios»). */
export type CatalogDraft = { services: number[]; pros: Record<number, ProState> };

export function catalogToDraft(catalog: BookingCatalog): CatalogDraft {
  return {
    services: catalog.services.filter((s) => s.bookable).map((s) => s.id),
    pros: Object.fromEntries(catalog.professionals.map((p) => [p.id, { bookable: p.bookable, serviceIds: p.serviceIds }])),
  };
}

/** Stable text of a draft, to tell whether anything changed (order of the marks does not matter). */
export function catalogDraftKey(draft: CatalogDraft): string {
  const pros = Object.keys(draft.pros)
    .map(Number)
    .sort((a, b) => a - b)
    .map((id) => [id, draft.pros[id].bookable, [...draft.pros[id].serviceIds].sort((a, b) => a - b)]);
  return JSON.stringify([[...draft.services].sort((a, b) => a - b), pros]);
}

export function catalogDraftPayload(catalog: BookingCatalog, draft: CatalogDraft) {
  return {
    serviceIds: draft.services,
    professionals: catalog.professionals.map((p) => ({
      id: p.id,
      bookable: draft.pros[p.id]?.bookable ?? false,
      serviceIds: draft.pros[p.id]?.serviceIds ?? [],
    })),
  };
}

export type CatalogStep = 1 | 2 | 3;

type Props = {
  catalog: BookingCatalog;
  draft: CatalogDraft;
  onChange: (next: CatalogDraft) => void;
  /** The server's refusal when saving what is bookable (shown here: the tab opens on it). */
  error: string | null;
  /** Controlled step (the status card's buttons open one); without it the section keeps its own state. */
  step?: CatalogStep;
  onStepChange?: (next: CatalogStep) => void;
};

const STEP_KEYS = ["categories", "adjust", "professionals"] as const;

/**
 * RSV-02 criterios 3 y 4, HU-89: which services are offered online, which professionals can be chosen and
 * which of the offered services each one does, as three steps: 1 · categories (big tiles with a switch),
 * 2 · adjust the categories offered only in part, 3 · who does what. It only edits the draft; the screen's
 * save bar saves it.
 */
export function BookingCatalogSection({ catalog, draft, onChange, error, step: stepProp, onStepChange }: Props) {
  const { t } = useTranslation();
  const [ownStep, setOwnStep] = useState<CatalogStep>(1);
  const step = stepProp ?? ownStep;
  /** The categories step 2 lists: fixed when the step opens, so that unticking a category's last service does not make it vanish. */
  const [frozen, setFrozen] = useState<{ keys: string[]; focus: string | null } | null>(null);
  const offered = useMemo(() => new Set(draft.services), [draft.services]);

  const offeredKeys = useMemo(
    () => groupByCategory(catalog.services).filter((g) => g.services.some((s) => offered.has(s.id))).map((g) => g.key),
    [catalog.services, offered],
  );

  function go(next: CatalogStep, focus: string | null = null) {
    if (next === 2) {
      const keys = new Set(offeredKeys);
      if (focus !== null) keys.add(focus);
      setFrozen({ keys: [...keys], focus });
    } else {
      setFrozen(null);
    }
    setOwnStep(next);
    onStepChange?.(next);
  }

  function setServices(ids: number[], on: boolean) {
    const touched = new Set(ids);
    const services = on
      ? [...new Set([...draft.services, ...ids])]
      : draft.services.filter((s) => !touched.has(s));
    // A service that is no longer offered cannot be done by anyone.
    const pros = on
      ? draft.pros
      : Object.fromEntries(
          Object.entries(draft.pros).map(([k, v]) => [k, { ...v, serviceIds: v.serviceIds.filter((s) => !touched.has(s)) }]),
        );
    onChange({ services, pros });
  }

  function setPro(id: number, patch: Partial<ProState>) {
    onChange({ ...draft, pros: { ...draft.pros, [id]: { ...(draft.pros[id] ?? { bookable: false, serviceIds: [] }), ...patch } } });
  }

  const step2Keys = frozen?.keys ?? offeredKeys;

  return (
    <section className="flex min-w-0 flex-col gap-4" data-tour="booking-catalog" data-testid="booking-catalog">
      <Text variant="muted">{t("femme.booking.catalog.lead")}</Text>

      {error ? (
        <Alert variant="destructive" role="alert" data-testid="booking-catalog-error">
          {error}
        </Alert>
      ) : null}

      <div className="flex min-w-0 flex-col gap-5 rounded-card border border-line bg-surface p-4 sm:p-5">
        <nav aria-label={t("femme.booking.catalog.stepperAria")}>
          <ol className="flex min-w-0 flex-wrap items-center gap-2">
            {STEP_KEYS.map((key, i) => {
              const n = (i + 1) as CatalogStep;
              const current = step === n;
              const done = n < step;
              return (
                <li key={key} className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-current={current ? "step" : undefined}
                    onClick={() => go(n)}
                    data-testid={`booking-catalog-step-${n}`}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-2 rounded-full border-2 px-4 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      current ? "border-primary bg-primary-lt font-extrabold text-primary" : "border-transparent text-ink-2 hover:bg-primary-lt/50",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "inline-flex size-6 items-center justify-center rounded-full text-xs font-extrabold",
                        current || done ? "bg-primary text-white" : "bg-line text-ink-2",
                      )}
                    >
                      {done ? "✓" : n}
                    </span>
                    {t(`femme.booking.catalog.steps.${key}`)}
                  </button>
                  {n < 3 ? <span aria-hidden className="hidden h-px w-6 bg-line sm:block" /> : null}
                </li>
              );
            })}
          </ol>
        </nav>

        {step === 1 ? (
          <BookingCatalogCategories
            catalog={catalog}
            offered={offered}
            onSetServices={setServices}
            onAdjust={(key) => go(2, key)}
            onNext={() => go(2)}
          />
        ) : step === 2 ? (
          <BookingCatalogServices
            catalog={catalog}
            offered={offered}
            onSetServices={setServices}
            categoryKeys={step2Keys}
            focusKey={frozen?.focus ?? null}
            onBack={() => go(1)}
            onNext={() => go(3)}
          />
        ) : (
          <BookingCatalogProfessionals
            catalog={catalog}
            offered={offered}
            pros={draft.pros}
            onSetPro={setPro}
            onGoToCategories={() => go(1)}
            onBack={() => go(2)}
          />
        )}
      </div>
    </section>
  );
}
