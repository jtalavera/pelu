import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, Button, Checkbox, Input, Select, Switch, Text, cn } from "@design-system";
import type { BookingCatalog } from "../api/bookingSettings";
import { ACTION_BUTTON } from "./actionButtons";
import { groupByCategory, matchesText } from "./bookingCatalogGroups";

type ProState = { bookable: boolean; serviceIds: number[] };

type Props = {
  catalog: BookingCatalog;
  offered: ReadonlySet<number>;
  pros: Record<number, ProState>;
  onSetPro: (id: number, patch: Partial<ProState>) => void;
  /** «Go to Services»: the link under a professional's list of what is not offered. */
  onGoToServices: () => void;
};

/**
 * HU-87 · the «Professionals» section: a list of professionals (switch «can be chosen online», how many
 * services each does) and, for the one picked, her services grouped by category with «All / None» and
 * «Copy from another professional». Only services that are offered appear (a service that is not offered
 * cannot be done by anyone). Below the `xl` width (a phone, a tablet, a narrow window) it is two screens: the list, then the detail with a back button.
 */
export function BookingCatalogProfessionals({ catalog, offered, pros, onSetPro, onGoToServices }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [serviceQuery, setServiceQuery] = useState("");
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [view, setView] = useState<"list" | "detail">("list");

  const offeredServices = useMemo(() => catalog.services.filter((s) => offered.has(s.id)), [catalog.services, offered]);
  const groups = useMemo(() => groupByCategory(offeredServices), [offeredServices]);
  const stateOf = (id: number): ProState => pros[id] ?? { bookable: false, serviceIds: [] };
  const doneCount = (id: number) => stateOf(id).serviceIds.filter((sid) => offered.has(sid)).length;

  const professionals = catalog.professionals;
  const visiblePros = professionals.filter((p) => query.trim() === "" || matchesText(p.name, query));
  const picked = professionals.find((p) => p.id === pickedId) ?? professionals[0] ?? null;

  if (professionals.length === 0) {
    return <Text variant="muted">{t("femme.booking.catalog.noProfessionals")}</Text>;
  }

  function pick(id: number) {
    setPickedId(id);
    setServiceQuery("");
    setView("detail");
  }

  const st = picked ? stateOf(picked.id) : null;
  const shownGroups = groups
    .map((g) => ({ ...g, visible: g.services.filter((s) => serviceQuery.trim() === "" || matchesText(s.name, serviceQuery)) }))
    .filter((g) => g.visible.length > 0);
  const shownIds = shownGroups.flatMap((g) => g.visible.map((s) => s.id));

  function setServices(ids: number[], on: boolean) {
    if (!picked || !st) return;
    const current = new Set(st.serviceIds);
    for (const id of ids) {
      if (on) current.add(id);
      else current.delete(id);
    }
    onSetPro(picked.id, { serviceIds: [...current] });
  }

  function copyFrom(otherId: number) {
    if (!picked) return;
    // Only what is offered: a service that is not offered cannot be done by anyone.
    onSetPro(picked.id, { serviceIds: stateOf(otherId).serviceIds.filter((sid) => offered.has(sid)) });
  }

  const hiddenCount = catalog.services.length - offeredServices.length;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] xl:items-start" data-testid="booking-professionals-section">
      {/* the list */}
      <div className={cn("min-w-0 flex-col gap-2", view === "detail" ? "hidden xl:flex" : "flex")}>
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("femme.booking.catalog.searchProfessionals")}
          aria-label={t("femme.booking.catalog.searchProfessionals")}
          data-testid="booking-professionals-search"
        />
        {visiblePros.length === 0 ? <Text variant="muted">{t("femme.booking.catalog.noResults")}</Text> : null}
        <ul className="flex flex-col gap-2" aria-label={t("femme.booking.catalog.professionalsTitle")}>
          {visiblePros.map((p) => {
            const s = stateOf(p.id);
            const selected = picked?.id === p.id;
            return (
              <li
                key={p.id}
                className={cn(
                  "flex min-w-0 items-center gap-1 rounded-xl border pr-3 transition-colors",
                  selected ? "border-primary bg-primary-lt" : "border-line bg-surface hover:bg-primary-lt/50",
                )}
                data-testid={`booking-pro-${p.id}`}
              >
                <button
                  type="button"
                  className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-xl py-2 pl-3 pr-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => pick(p.id)}
                  data-testid={`booking-pro-open-${p.id}`}
                >
                  <Avatar alt={p.name} size="md" />
                  <span className="min-w-0">
                    <span className={cn("block break-words text-sm text-ink", selected ? "font-extrabold" : "font-bold")}>{p.name}</span>
                    <span className="block text-xs text-ink-2" data-testid={`booking-pro-count-${p.id}`}>
                      {t("femme.booking.catalog.proServicesCount", { done: doneCount(p.id), total: offeredServices.length })}
                    </span>
                    {!p.hasSchedule ? (
                      <span className="block text-xs font-semibold text-warning" data-testid={`booking-pro-no-schedule-${p.id}`}>
                        {t("femme.booking.catalog.noScheduleShort")}
                      </span>
                    ) : null}
                  </span>
                </button>
                <Switch
                  checked={s.bookable}
                  onChange={(e) => onSetPro(p.id, { bookable: e.target.checked })}
                  aria-label={t("femme.booking.catalog.bookableFor", { name: p.name })}
                  data-testid={`booking-pro-check-${p.id}`}
                />
              </li>
            );
          })}
        </ul>
      </div>

      {/* the detail */}
      {picked && st ? (
        <div
          className={cn("min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:p-5", view === "list" ? "hidden xl:flex" : "flex")}
          data-testid={`booking-pro-detail-${picked.id}`}
        >
          <Button type="button" variant="ghost" className={cn(ACTION_BUTTON, "self-start xl:hidden")} onClick={() => setView("list")} data-testid="booking-pro-back">
            ‹ {t("femme.booking.catalog.professionalsTitle")}
          </Button>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Avatar alt={picked.name} size="lg" />
            <div className="min-w-0 flex-1 basis-40">
              <h3 className="break-words font-heading text-lg font-extrabold text-ink">{picked.name}</h3>
              <p className="text-sm text-ink-2" data-testid="booking-pro-detail-count">
                {t("femme.booking.catalog.proServicesCount", { done: doneCount(picked.id), total: offeredServices.length })}
              </p>
            </div>
            <div className="flex min-h-11 items-center gap-2 text-sm font-bold text-ink">
              <Switch
                id={`booking-pro-detail-check-${picked.id}`}
                checked={st.bookable}
                onChange={(e) => onSetPro(picked.id, { bookable: e.target.checked })}
                data-testid={`booking-pro-detail-check-${picked.id}`}
              />
              <label htmlFor={`booking-pro-detail-check-${picked.id}`} className="cursor-pointer">
                {t("femme.booking.catalog.bookable")}
              </label>
            </div>
          </div>

          {!picked.hasSchedule ? (
            <Text variant="muted" className="text-sm text-warning" data-testid={`booking-pro-detail-no-schedule-${picked.id}`}>
              {t("femme.booking.catalog.noSchedule")}
            </Text>
          ) : null}

          {!st.bookable ? (
            <Text variant="muted" data-testid="booking-pro-not-bookable">
              {t("femme.booking.catalog.notBookableHint", { name: picked.name })}
            </Text>
          ) : offeredServices.length === 0 ? (
            <div className="flex flex-col items-start gap-2" data-testid="booking-pro-no-offered">
              <Text variant="muted">{t("femme.booking.catalog.noOfferedServices")}</Text>
              <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={onGoToServices}>
                {t("femme.booking.catalog.goToServices")}
              </Button>
            </div>
          ) : (
            <>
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
                      if (e.target.value !== "") copyFrom(Number(e.target.value));
                    }}
                    aria-label={t("femme.booking.catalog.copyFrom")}
                    data-testid={`booking-pro-copy-${picked.id}`}
                  >
                    <option value="">{t("femme.booking.catalog.copyFrom")}</option>
                    {professionals
                      .filter((o) => o.id !== picked.id)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                  </Select>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => setServices(shownIds, true)} data-testid={`booking-pro-all-${picked.id}`}>
                    {t("femme.booking.catalog.allServices")}
                  </Button>
                  <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => setServices(shownIds, false)} data-testid={`booking-pro-none-${picked.id}`}>
                    {t("femme.booking.catalog.markNone")}
                  </Button>
                </div>
              </div>

              {shownGroups.length === 0 ? <Text variant="muted">{t("femme.booking.catalog.noResults")}</Text> : null}
              {shownGroups.map((g) => {
                const label = g.name ?? t("femme.booking.catalog.uncategorized");
                const all = g.services;
                const done = all.filter((s) => st.serviceIds.includes(s.id)).length;
                return (
                  <section key={g.key} className="flex min-w-0 flex-col gap-2" aria-label={label} data-testid="booking-pro-group">
                    <div className="flex items-center gap-3">
                      <h4 className="text-xs font-extrabold uppercase tracking-wide text-ink-3">{label}</h4>
                      <span className="text-xs text-ink-2">{t("femme.booking.catalog.groupCount", { done, total: all.length })}</span>
                      <span className="h-px flex-1 bg-line" aria-hidden />
                      <button
                        type="button"
                        className="min-h-11 rounded-lg px-2 text-sm font-extrabold text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                        onClick={() => setServices(g.visible.map((s) => s.id), true)}
                        aria-label={`${t("femme.booking.catalog.allServices")}: ${label}`}
                      >
                        {t("femme.booking.catalog.allServices")}
                      </button>
                    </div>
                    <ul className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
                      {g.visible.map((s) => {
                        const checked = st.serviceIds.includes(s.id);
                        return (
                          <li key={s.id} className="min-w-0">
                            <label
                              htmlFor={`booking-pro-service-${picked.id}-${s.id}`}
                              className={cn(
                                "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition-colors",
                                checked ? "border-primary-md bg-primary-lt" : "border-line bg-surface hover:bg-primary-lt/50",
                              )}
                            >
                              <Checkbox
                                id={`booking-pro-service-${picked.id}-${s.id}`}
                                checked={checked}
                                onChange={(e) => setServices([s.id], e.target.checked)}
                                data-testid={`booking-pro-service-${picked.id}-${s.id}`}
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
              {hiddenCount > 0 ? (
                <div className="flex flex-wrap items-center gap-x-2 border-t border-line pt-3 text-sm text-ink-3" data-testid="booking-pro-hidden-note">
                  {t("femme.booking.catalog.hiddenServices", { count: hiddenCount })}
                  <button type="button" className="min-h-11 font-bold text-primary hover:underline" onClick={onGoToServices}>
                    {t("femme.booking.catalog.goToServices")}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
