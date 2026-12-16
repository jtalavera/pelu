import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Checkbox, Label, MultiSelect, Text } from "@design-system";
import type { BookingCatalog } from "../api/bookingSettings";
import { ACTION_BUTTON } from "./actionButtons";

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

type Props = {
  catalog: BookingCatalog;
  draft: CatalogDraft;
  onChange: (next: CatalogDraft) => void;
  /** The server's refusal when saving what is bookable (shown here: the tab opens on it). */
  error: string | null;
};

/**
 * RSV-02 criterios 3 y 4: which services are offered online, which professionals can be chosen and
 * which of the bookable services each one does (the model had no such relation). It only edits the
 * draft; the screen's save bar saves it.
 */
export function BookingCatalogSection({ catalog, draft, onChange, error }: Props) {
  const { t } = useTranslation();
  const offered = useMemo(() => new Set(draft.services), [draft.services]);

  const serviceOptions = useMemo(
    () => catalog.services.filter((s) => offered.has(s.id)).map((s) => ({ value: s.id, label: s.name })),
    [catalog.services, offered],
  );

  function toggleService(id: number, on: boolean) {
    const services = on ? [...draft.services, id] : draft.services.filter((s) => s !== id);
    // A service that is no longer offered cannot be done by anyone.
    const pros = on
      ? draft.pros
      : Object.fromEntries(
          Object.entries(draft.pros).map(([k, v]) => [k, { ...v, serviceIds: v.serviceIds.filter((s) => s !== id) }]),
        );
    onChange({ services, pros });
  }

  function setPro(id: number, patch: Partial<ProState>) {
    onChange({ ...draft, pros: { ...draft.pros, [id]: { ...draft.pros[id], ...patch } } });
  }

  return (
    <section className="flex min-w-0 flex-col gap-4" data-tour="booking-catalog" data-testid="booking-catalog">
      <Text variant="muted">{t("femme.booking.catalog.lead")}</Text>

      {error ? (
        <Alert variant="destructive" role="alert" data-testid="booking-catalog-error">
          {error}
        </Alert>
      ) : null}

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-heading text-base font-extrabold text-ink">{t("femme.booking.catalog.servicesTitle")}</h3>
            {catalog.services.length > 0 ? (
              <span className="text-sm text-ink-3" data-testid="booking-services-count">
                {t("femme.booking.catalog.servicesCount", { count: offered.size, total: catalog.services.length })}
              </span>
            ) : null}
          </div>
          {catalog.services.length === 0 ? (
            <Text variant="muted">{t("femme.booking.catalog.noServices")}</Text>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {catalog.services.map((s) => {
                const on = offered.has(s.id);
                return (
                  <li key={s.id} className="min-w-0">
                    <label
                      htmlFor={`booking-service-${s.id}`}
                      className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition-colors ${
                        on ? "border-primary-md bg-primary-lt" : "border-line bg-surface hover:bg-primary-lt/50"
                      }`}
                    >
                      <Checkbox
                        id={`booking-service-${s.id}`}
                        checked={on}
                        onChange={(e) => toggleService(s.id, e.target.checked)}
                        data-testid={`booking-service-${s.id}`}
                      />
                      <span className="min-w-0 break-words text-sm leading-snug">
                        <span className="block font-bold text-ink">{s.name}</span>
                        <span className="text-ink-3">{t("femme.booking.catalog.minutes", { count: s.durationMinutes })}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:p-5">
          <div>
            <h3 className="font-heading text-base font-extrabold text-ink">{t("femme.booking.catalog.professionalsTitle")}</h3>
            <p className="text-sm text-ink-3">{t("femme.booking.catalog.professionalsLead")}</p>
          </div>
          {catalog.professionals.length === 0 ? (
            <Text variant="muted">{t("femme.booking.catalog.noProfessionals")}</Text>
          ) : (
            <ul className="flex flex-col gap-2">
              {catalog.professionals.map((p) => {
                const st = draft.pros[p.id] ?? { bookable: false, serviceIds: [] };
                return (
                  <li key={p.id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line px-3 py-2" data-testid={`booking-pro-${p.id}`}>
                    <div className="flex min-h-11 items-center gap-3">
                      <Checkbox
                        id={`booking-pro-check-${p.id}`}
                        checked={st.bookable}
                        onChange={(e) => setPro(p.id, { bookable: e.target.checked })}
                        data-testid={`booking-pro-check-${p.id}`}
                      />
                      <Label htmlFor={`booking-pro-check-${p.id}`} className="min-w-0 flex-1 break-words">
                        {p.name}
                      </Label>
                    </div>
                    {!p.hasSchedule ? (
                      <Text variant="muted" className="text-sm text-warning" data-testid={`booking-pro-no-schedule-${p.id}`}>
                        {t("femme.booking.catalog.noSchedule")}
                      </Text>
                    ) : null}
                    {st.bookable ? (
                      <div className="flex min-w-0 flex-col gap-2 pb-1 sm:flex-row sm:items-end">
                        <div className="min-w-0 flex-1">
                          <MultiSelect<number>
                            id={`booking-pro-services-${p.id}`}
                            label={t("femme.booking.catalog.doesServices")}
                            value={st.serviceIds}
                            onChange={(ids) => setPro(p.id, { serviceIds: ids })}
                            options={serviceOptions}
                            placeholder={t("femme.booking.catalog.pickServices")}
                            filterPlaceholder={t("femme.booking.catalog.filterServices")}
                            noResultsText={t("femme.booking.catalog.noMatches")}
                            summaryTemplate={t("femme.booking.catalog.servicesSelected")}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          className={ACTION_BUTTON}
                          onClick={() => setPro(p.id, { serviceIds: serviceOptions.map((o) => o.value) })}
                          data-testid={`booking-pro-all-${p.id}`}
                        >
                          {t("femme.booking.catalog.allServices")}
                        </Button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
