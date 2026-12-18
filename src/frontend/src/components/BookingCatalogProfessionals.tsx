import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, Button, Checkbox, Input, Select, Switch, Text, cn } from "@design-system";
import type { BookingCatalog } from "../api/bookingSettings";
import { ACTION_BUTTON } from "./actionButtons";
import { groupByCategory, groupSlug, matchesText } from "./bookingCatalogGroups";

type ProState = { bookable: boolean; serviceIds: number[] };

type Props = {
  catalog: BookingCatalog;
  offered: ReadonlySet<number>;
  pros: Record<number, ProState>;
  onSetPro: (id: number, patch: Partial<ProState>) => void;
  /** «Go to categories»: when nothing is offered yet, and the note under a professional's detail. */
  onGoToCategories: () => void;
  /** «Back» to step 2. */
  onBack: () => void;
};

/**
 * HU-89 · step 3 of «What can be booked»: who does what. One row per professional (switch «can be chosen
 * online», how many offered services she does) with a chip per category: tapping a chip gives her the whole
 * category (or takes it away). «Adjust» opens her services one by one, with «Copy from another professional».
 * Only offered services appear (a service that is not offered cannot be done by anyone). It edits the draft only.
 */
export function BookingCatalogProfessionals({ catalog, offered, pros, onSetPro, onGoToCategories, onBack }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [serviceQuery, setServiceQuery] = useState("");
  const [adjustId, setAdjustId] = useState<number | null>(null);

  const offeredServices = useMemo(() => catalog.services.filter((s) => offered.has(s.id)), [catalog.services, offered]);
  const groups = useMemo(() => groupByCategory(offeredServices), [offeredServices]);
  const stateOf = (id: number): ProState => pros[id] ?? { bookable: false, serviceIds: [] };
  const doneCount = (id: number) => stateOf(id).serviceIds.filter((sid) => offered.has(sid)).length;

  const professionals = catalog.professionals;
  const visiblePros = professionals.filter((p) => query.trim() === "" || matchesText(p.name, query));
  const hiddenCount = catalog.services.length - offeredServices.length;

  if (professionals.length === 0) {
    return <Text variant="muted">{t("femme.booking.catalog.noProfessionals")}</Text>;
  }

  function setServices(proId: number, ids: number[], on: boolean) {
    const current = new Set(stateOf(proId).serviceIds);
    for (const id of ids) {
      if (on) current.add(id);
      else current.delete(id);
    }
    onSetPro(proId, { serviceIds: [...current] });
  }

  function copyFrom(proId: number, otherId: number) {
    // Only what is offered: a service that is not offered cannot be done by anyone.
    onSetPro(proId, { serviceIds: stateOf(otherId).serviceIds.filter((sid) => offered.has(sid)) });
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="booking-professionals-section">
      <div className="min-w-0">
        <h3 className="font-heading text-xl font-extrabold text-ink">{t("femme.booking.catalog.step3.title")}</h3>
        <p className="text-sm text-ink-2">{t("femme.booking.catalog.step3.hint")}</p>
      </div>

      {offeredServices.length === 0 ? (
        <div className="flex flex-col items-start gap-2" data-testid="booking-pro-no-offered">
          <Text variant="muted">{t("femme.booking.catalog.noOfferedServices")}</Text>
          <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={onGoToCategories} data-testid="booking-pro-go-categories">
            {t("femme.booking.catalog.goToCategories")}
          </Button>
        </div>
      ) : null}

      <div className="min-w-0 sm:w-72">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("femme.booking.catalog.searchProfessionals")}
          aria-label={t("femme.booking.catalog.searchProfessionals")}
          data-testid="booking-professionals-search"
        />
      </div>
      {visiblePros.length === 0 ? <Text variant="muted">{t("femme.booking.catalog.noResults")}</Text> : null}

      <ul className="flex flex-col gap-3" aria-label={t("femme.booking.catalog.professionalsTitle")}>
        {visiblePros.map((p) => {
          const st = stateOf(p.id);
          const adjusting = adjustId === p.id;
          const panelId = `booking-pro-panel-${p.id}`;
          const shownGroups = groups
            .map((g) => ({ ...g, visible: g.services.filter((s) => serviceQuery.trim() === "" || matchesText(s.name, serviceQuery)) }))
            .filter((g) => g.visible.length > 0);
          return (
            <li
              key={p.id}
              className={cn("min-w-0 rounded-card border bg-surface", adjusting ? "border-primary-md" : "border-line", !st.bookable && "opacity-90")}
              data-testid={`booking-pro-${p.id}`}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-3 p-3 sm:px-4">
                <Avatar alt={p.name} size="md" />
                <div className="min-w-0 flex-1 basis-40">
                  <span className="block break-words text-sm font-extrabold text-ink">{p.name}</span>
                  <span className="block text-xs text-ink-2" data-testid={`booking-pro-count-${p.id}`}>
                    {t("femme.booking.catalog.proServicesCount", { done: doneCount(p.id), total: offeredServices.length })}
                  </span>
                  {!p.hasSchedule ? (
                    <span className="block text-xs font-semibold text-warning" data-testid={`booking-pro-no-schedule-${p.id}`}>
                      {t("femme.booking.catalog.noScheduleShort")}
                    </span>
                  ) : null}
                </div>
                <Switch
                  checked={st.bookable}
                  onChange={(e) => onSetPro(p.id, { bookable: e.target.checked })}
                  aria-label={t("femme.booking.catalog.bookableFor", { name: p.name })}
                  data-testid={`booking-pro-check-${p.id}`}
                />
              </div>

              {!st.bookable ? (
                <p className="border-t border-line px-3 py-3 text-sm text-ink-2 sm:px-4" data-testid={`booking-pro-not-bookable-${p.id}`}>
                  {t("femme.booking.catalog.notBookableHint", { name: p.name })}
                </p>
              ) : offeredServices.length > 0 ? (
                <div className="flex min-w-0 flex-col gap-3 border-t border-line p-3 sm:px-4">
                  <ul className="flex min-w-0 flex-wrap gap-2" aria-label={t("femme.booking.catalog.chipsAria", { name: p.name })}>
                    {groups.map((g) => {
                      const slug = groupSlug(g);
                      const label = g.name ?? t("femme.booking.catalog.uncategorized");
                      const done = g.services.filter((s) => st.serviceIds.includes(s.id)).length;
                      const state = done === 0 ? "none" : done === g.services.length ? "all" : "some";
                      return (
                        <li key={g.key}>
                          <button
                            type="button"
                            aria-pressed={state === "all"}
                            data-state={state}
                            data-testid={`booking-pro-cat-${p.id}-${slug}`}
                            onClick={() =>
                              setServices(
                                p.id,
                                g.services.map((s) => s.id),
                                state !== "all",
                              )
                            }
                            className={cn(
                              "inline-flex min-h-11 items-center gap-2 rounded-full border-2 px-4 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                              state === "all" && "border-primary bg-primary-lt font-extrabold text-primary",
                              state === "some" && "border-primary-md bg-surface text-ink",
                              state === "none" && "border-dashed border-line bg-surface text-ink-3 hover:bg-primary-lt/50",
                            )}
                          >
                            <span className="break-words">{label}</span>
                            <span className="text-xs font-bold text-ink-3">
                              {state === "all" ? "✓" : state === "some" ? `${done}/${g.services.length}` : "+"}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => setServices(p.id, offeredServices.map((s) => s.id), true)} data-testid={`booking-pro-all-${p.id}`}>
                      {t("femme.booking.catalog.allServices")}
                    </Button>
                    <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => setServices(p.id, offeredServices.map((s) => s.id), false)} data-testid={`booking-pro-none-${p.id}`}>
                      {t("femme.booking.catalog.markNone")}
                    </Button>
                    <span className="flex-1" />
                    <Button
                      type="button"
                      variant="ghost"
                      className={ACTION_BUTTON}
                      aria-expanded={adjusting}
                      aria-controls={panelId}
                      onClick={() => {
                        setServiceQuery("");
                        setAdjustId(adjusting ? null : p.id);
                      }}
                      data-testid={`booking-pro-open-${p.id}`}
                    >
                      {adjusting ? t("femme.booking.catalog.step3.hideAdjust") : t("femme.booking.catalog.step3.adjust")}
                    </Button>
                  </div>

                  {adjusting ? (
                    <div id={panelId} className="flex min-w-0 flex-col gap-3 rounded-xl bg-primary-lt/40 p-3 sm:p-4" data-testid={`booking-pro-detail-${p.id}`}>
                      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                        <div className="min-w-0 sm:w-60">
                          <Input
                            type="search"
                            value={serviceQuery}
                            onChange={(e) => setServiceQuery(e.target.value)}
                            placeholder={t("femme.booking.catalog.filterServices")}
                            aria-label={t("femme.booking.catalog.filterServices")}
                            data-testid="booking-pro-service-search"
                          />
                        </div>
                        <span className="hidden flex-1 sm:block" />
                        <div className="min-w-0 sm:w-64">
                          <Select
                            value=""
                            onChange={(e) => {
                              if (e.target.value !== "") copyFrom(p.id, Number(e.target.value));
                            }}
                            aria-label={t("femme.booking.catalog.copyFrom")}
                            data-testid={`booking-pro-copy-${p.id}`}
                          >
                            <option value="">{t("femme.booking.catalog.copyFrom")}</option>
                            {professionals
                              .filter((o) => o.id !== p.id)
                              .map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.name}
                                </option>
                              ))}
                          </Select>
                        </div>
                      </div>
                      {shownGroups.length === 0 ? <Text variant="muted">{t("femme.booking.catalog.noResults")}</Text> : null}
                      {shownGroups.map((g) => {
                        const label = g.name ?? t("femme.booking.catalog.uncategorized");
                        const done = g.services.filter((s) => st.serviceIds.includes(s.id)).length;
                        return (
                          <section key={g.key} className="flex min-w-0 flex-col gap-2" aria-label={label} data-testid="booking-pro-group">
                            <div className="flex items-center gap-3">
                              <h4 className="text-xs font-extrabold uppercase tracking-wide text-ink-3">{label}</h4>
                              <span className="text-xs text-ink-2">{t("femme.booking.catalog.groupCount", { done, total: g.services.length })}</span>
                              <span className="h-px flex-1 bg-line" aria-hidden />
                              <button
                                type="button"
                                className="min-h-11 rounded-lg px-2 text-sm font-extrabold text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                                onClick={() => setServices(p.id, g.visible.map((s) => s.id), true)}
                                aria-label={`${t("femme.booking.catalog.allServices")}: ${label}`}
                              >
                                {t("femme.booking.catalog.allServices")}
                              </button>
                            </div>
                            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                              {g.visible.map((s) => {
                                const checked = st.serviceIds.includes(s.id);
                                return (
                                  <li key={s.id} className="min-w-0">
                                    <label
                                      htmlFor={`booking-pro-service-${p.id}-${s.id}`}
                                      className={cn(
                                        "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition-colors",
                                        checked ? "border-primary-md bg-primary-lt" : "border-line bg-surface hover:bg-primary-lt/50",
                                      )}
                                    >
                                      <Checkbox
                                        id={`booking-pro-service-${p.id}-${s.id}`}
                                        checked={checked}
                                        onChange={(e) => setServices(p.id, [s.id], e.target.checked)}
                                        data-testid={`booking-pro-service-${p.id}-${s.id}`}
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
                          </section>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {hiddenCount > 0 && offeredServices.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-2 border-t border-line pt-3 text-sm text-ink-3" data-testid="booking-pro-hidden-note">
          {t("femme.booking.catalog.hiddenServices", { count: hiddenCount })}
          <button type="button" className="min-h-11 font-bold text-primary hover:underline" onClick={onGoToCategories}>
            {t("femme.booking.catalog.goToCategories")}
          </button>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
        <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={onBack} data-testid="booking-step-back">
          {t("femme.booking.catalog.back")}
        </Button>
      </div>
    </div>
  );
}
