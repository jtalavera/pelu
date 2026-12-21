import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@design-system";

/**
 * HU-120: what «Compartir» and the «⋯» options open used to appear below the action row, at the end
 * of a scrolling dialog, so on a phone it stayed out of sight. It is now a sheet that rises over the
 * bottom of the invoice dialog (like «Agregar propina»): scrim behind, the panel scrolls inside it,
 * Escape and the scrim close only the sheet. It is positioned against the dialog itself (the nearest
 * `relative` ancestor), so it needs no portal and the dialog stays the one `role="dialog"`.
 */
export function InvoicePanelSheet({
  panel,
  onClose,
  children,
}: {
  panel: string;
  onClose: () => void;
  children: ReactNode;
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
        className="absolute inset-0 z-10 rounded-card bg-tinta/40"
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="region"
        aria-label={t(`femme.billing.history.detail.panels.${panel}`)}
        data-testid={`invoice-panel-${panel}`}
        className="absolute inset-x-0 bottom-0 z-20 flex max-h-[85%] flex-col rounded-b-card rounded-t-3xl border-t border-line bg-surface shadow-2xl outline-none"
      >
        <div className="relative flex shrink-0 items-center justify-end px-3 pt-2">
          <span
            aria-hidden
            className="absolute left-1/2 top-2.5 h-1 w-10 -translate-x-1/2 rounded-full bg-line"
          />
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("femme.billing.history.detail.hidePanel")}
            data-testid={`invoice-panel-close-${panel}`}
            onClick={onClose}
          >
            ✕
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">{children}</div>
      </div>
    </>
  );
}
