import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, cn } from "@design-system";

/**
 * HU-126: inside the sheet the title already sits in the sheet's own header row, so a section that
 * brings its own box and heading («Revalidar en SIFEN» twice, in a frame inside the frame) draws
 * without its border and keeps its heading only for assistive tech.
 */
const InvoiceSheetBareContext = createContext(false);
export const InvoiceSheetBareProvider = InvoiceSheetBareContext.Provider;
export const useInvoiceSheetBare = () => useContext(InvoiceSheetBareContext);

/**
 * HU-120: what «Compartir» and the «⋯» options open used to appear below the action row, at the end
 * of a scrolling dialog, so on a phone it stayed out of sight. It is now a sheet that rises over the
 * bottom of the invoice dialog (like «Agregar propina»): scrim behind, the panel scrolls inside it,
 * Escape and the scrim close only the sheet. It is positioned against the dialog itself (the nearest
 * `relative` ancestor), so it needs no portal and the dialog stays the one `role="dialog"`.
 *
 * HU-126: the scrim now also covers the dialog's own 1 px border (it used to leave a light rim), the
 * header is one row — `‹ back · title · ✕` — and `tall` gives the sheet a height of its own (at least
 * 26 rem, never more than the dialog) so the «Más acciones» list and the option picked from it share
 * the same box instead of jumping.
 */
export function InvoicePanelSheet({
  panel,
  onClose,
  children,
  title,
  onBack,
  backLabel,
  tall = false,
  placement = "bottom",
}: {
  panel: string;
  onClose: () => void;
  children: ReactNode;
  /** Shown in the header row. Without it the header only holds the ✕ (the content brings its own title). */
  title?: string;
  /** With `title`: the «‹ …» link that goes back to the list the option was picked from. */
  onBack?: () => void;
  backLabel?: string;
  tall?: boolean;
  /**
   * HU-129: `bottom` (default) rises from the bottom of the dialog, like «Compartir» and «Más acciones»;
   * `center` floats in the middle of the dialog as a card (the tips, which are read and edited as a short
   * form, not picked from a list). Same scrim, same ✕, same Escape.
   */
  placement?: "bottom" | "center";
}) {
  const { t } = useTranslation();
  const sheetRef = useRef<HTMLDivElement>(null);
  // The parent builds a new `onClose` on every render; the effect must not re-run (and steal the
  // focus from a field being typed in) each time.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    sheetRef.current?.focus({ preventScroll: true });
    // Capture phase: the dialog's own Escape handler must not close the whole invoice.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("femme.billing.history.detail.hidePanel")}
        data-testid="invoice-panel-scrim"
        className="absolute -inset-px z-10 rounded-card bg-tinta/40"
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="region"
        aria-label={t(`femme.billing.history.detail.panels.${panel}`)}
        data-testid={`invoice-panel-${panel}`}
        data-placement={placement}
        className={cn(
          "absolute z-20 flex max-h-[85%] flex-col bg-surface shadow-2xl outline-none",
          placement === "center"
            ? "left-1/2 top-1/2 w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-card border border-line"
            : "inset-x-0 bottom-0 rounded-b-card rounded-t-3xl border-t border-line",
          tall && "min-h-[min(100%,26rem)]",
        )}
      >
        {placement === "bottom" ? (
          <span aria-hidden className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line" />
        ) : null}
        <div className={cn("flex shrink-0 items-center gap-2 px-4 pb-1", placement === "center" ? "pt-3" : "pt-1")}>
          {title ? (
            <div className="flex min-w-0 flex-1 items-center gap-2 pl-2">
              {onBack ? (
                <button
                  type="button"
                  data-testid="invoice-panel-back"
                  onClick={onBack}
                  className="-ml-1 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-1 text-sm font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span aria-hidden>‹</span>
                  {backLabel}
                </button>
              ) : null}
              <h3
                data-testid="invoice-panel-title"
                className="min-w-0 flex-1 truncate font-heading text-base font-extrabold text-ink"
              >
                {title}
              </h3>
            </div>
          ) : (
            <span className="flex-1" />
          )}
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0 text-ink-3"
            aria-label={t("femme.billing.history.detail.hidePanel")}
            data-testid={`invoice-panel-close-${panel}`}
            onClick={onClose}
          >
            ✕
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-1">
          {children}
        </div>
      </div>
    </>
  );
}
