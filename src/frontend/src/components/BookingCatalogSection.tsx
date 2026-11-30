import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Checkbox, Label, MultiSelect, Text } from "@design-system";
import { updateBookingCatalog, type BookingCatalog } from "../api/bookingSettings";
import { translateApiError } from "../api/parseApiErrorMessage";
import { ACTION_BUTTON } from "./actionButtons";

type Props = {
  catalog: BookingCatalog;
  /** Called with the fresh settings (readiness depends on what is bookable) after saving. */
  onSaved: () => Promise<void> | void;
};

type ProState = { bookable: boolean; serviceIds: number[] };

/**
 * RSV-02 criterios 3 y 4: which services are offered online, which professionals can be chosen and
 * which of the bookable services each one does (the model had no such relation). Saved as a whole.
 */
export function BookingCatalogSection({ catalog, onSaved }: Props) {
  const { t } = useTranslation();
  const [services, setServices] = useState<Set<number>>(new Set());
  const [pros, setPros] = useState<Record<number, ProState>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setServices(new Set(catalog.services.filter((s) => s.bookable).map((s) => s.id)));
    setPros(
      Object.fromEntries(
        catalog.professionals.map((p) => [p.id, { bookable: p.bookable, serviceIds: p.serviceIds }]),
      ),
    );
  }, [catalog]);

  const serviceOptions = useMemo(
    () =>
      catalog.services
        .filter((s) => services.has(s.id))
        .map((s) => ({ value: s.id, label: s.name })),
    [catalog.services, services],
  );

  function toggleService(id: number, on: boolean) {
    setSaved(false);
    setServices((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    if (!on) {
      // A service that is no longer offered cannot be done by anyone.
      setPros((prev) =>
        Object.fromEntries(
          Object.entries(prev).map(([k, v]) => [k, { ...v, serviceIds: v.serviceIds.filter((s) => s !== id) }]),
        ),
      );
    }
  }

  function setPro(id: number, patch: Partial<ProState>) {
    setSaved(false);
    setPros((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await updateBookingCatalog({
        serviceIds: [...services],
        professionals: catalog.professionals.map((p) => ({
          id: p.id,
          bookable: pros[p.id]?.bookable ?? false,
          serviceIds: pros[p.id]?.serviceIds ?? [],
        })),
      });
      setSaved(true);
      await onSaved();
    } catch (e) {
      setError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex min-w-0 flex-col gap-4" data-tour="booking-catalog" data-testid="booking-catalog">
      <div>
        <h2 className="font-heading text-lg font-extrabold text-ink">{t("femme.booking.catalog.title")}</h2>
        <Text variant="muted">{t("femme.booking.catalog.lead")}</Text>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-extrabold text-ink">{t("femme.booking.catalog.servicesTitle")}</h3>
        {catalog.services.length === 0 ? (
          <Text variant="muted">{t("femme.booking.catalog.noServices")}</Text>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
            {catalog.services.map((s) => (
              <li key={s.id} className="flex min-h-11 items-center gap-3 px-3 py-2">
                <Checkbox
                  id={`booking-service-${s.id}`}
                  checked={services.has(s.id)}
                  onChange={(e) => toggleService(s.id, e.target.checked)}
                  data-testid={`booking-service-${s.id}`}
                />
                <Label htmlFor={`booking-service-${s.id}`} className="min-w-0 flex-1 break-words">
                  {s.name}
                  <span className="text-ink-3">
                    {" "}
                    · {t("femme.booking.catalog.minutes", { count: s.durationMinutes })}
                  </span>
                </Label>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-extrabold text-ink">{t("femme.booking.catalog.professionalsTitle")}</h3>
        {catalog.professionals.length === 0 ? (
          <Text variant="muted">{t("femme.booking.catalog.noProfessionals")}</Text>
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
            {catalog.professionals.map((p) => {
              const st = pros[p.id] ?? { bookable: false, serviceIds: [] };
              return (
                <li key={p.id} className="flex min-w-0 flex-col gap-2 px-3 py-3" data-testid={`booking-pro-${p.id}`}>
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
                    <Text variant="muted" className="text-sm" data-testid={`booking-pro-no-schedule-${p.id}`}>
                      {t("femme.booking.catalog.noSchedule")}
                    </Text>
                  ) : null}
                  {st.bookable ? (
                    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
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

      {error ? (
        <Alert variant="destructive" role="alert" data-testid="booking-catalog-error">
          {error}
        </Alert>
      ) : null}
      {saved ? (
        <Alert variant="success" role="status" data-testid="booking-catalog-saved">
          {t("femme.booking.catalog.saved")}
        </Alert>
      ) : null}
      <div>
        <Button type="button" className={ACTION_BUTTON} onClick={() => void save()} disabled={busy} data-testid="booking-catalog-save">
          {busy ? t("femme.booking.saving") : t("femme.booking.catalog.save")}
        </Button>
      </div>
    </section>
  );
}
