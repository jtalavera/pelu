import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@design-system";
import { ACTION_BUTTON } from "../../components/actionButtons";

/** done = ✓ green · pending = amber number · optional = gray dashed number (HU-COM-18 / HU-COM-37). */
export type StepTone = "done" | "pending" | "optional";

const CIRCLE: Record<StepTone, string> = {
  done: "bg-success text-white",
  pending: "bg-warning-lt text-warning",
  optional: "border-2 border-dashed border-ink-3 bg-surface text-ink-3",
};

/** A label with its current value, for the «values at a glance» of a closed step. */
export function StepValues({ items, testId }: { items: { label: string; value: string }[]; testId?: string }) {
  return (
    <dl className="m-0 flex flex-wrap gap-x-7 gap-y-2" data-testid={testId}>
      {items.map((it) => (
        <div key={it.label} className="flex min-w-[9rem] flex-col gap-0.5">
          <dt className="text-[12.5px] text-ink-3">{it.label}</dt>
          <dd className="m-0 text-base font-bold text-ink">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One step of «Configurar» on a vertical timeline (HU-COM-37): a numbered circle joined to the next
 * step by a line (green once the step is done), «PASO n DE 3», the title, a one-line summary, the
 * values it holds (visible without opening it), and a label on the right (the pill says what is
 * missing). A done step is edited in place: «Editar» opens it, it is marked «Editando» and the rest
 * dim; «Cerrar» (or «Seguir al paso n+1») folds it back.
 */
export function ConfigStep({
  n,
  total,
  title,
  summary,
  tone,
  pill,
  open,
  onToggle,
  values,
  dimmed,
  isLast,
  onNext,
  children,
}: {
  n: number;
  total: number;
  title: string;
  summary: ReactNode;
  tone: StepTone;
  /** What is missing, for tone «pending». «done» and «optional» use their own label. */
  pill?: string;
  open: boolean;
  onToggle: () => void;
  /** What the step holds now; shown while it is folded. */
  values?: ReactNode;
  /** Another step is being edited: this one steps back. */
  dimmed?: boolean;
  isLast?: boolean;
  /** Folds this step and opens the next one (not for the last step). */
  onNext?: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const label = tone === "done" ? t("femme.commissions.config.stepDone") : tone === "optional" ? t("femme.commissions.config.stepOptional") : pill;
  const editing = open && tone !== "pending";
  const highlighted = open && (tone === "pending" || editing);
  return (
    <li className="flex gap-1 sm:gap-2" data-testid={`config-step-${n}`} data-tone={tone} data-open={open} data-editing={editing}>
      <div aria-hidden className="flex w-9 flex-none flex-col items-center pt-3.5">
        <span
          data-testid={`config-step-${n}-badge`}
          className={`inline-flex size-9 flex-none items-center justify-center rounded-full text-[15px] font-extrabold ${CIRCLE[tone]} ${
            highlighted ? "ring-4 ring-primary-lt" : ""
          }`}
        >
          {tone === "done" ? "✓" : n}
        </span>
        {!isLast && <span className={`mt-1.5 -mb-3 w-[3px] flex-1 rounded-full ${tone === "done" ? "bg-success" : "bg-line"}`} data-testid={`config-step-${n}-line`} />}
      </div>
      <div
        className={`mb-3 min-w-0 flex-1 rounded-card border bg-surface shadow-sm transition-opacity ${
          highlighted ? "border-primary shadow-md" : "border-line"
        } ${dimmed ? "opacity-55" : ""}`}
        data-testid={`config-step-${n}-card`}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`config-step-${n}-body`}
          onClick={onToggle}
          data-testid={`config-step-${n}-toggle`}
          className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left sm:px-5"
        >
          <span className="min-w-0 flex-1">
            <span
              className={`block text-[11.5px] font-extrabold uppercase tracking-wider ${highlighted ? "text-primary" : "text-ink-3"}`}
              data-testid={`config-step-${n}-eyebrow`}
            >
              {t(tone === "optional" ? "femme.commissions.config.stepEyebrowOptional" : "femme.commissions.config.stepEyebrow", { n, total })}
            </span>
            <b className="block font-heading text-[17px] font-extrabold text-ink">{title}</b>
            <span className="text-[13px] text-ink-3" data-testid={`config-step-${n}-summary`}>
              {summary}
            </span>
          </span>
          {editing && (
            <span
              data-testid={`config-step-${n}-editing`}
              className="flex-none rounded-full bg-primary-lt px-3 py-1 text-[12.5px] font-extrabold text-primary"
            >
              {t("femme.commissions.config.stepEditing")}
            </span>
          )}
          {label && (
            <span
              data-testid={`config-step-${n}-pill`}
              className={`flex-none text-[13px] font-extrabold ${
                tone === "pending" ? "rounded-full bg-warning-lt px-3 py-1 text-warning" : tone === "done" ? "text-success" : "text-ink-3"
              }`}
            >
              {label}
            </span>
          )}
          {!open && tone !== "pending" && (
            <span
              data-testid={`config-step-${n}-edit`}
              className="hidden flex-none rounded-full border border-line px-3.5 py-2 text-[13px] font-extrabold text-primary sm:inline-flex"
            >
              {t("femme.commissions.config.stepEdit")}
            </span>
          )}
          <span aria-hidden className={`flex-none text-lg text-ink-3 transition-transform ${open ? "rotate-180" : ""}`}>
            ⌄
          </span>
        </button>
        {!open && values && (
          <div className="px-4 pb-4 sm:px-5" data-testid={`config-step-${n}-values`}>
            {values}
          </div>
        )}
        {open && (
          <div id={`config-step-${n}-body`} className="border-t border-line" data-testid={`config-step-${n}-body`}>
            {children}
            {tone !== "pending" && (
              <div className="flex flex-wrap justify-end gap-2.5 border-t border-line px-4 py-3 sm:px-5" data-testid={`config-step-${n}-footer`}>
                <Button variant="secondary" className={ACTION_BUTTON} onClick={onToggle} data-testid={`config-step-${n}-close`}>
                  {t("femme.commissions.config.stepClose")}
                </Button>
                {onNext && (
                  <Button className={ACTION_BUTTON} onClick={onNext} data-testid={`config-step-${n}-next`}>
                    {t("femme.commissions.config.stepNext", { n: n + 1 })} ›
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
