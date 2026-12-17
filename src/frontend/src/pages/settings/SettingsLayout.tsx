import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { IconChevronRight } from "@design-system";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { SETTINGS_GROUP_ORDER, useSettingsSections, useSettingsSectionsState } from "./settingsSections";

const SETTINGS_ROOT = "/app/settings";

/** `/app/settings` itself: on a wide screen jump to the first section; on a phone the layout shows the list. */
export function SettingsIndex() {
  const isWide = useMediaQuery("(min-width: 768px)");
  const { sections, loading } = useSettingsSectionsState();
  // Wait for the role: until /api/me answers, an admin would look like a non-admin and land on Timbrado.
  if (loading) return null;
  if (isWide && sections.length > 0) return <Navigate to={sections[0].path} replace />;
  return null;
}

/**
 * Configuración (HU-81): every section is one tap away in a grouped list — «Mi salón», «Facturación»,
 * «Seguridad» — instead of tabs plus a «⋯» menu. Wide screens show the list beside the section; on a phone
 * the list is its own screen and each section has a «‹ Configuración» link back to it. The section's primary
 * action (e.g. «Agregar timbrado») goes in the header slot via `SettingsHeaderAction`.
 */
export default function SettingsLayout() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const sections = useSettingsSections();
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);

  const atIndex = pathname.replace(/\/+$/, "") === SETTINGS_ROOT;
  const active = sections.find((s) => pathname.startsWith(s.path));

  // The list must not move when another section opens: the page always has the same width (it used to be
  // wider only for «Reservas online») and keeps room for the scrollbar, so a long section (scrollbar) and a
  // short one (none) are centred the same way.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.scrollbarGutter;
    root.style.scrollbarGutter = "stable";
    return () => {
      root.style.scrollbarGutter = previous;
    };
  }, []);

  const itemClass = ({ isActive }: { isActive: boolean }) =>
    [
      "flex min-h-14 items-center gap-3 rounded-xl px-3.5 no-underline md:min-h-11",
      isActive
        ? "bg-primary-lt font-extrabold text-primary-dk md:[&>svg:first-child]:text-primary"
        : "font-semibold text-ink hover:bg-primary-lt/60",
    ].join(" ");

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-4">
      {!atIndex ? (
        <Link
          to={SETTINGS_ROOT}
          className="inline-flex min-h-11 items-center gap-1 self-start text-sm font-bold text-primary no-underline md:hidden"
          data-testid="settings-back"
        >
          <IconChevronRight className="rotate-180" />
          {t("femme.settings.pageTitle")}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={`font-heading text-2xl font-extrabold text-ink sm:text-3xl ${atIndex ? "" : "hidden md:block"}`}>
          {t("femme.settings.pageTitle")}
        </h1>
        <div ref={setActionSlot} className="empty:hidden" />
      </div>
      <div className="flex min-w-0 flex-col gap-6 md:flex-row md:items-start">
        <nav
          aria-label={t("femme.settings.sectionTitle")}
          className={`w-full shrink-0 rounded-card border border-line bg-surface shadow-card px-2 pb-3 md:w-72 ${atIndex ? "block" : "hidden md:block"}`}
          data-testid="settings-nav"
        >
          {SETTINGS_GROUP_ORDER.map((group) => {
            const items = sections.filter((s) => s.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <div className="px-3.5 pb-1.5 pt-4 text-xs font-bold uppercase tracking-wider text-ink-3">
                  {t(`femme.settings.group.${group}`)}
                </div>
                <div className="flex flex-col gap-0.5">
                  {items.map((s) => (
                    <NavLink key={s.id} to={s.path} className={itemClass} data-testid={`settings-nav-${s.id}`}>
                      {s.icon}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px]">{t(s.labelKey)}</span>
                        <span aria-hidden className="block truncate text-xs font-semibold text-ink-3 md:hidden">
                          {t(s.descriptionKey)}
                        </span>
                      </span>
                      <IconChevronRight className="text-ink-3 md:hidden" />
                    </NavLink>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
        <div className={`min-w-0 flex-1 ${atIndex ? "hidden md:block" : "block"}`}>
          {active ? (
            <h2 className="mb-3 font-heading text-lg font-extrabold text-ink" data-testid="settings-section-title">
              {t(active.labelKey)}
            </h2>
          ) : null}
          <div className="min-w-0" data-testid="settings-content">
            <Outlet context={{ actionSlot }} />
          </div>
        </div>
      </div>
    </div>
  );
}
