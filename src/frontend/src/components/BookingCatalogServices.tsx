import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Checkbox, Input, Switch, Text, cn } from "@design-system";
import type { BookingCatalog } from "../api/bookingSettings";
import { ACTION_BUTTON } from "./actionButtons";
import { groupByCategory, matchesText } from "./bookingCatalogGroups";

type Props = {
  catalog: BookingCatalog;
  /** Ids of the services offered online (the draft). */
  offered: ReadonlySet<number>;
  /** Marks or unmarks several services at once; one that is turned off is taken from every professional too. */
  onSetServices: (ids: number[], on: boolean) => void;
};

/** Up to this many services every category opens by itself; above it only the first one does. */
const OPEN_ALL_UP_TO = 10;

/** The small «Todos / Ninguno» pair shared by the screen and by each category. */
function BulkButtons({ onAll, onNone, testId, label }: { onAll: () => void; onNone: () => void; testId: string; label: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 items-center gap-2">
      <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={onAll} aria-label={`${t("femme.booking.catalog.allServices")}: ${label}`} data-testid={`${testId}-all`}>
        {t("femme.booking.catalog.allServices")}
      </Button>
      <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={onNone} aria-label={`${t("femme.booking.catalog.markNone")}: ${label}`} data-testid={`${testId}-none`}>
        {t("femme.booking.catalog.markNone")}
      </Button>
    </div>
  );
}

/**
 * HU-87 · the «Services» section of «What can be booked»: which services the salon offers online,
 * grouped by category (collapsible), with a search, an «only the offered ones» filter and «All / None»
 * for the whole list and for each category. It edits the draft only; the screen's save bar saves it.
 */
export function BookingCatalogServices({ catalog, offered, onSetServices }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [onlyOffered, setOnlyOffered] = useState(false);
  const [openKeys, setOpenKeys] = useState<Set<string> | null>(null);

  const searching = query.trim() !== "" || onlyOffered;
  const groups = useMemo(() => groupByCategory(catalog.services), [catalog.services]);
  const visibleGroups = useMemo(
    () =>
      groups
        .map((g) => ({
          ...g,
          visible: g.services.filter(
            (s) => (!onlyOffered || offered.has(s.id)) && (query.trim() === "" || matchesText(s.name, query)),
          ),
        }))
        .filter((g) => g.visible.length > 0),
    [groups, offered, onlyOffered, query],
  );

  const initialOpen = useMemo(
    () => new Set(catalog.services.length <= OPEN_ALL_UP_TO ? groups.map((g) => g.key) : groups.slice(0, 1).map((g) => g.key)),
    [catalog.services.length, groups],
  );
  const open = openKeys ?? initialOpen;
  const toggleOpen = (key: string) => {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpenKeys(next);
  };

  const visibleIds = visibleGroups.flatMap((g) => g.visible.map((s) => s.id));

  if (catalog.services.length === 0) {
    return <Text variant="muted">{t("femme.booking.catalog.noServices")}</Text>;
  }

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="booking-services-section">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="min-w-0 sm:w-72">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("femme.booking.catalog.filterServices")}
            aria-label={t("femme.booking.catalog.filterServices")}
            data-testid="booking-services-search"
          />
        </div>
        <div className="flex min-h-11 items-center gap-2 text-sm text-ink-2">
          <Switch id="booking-services-only-offered" checked={onlyOffered} onChange={(e) => setOnlyOffered(e.target.checked)} data-testid="booking-services-only-offered" />
          <label htmlFor="booking-services-only-offered" className="cursor-pointer">
            {t("femme.booking.catalog.onlyOffered")}
          </label>
        </div>
        <span className="hidden flex-1 sm:block" />
        <span className="text-sm text-ink-3" data-testid="booking-services-count">
          {t("femme.booking.catalog.servicesCount", { count: offered.size, total: catalog.services.length })}
        </span>
        <BulkButtons
          label={t("femme.booking.catalog.servicesTitle")}
          testId="booking-services"
          onAll={() => onSetServices(visibleIds, true)}
          onNone={() => onSetServices(visibleIds, false)}
        />
      </div>

      {visibleGroups.length === 0 ? (
        <Text variant="muted" data-testid="booking-services-empty">
          {t("femme.booking.catalog.noResults")}
        </Text>
      ) : (
        <ul className="flex flex-col gap-3">
          {visibleGroups.map((g) => {
            const isOpen = searching || open.has(g.key);
            const label = g.name ?? t("femme.booking.catalog.uncategorized");
            const on = g.services.filter((s) => offered.has(s.id)).length;
            const panelId = `booking-cat-panel-${g.key || "none"}`.replace(/\s+/g, "-");
            return (
              <li key={g.key} className={cn("min-w-0 overflow-hidden rounded-card border bg-surface", isOpen ? "border-primary-md" : "border-line")} data-testid="booking-category">
                <div className={cn("flex min-w-0 flex-wrap items-center gap-2 px-3 py-1 sm:px-4", isOpen && "bg-primary-lt")}>
                  <button
                    type="button"
                    className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleOpen(g.key)}
                    data-testid={`booking-category-toggle-${g.key || "none"}`}
                  >
                    <span className="min-w-0 break-words font-heading text-base font-extrabold text-ink">{label}</span>
                    <span className="text-sm text-ink-2" data-testid={`booking-category-count-${g.key || "none"}`}>
                      {t("femme.booking.catalog.categoryCount", { offered: on, total: g.services.length })}
                    </span>
                    <span aria-hidden className={cn("ml-auto text-ink-3 transition-transform", isOpen && "rotate-180")}>
                      ▾
                    </span>
                  </button>
                  <BulkButtons
                    label={label}
                    testId={`booking-category-${g.key || "none"}`}
                    onAll={() => onSetServices(g.visible.map((s) => s.id), true)}
                    onNone={() => onSetServices(g.visible.map((s) => s.id), false)}
                  />
                </div>
                {isOpen ? (
                  <ul id={panelId} className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 sm:p-4 xl:grid-cols-3">
                    {g.visible.map((s) => {
                      const checked = offered.has(s.id);
                      return (
                        <li key={s.id} className="min-w-0">
                          <label
                            htmlFor={`booking-service-${s.id}`}
                            className={cn(
                              "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition-colors",
                              checked ? "border-primary-md bg-primary-lt" : "border-line bg-surface hover:bg-primary-lt/50",
                            )}
                          >
                            <Checkbox
                              id={`booking-service-${s.id}`}
                              checked={checked}
                              onChange={(e) => onSetServices([s.id], e.target.checked)}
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
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
