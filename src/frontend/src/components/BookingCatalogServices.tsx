import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Checkbox, Input, Switch, Text, cn } from "@design-system";
import type { BookingCatalog } from "../api/bookingSettings";
import { ACTION_BUTTON } from "./actionButtons";
import { groupByCategory, isLastGroup, matchesText } from "./bookingCatalogGroups";

type Props = {
  catalog: BookingCatalog;
  /** Ids of the services offered online (the draft). */
  offered: ReadonlySet<number>;
  /** Marks or unmarks several services at once; one that is turned off is taken from every professional too. */
  onSetServices: (ids: number[], on: boolean) => void;
};

/** A category with this many services or more shows only the first ones until «See all» is pressed. */
const PREVIEW_SIZE = 12;

/** A checkbox that can be «some of them»: the browser only has the flag through a property, not an attribute. */
function TriStateCheckbox({
  checked,
  indeterminate,
  ...rest
}: { checked: boolean; indeterminate: boolean } & Omit<React.ComponentProps<typeof Checkbox>, "checked">) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return <Checkbox ref={ref} checked={checked} aria-checked={indeterminate ? "mixed" : checked} {...rest} />;
}

/**
 * HU-91 · the «Services» section of «What can be booked»: a list of the categories on the left (a checkbox
 * that offers or removes the whole category, «N of M offered») and the services of the one picked on the
 * right (search, «only the offered ones», «All / None»), the same way «Professionals» works. «Tratamientos»
 * is always the last category. Below the `xl` width it is two screens: the list, then the detail with a back
 * button. It edits the draft only; the screen's save bar saves it.
 */
export function BookingCatalogServices({ catalog, offered, onSetServices }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [detailQuery, setDetailQuery] = useState("");
  const [onlyOffered, setOnlyOffered] = useState(false);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "detail">("list");

  const groups = useMemo(() => groupByCategory(catalog.services), [catalog.services]);
  const q = query.trim();

  // The list: every category, or the ones whose name or whose services match what was typed.
  const listed = useMemo(
    () =>
      groups
        .map((g) => {
          const label = g.name ?? t("femme.booking.catalog.uncategorized");
          const nameMatches = q !== "" && matchesText(label, q);
          const matching = q === "" || nameMatches ? g.services : g.services.filter((s) => matchesText(s.name, q));
          return { ...g, label, matching };
        })
        .filter((g) => g.matching.length > 0),
    [groups, q, t],
  );

  const picked = listed.find((g) => g.key === pickedKey) ?? listed[0] ?? null;

  if (catalog.services.length === 0) {
    return <Text variant="muted">{t("femme.booking.catalog.noServices")}</Text>;
  }

  const countOf = (services: { id: number }[]) => services.filter((s) => offered.has(s.id)).length;
  const dq = detailQuery.trim();
  const detailVisible = picked
    ? picked.matching.filter((s) => (!onlyOffered || offered.has(s.id)) && (dq === "" || matchesText(s.name, dq)))
    : [];
  const filtering = q !== "" || dq !== "" || onlyOffered;
  const truncated = !filtering && expandedKey !== picked?.key && detailVisible.length > PREVIEW_SIZE;
  const shown = truncated ? detailVisible.slice(0, PREVIEW_SIZE) : detailVisible;

  function pick(key: string) {
    setPickedKey(key);
    setDetailQuery("");
    setOnlyOffered(false);
    setView("detail");
  }

  function toggleCategory(allServices: { id: number }[]) {
    const ids = allServices.map((s) => s.id);
    onSetServices(ids, countOf(allServices) !== allServices.length);
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] xl:items-start" data-testid="booking-services-section">
      {/* the list of categories */}
      <div className={cn("min-w-0 flex-col gap-2", view === "detail" ? "hidden xl:flex" : "flex")}>
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("femme.booking.catalog.searchCategories")}
          aria-label={t("femme.booking.catalog.searchCategories")}
          data-testid="booking-services-search"
        />
        <p className="text-sm text-ink-3" data-testid="booking-services-count">
          {t("femme.booking.catalog.servicesCount", { count: offered.size, total: catalog.services.length })}
        </p>
        {listed.length === 0 ? (
          <Text variant="muted" data-testid="booking-services-empty">
            {t("femme.booking.catalog.noResults")}
          </Text>
        ) : null}
        <ul className="flex flex-col gap-2" aria-label={t("femme.booking.catalog.categoriesTitle")}>
          {listed.map((g, i) => {
            const selected = picked?.key === g.key;
            const slug = g.key || "none";
            const on = countOf(g.services);
            const isLast = isLastGroup(g) && i > 0;
            return (
              <li key={g.key} className="min-w-0" data-testid="booking-category">
                {isLast ? (
                  <div className="mb-2 mt-1 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-ink-3" aria-hidden data-testid="booking-category-last-divider">
                    <span className="h-px flex-1 bg-line" />
                    {t("femme.booking.catalog.lastDivider")}
                    <span className="h-px flex-1 bg-line" />
                  </div>
                ) : null}
                <div
                  className={cn(
                    "flex min-w-0 items-center gap-1 rounded-xl border pl-3 transition-colors",
                    selected ? "border-primary bg-primary-lt" : "border-line bg-surface hover:bg-primary-lt/50",
                  )}
                >
                  <TriStateCheckbox
                    checked={on === g.services.length}
                    indeterminate={on > 0 && on < g.services.length}
                    onChange={() => toggleCategory(g.services)}
                    aria-label={t("femme.booking.catalog.categoryCheckAria", { name: g.label })}
                    data-testid={`booking-category-check-${slug}`}
                  />
                  <button
                    type="button"
                    className="flex min-h-14 min-w-0 flex-1 items-center gap-2 rounded-xl py-2 pl-2 pr-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    aria-current={selected ? "true" : undefined}
                    onClick={() => pick(g.key)}
                    data-testid={`booking-category-open-${slug}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className={cn("block break-words text-sm text-ink", selected ? "font-extrabold" : "font-bold")}>{g.label}</span>
                      <span className="block text-xs text-ink-2" data-testid={`booking-category-count-${slug}`}>
                        {t("femme.booking.catalog.categoryCount", { offered: on, total: g.services.length })}
                      </span>
                    </span>
                    <span aria-hidden className="text-ink-3">
                      ›
                    </span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* the detail */}
      {picked ? (
        <div
          className={cn("min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:p-5", view === "list" ? "hidden xl:flex" : "flex")}
          data-testid={`booking-category-detail-${picked.key || "none"}`}
        >
          <Button type="button" variant="ghost" className={cn(ACTION_BUTTON, "self-start xl:hidden")} onClick={() => setView("list")} data-testid="booking-category-back">
            ‹ {t("femme.booking.catalog.categoriesTitle")}
          </Button>
          <div className="flex min-w-0 items-center gap-3">
            <TriStateCheckbox
              checked={countOf(picked.services) === picked.services.length}
              indeterminate={countOf(picked.services) > 0 && countOf(picked.services) < picked.services.length}
              onChange={() => toggleCategory(picked.services)}
              aria-label={t("femme.booking.catalog.categoryCheckAria", { name: picked.label })}
              data-testid="booking-category-detail-check"
            />
            <div className="min-w-0 flex-1">
              <h3 className="break-words font-heading text-lg font-extrabold text-ink" data-testid="booking-category-detail-title">
                {picked.label}
              </h3>
              <p className="text-sm text-ink-2" data-testid="booking-category-detail-count">
                {t("femme.booking.catalog.categoryDetailCount", { offered: countOf(picked.services), total: picked.services.length })}
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="min-w-0 sm:w-64">
              <Input
                type="search"
                value={detailQuery}
                onChange={(e) => setDetailQuery(e.target.value)}
                placeholder={t("femme.booking.catalog.searchInCategory", { name: picked.label })}
                aria-label={t("femme.booking.catalog.searchInCategory", { name: picked.label })}
                data-testid="booking-category-search"
              />
            </div>
            <div className="flex min-h-11 items-center gap-2 text-sm text-ink-2">
              <Switch id="booking-services-only-offered" checked={onlyOffered} onChange={(e) => setOnlyOffered(e.target.checked)} data-testid="booking-services-only-offered" />
              <label htmlFor="booking-services-only-offered" className="cursor-pointer">
                {t("femme.booking.catalog.onlyOffered")}
              </label>
            </div>
            <span className="hidden flex-1 sm:block" />
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className={ACTION_BUTTON}
                onClick={() => onSetServices(detailVisible.map((s) => s.id), true)}
                aria-label={`${t("femme.booking.catalog.allServices")}: ${picked.label}`}
                data-testid="booking-services-all"
              >
                {t("femme.booking.catalog.allServices")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className={ACTION_BUTTON}
                onClick={() => onSetServices(detailVisible.map((s) => s.id), false)}
                aria-label={`${t("femme.booking.catalog.markNone")}: ${picked.label}`}
                data-testid="booking-services-none"
              >
                {t("femme.booking.catalog.markNone")}
              </Button>
            </div>
          </div>

          {/* The services and the «Showing 12 of N» line sit in a block of FIXED height (room for 12 services in two columns plus that
              line, scrolling inside if a long name needs more): switching between a short and a long category then does not make the
              page grow and shrink, which moved the whole screen. Below `sm` the services are one column and this screen is a step of
              its own, so no fixed height. */}
          <div className="flex min-w-0 flex-col gap-4 sm:h-[36rem] sm:overflow-y-auto" data-testid="booking-category-services">
            {shown.length === 0 ? (
              <Text variant="muted" data-testid="booking-category-empty">
                {t("femme.booking.catalog.noResults")}
              </Text>
            ) : (
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label={picked.label}>
                {shown.map((s) => {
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
            )}

            {truncated ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-sm text-ink-3" data-testid="booking-category-truncated">
                <span>{t("femme.booking.catalog.shownOf", { shown: shown.length, total: detailVisible.length })}</span>
                <Button type="button" variant="ghost" className={ACTION_BUTTON} onClick={() => setExpandedKey(picked.key)} data-testid="booking-category-show-all">
                  {t("femme.booking.catalog.showAll", { total: detailVisible.length })}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
