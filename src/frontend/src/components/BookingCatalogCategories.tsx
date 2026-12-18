import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Button, Switch, Text, cn } from "@design-system";
import type { BookingCatalog } from "../api/bookingSettings";
import { ACTION_BUTTON } from "./actionButtons";
import { groupByCategory, groupSlug } from "./bookingCatalogGroups";

type Props = {
  catalog: BookingCatalog;
  /** Ids of the services offered online (the draft). */
  offered: ReadonlySet<number>;
  /** Marks or unmarks several services at once; one that is turned off is taken from every professional too. */
  onSetServices: (ids: number[], on: boolean) => void;
  /** «Adjust»: opens step 2 with that category (its key) open. */
  onAdjust: (key: string) => void;
  /** «Next: adjustments». */
  onNext: () => void;
};

/**
 * HU-89 · step 1 of «What can be booked»: which categories the salon offers online. Each category is a tile
 * with a switch that offers (or stops offering) all of its services at once; «Treatments» is always last.
 * Offering only some of a category's services is done in step 2.
 */
export function BookingCatalogCategories({ catalog, offered, onSetServices, onAdjust, onNext }: Props) {
  const { t } = useTranslation();
  const groups = useMemo(() => groupByCategory(catalog.services), [catalog.services]);

  if (catalog.services.length === 0) {
    return <Text variant="muted">{t("femme.booking.catalog.noServices")}</Text>;
  }

  const allIds = catalog.services.map((s) => s.id);
  const onGroups = groups.filter((g) => g.services.some((s) => offered.has(s.id))).length;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="booking-categories-section">
      <div className="flex min-w-0 flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="font-heading text-xl font-extrabold text-ink">{t("femme.booking.catalog.step1.title")}</h3>
          <p className="text-sm text-ink-2">{t("femme.booking.catalog.step1.hint")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => onSetServices(allIds, true)} data-testid="booking-categories-all">
            {t("femme.booking.catalog.step1.allCategories")}
          </Button>
          <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => onSetServices(allIds, false)} data-testid="booking-categories-none">
            {t("femme.booking.catalog.step1.noCategories")}
          </Button>
        </div>
      </div>

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => {
          const slug = groupSlug(g);
          const label = g.name ?? t("femme.booking.catalog.uncategorized");
          const on = g.services.filter((s) => offered.has(s.id)).length;
          const total = g.services.length;
          const state = on === 0 ? "none" : on === total ? "all" : "some";
          const switchId = `booking-cat-switch-${slug}`.replace(/\s+/g, "-");
          return (
            <li
              key={g.key}
              className={cn(
                "flex min-w-0 flex-col gap-2 rounded-card border-2 p-4 transition-colors",
                state === "none" ? "border-line bg-surface" : "border-primary bg-primary-lt/50",
              )}
              data-testid={`booking-cat-tile-${slug}`}
              data-state={state}
            >
              <div className="flex min-w-0 items-start gap-3">
                <div className="min-w-0 flex-1">
                  <label htmlFor={switchId} className="block min-h-6 cursor-pointer break-words font-heading text-base font-extrabold text-ink">
                    {label}
                  </label>
                  <p className="text-sm text-ink-3">{t("femme.booking.catalog.step1.servicesOf", { count: total })}</p>
                </div>
                <Switch
                  id={switchId}
                  checked={on > 0}
                  onChange={(e) =>
                    onSetServices(
                      g.services.map((s) => s.id),
                      e.target.checked,
                    )
                  }
                  data-testid={`booking-cat-switch-${slug}`}
                />
              </div>
              <p className={cn("text-sm font-bold", state === "none" ? "text-ink-3" : "text-primary-dk")} data-testid={`booking-cat-status-${slug}`}>
                {state === "all"
                  ? t("femme.booking.catalog.step1.all")
                  : state === "some"
                    ? t("femme.booking.catalog.step1.some", { offered: on, total })
                    : t("femme.booking.catalog.step1.none")}
              </p>
              {on > 0 ? (
                <Button type="button" variant="ghost" className={cn(ACTION_BUTTON, "self-start")} onClick={() => onAdjust(g.key)} data-testid={`booking-cat-adjust-${slug}`}>
                  {t("femme.booking.catalog.step1.adjust")}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 basis-60 text-sm text-ink-2" data-testid="booking-categories-summary">
          {t("femme.booking.catalog.step1.summary", { services: offered.size, categories: onGroups })}
        </p>
        <Button type="button" className={ACTION_BUTTON} onClick={onNext} data-testid="booking-step-next">
          {t("femme.booking.catalog.step1.next")}
        </Button>
      </div>
    </div>
  );
}
