import type { ReactNode } from "react";
import { Navigate, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Spinner } from "@design-system";
import { useMe } from "../hooks/useMe";

/**
 * HU-68 AC9: one URL, two screens — the admin's full client screens, or the professional's
 * restricted ones (names + technical sheet only; the backend enforces the same split).
 */
export function ProfessionalOrAdminRoute({
  admin,
  professional,
}: {
  admin: ReactNode;
  professional: ReactNode;
}) {
  const { t } = useTranslation();
  const { me, loading } = useMe();
  if (loading) {
    return (
      <div className="flex justify-center p-8">
        <Spinner label={t("femme.platform.loading")} />
      </div>
    );
  }
  return <>{me?.role === "PROFESSIONAL" ? professional : admin}</>;
}

/** HU-68 AC9: a professional opening `/app/clients/:id` lands on that client's technical sheet. */
export function RedirectToTechnicalSheet() {
  const { id } = useParams();
  return <Navigate to={`/app/clients/${id ?? ""}/technical-sheet`} replace />;
}

/**
 * HU-137: the client detail is a window over the list. The old address `/app/clients/:id[?tab=…]` (links, tours,
 * bookmarks) opens the list with that window already open.
 */
export function RedirectToClientWindow() {
  const { id } = useParams();
  const { search } = useLocation();
  const params = new URLSearchParams({ cliente: id ?? "" });
  new URLSearchParams(search).forEach((value, key) => {
    if (key !== "cliente") params.set(key, value);
  });
  return <Navigate to={`/app/clients?${params.toString()}`} replace />;
}
