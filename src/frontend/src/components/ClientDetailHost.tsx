import { useCallback, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Toast } from "@design-system";
import { ClientDetailModal, type ClientNotice } from "../pages/ClientDetailPage";

/**
 * HU-137 · The detail of a client is a window over the screen that lists clients (Clientes, Inactivos, Inicio).
 * The window is `?cliente=ID` (and `&tab=…`) on whatever screen is open, so a link, a reload and «Atrás» keep working.
 */

/** Opens the window of a client over the current screen. */
export function useOpenClientDetail() {
  const [, setSearchParams] = useSearchParams();
  return useCallback(
    (id: number | string) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("cliente", String(id));
          next.delete("tab");
          return next;
        },
        // Marks that WE opened it: closing goes back over every entry the window added (it and its tabs).
        { state: { clientWindowSteps: 1 } },
      );
    },
    [setSearchParams],
  );
}

/**
 * True while the client window is open. The guided tour has a single slot, so the screen behind steps aside
 * (`useTour(..., enabled && !open)`) and takes it back when the window closes.
 */
export function useClientWindowOpen(): boolean {
  const [params] = useSearchParams();
  return params.has("cliente");
}

export function ClientDetailHost({ onChanged }: { onChanged?: () => void }) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const clientId = params.get("cliente");
  const [notice, setNotice] = useState<ClientNotice | null>(null);

  const close = useCallback(() => {
    const steps = (location.state as { clientWindowSteps?: number } | null)?.clientWindowSteps;
    if (typeof steps === "number" && steps > 0) {
      navigate(-steps);
      return;
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("cliente");
        next.delete("tab");
        return next;
      },
      { replace: true },
    );
  }, [location.state, navigate, setParams]);

  return (
    <>
      {clientId ? (
        <ClientDetailModal
          key={clientId}
          clientId={clientId}
          onClose={close}
          onDone={(n) => {
            close();
            setNotice(n);
            onChanged?.();
          }}
        />
      ) : null}
      <Toast
        open={notice !== null}
        onOpenChange={(o) => {
          if (!o) setNotice(null);
        }}
        variant="success"
        duration={4000}
        data-testid="clients-toast"
      >
        {notice === "updated"
          ? t("femme.clients.editSuccess")
          : notice === "activated"
            ? t("femme.clients.rowActivateSuccess")
            : t("femme.clients.rowDeactivateSuccess")}
      </Toast>
    </>
  );
}
