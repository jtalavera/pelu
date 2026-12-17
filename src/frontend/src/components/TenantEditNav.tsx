import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMediaQuery } from "../hooks/useMediaQuery";

/** The sections of «Editar tenant» (HU-85), in the order they are listed. */
export type TenantEditSectionId = "general" | "users" | "billing" | "booking" | "stock";

export const TENANT_EDIT_SECTIONS: readonly TenantEditSectionId[] = [
  "general",
  "users",
  "billing",
  "booking",
  "stock",
];

type NavProps = {
  active: TenantEditSectionId;
  onChange: (id: TenantEditSectionId) => void;
  /** Shown as a small chip next to a section (e.g. the number of users). */
  counts?: Partial<Record<TenantEditSectionId, number>>;
  /** Sections that do not apply to this tenant (e.g. «Stock» when its tier has no Stock). */
  hidden?: readonly TenantEditSectionId[];
};

const panelId = (id: TenantEditSectionId) => `tenant-edit-panel-${id}`;
const tabId = (id: TenantEditSectionId) => `tenant-edit-tab-${id}`;

/**
 * Section list of the «Editar tenant» dialog: a vertical list on the left of a wide screen, a row of
 * pills that scrolls sideways on a phone. Arrow keys move between sections (Home / End jump to the ends).
 */
export function TenantEditNav({ active, onChange, counts, hidden = [] }: NavProps) {
  const { t } = useTranslation();
  const vertical = useMediaQuery("(min-width: 768px)");
  const refs = useRef<Partial<Record<TenantEditSectionId, HTMLButtonElement | null>>>({});

  const sections = TENANT_EDIT_SECTIONS.filter((id) => !hidden.includes(id));

  const move = (to: number) => {
    const next = sections[(to + sections.length) % sections.length];
    onChange(next);
    refs.current[next]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = sections.indexOf(active);
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      move(i + 1);
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      move(i - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      move(0);
    } else if (e.key === "End") {
      e.preventDefault();
      move(sections.length - 1);
    }
  };

  return (
    <div
      role="tablist"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-label={t("femme.platform.tenants.editNav.label")}
      onKeyDown={onKeyDown}
      data-testid="tenant-edit-nav"
      className="flex shrink-0 gap-1.5 overflow-x-auto pb-1 md:w-52 md:flex-col md:gap-1 md:overflow-visible md:pb-0 md:pr-3"
    >
      {sections.map((id) => {
        const on = id === active;
        const count = counts?.[id];
        return (
          <button
            key={id}
            ref={(el) => {
              refs.current[id] = el;
            }}
            type="button"
            role="tab"
            id={tabId(id)}
            aria-selected={on}
            aria-controls={panelId(id)}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(id)}
            data-testid={`tenant-edit-tab-${id}`}
            className={[
              "flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm md:rounded-xl md:px-3.5",
              on
                ? "bg-primary-lt font-extrabold text-primary-dk"
                : "font-semibold text-ink-2 hover:bg-primary-lt/60",
            ].join(" ")}
          >
            <span>{t(`femme.platform.tenants.editNav.${id}`)}</span>
            {count != null ? (
              <span
                data-testid={`tenant-edit-tab-${id}-count`}
                className="rounded-full bg-surface px-2 text-xs font-bold text-primary-dk md:ml-auto"
              >
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

type PanelProps = {
  id: TenantEditSectionId;
  active: TenantEditSectionId;
  children: ReactNode;
};

/**
 * One section of the dialog. Inactive sections stay mounted (just hidden), so what was typed in them and
 * what they already loaded survive a switch between sections.
 */
export function TenantEditPanel({ id, active, children }: PanelProps) {
  return (
    <div
      role="tabpanel"
      id={panelId(id)}
      aria-labelledby={tabId(id)}
      hidden={id !== active}
      data-testid={`tenant-edit-panel-${id}`}
      // `flex` would override the [hidden] attribute, so an inactive panel gets `hidden` as a class too.
      className={id === active ? "flex flex-col gap-4" : "hidden"}
    >
      {children}
    </div>
  );
}
