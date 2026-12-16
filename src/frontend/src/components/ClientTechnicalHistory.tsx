import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Label, Pagination, Select, Spinner, Text } from "@design-system";
import {
  getClientTechnicalHistoryPage,
  type FormulaBlock,
  type TechnicalHistoryItem,
  type TechnicalHistoryPage,
  type TechnicalTemplateName,
} from "../api/technicalRecord";
import { fetchProfessionalOptions, type ProfessionalOption } from "../api/professionalOptions";
import { translateApiError } from "../api/parseApiErrorMessage";
import { useDateLocale } from "../i18n/dateLocale";
import { formatParaguayDate } from "../lib/paraguayDateTime";
import { ColorFormulaSummary } from "./ColorFormulaSummary";

const PAGE_SIZE = 5;
const TEMPLATES: TechnicalTemplateName[] = ["COLOR", "BARBERIA", "UNAS", "TRATAMIENTO", "SPA", "LIBRE"];

function text(v: unknown): string {
  return typeof v === "string" || typeof v === "number" ? String(v) : "";
}

/**
 * HU-FTE-04: the client's technical history under the permanent sheet, newest visit first, with
 * template and professional filters and pagination. Read-only: it never shows personal data or
 * amounts, so it is the same for the professional and for an inactive client.
 */
export function ClientTechnicalHistory({ clientId }: { clientId: number }) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const [template, setTemplate] = useState<"" | TechnicalTemplateName>("");
  const [professionalId, setProfessionalId] = useState("");
  const [page, setPage] = useState(0);
  const [professionals, setProfessionals] = useState<ProfessionalOption[]>([]);
  const [data, setData] = useState<TechnicalHistoryPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchProfessionalOptions().then((list) => {
      if (!cancelled) setProfessionals(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    getClientTechnicalHistoryPage(clientId, {
      template: template || undefined,
      professionalId: professionalId ? Number(professionalId) : undefined,
      page,
      size: PAGE_SIZE,
    })
      .then((res) => {
        if (cancelled) return;
        setError(null);
        setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, template, professionalId, page, t]);

  const filtered = template !== "" || professionalId !== "";

  const renderEntry = (item: TechnicalHistoryItem) => {
    const v = item.values;
    const blocks = Array.isArray(v.blocks) ? (v.blocks as FormulaBlock[]) : [];
    return (
      <li
        key={item.entryId}
        data-testid="technical-history-entry"
        data-template={item.template}
        className="flex flex-col gap-1 rounded-card border border-line bg-surface p-3 text-sm text-ink"
      >
        <p className="m-0 font-semibold" data-testid="technical-history-date">
          {t("femme.technical.clientHistory.entry", { date: formatParaguayDate(item.visitDate, dateLocale) })}
        </p>
        <p className="m-0 text-ink-3">
          {item.serviceName} · {item.professionalName} · {t(`femme.technical.template.${item.template}`)}
        </p>
        {blocks.length > 0 ? <dl className="m-0"><ColorFormulaSummary blocks={blocks} /></dl> : null}
        {text(v.technique) ? <p className="m-0">{t("femme.technical.clientHistory.technique")}: {text(v.technique)}</p> : null}
        {text(v.result) ? <p className="m-0">{t("femme.technical.clientHistory.result")}: {text(v.result)}</p> : null}
        {text(v.rating) ? <p className="m-0">{t("femme.technical.clientHistory.rating", { n: text(v.rating) })}</p> : null}
        {text(v.generalNotes) || text(v.notes) ? (
          <p className="m-0">{t("femme.technical.clientHistory.notes")}: {text(v.generalNotes) || text(v.notes)}</p>
        ) : null}
        {item.unavailableProductIds.length > 0 ? (
          <p className="m-0 text-ink-3">{t("femme.technical.clientHistory.unavailable")}</p>
        ) : null}
      </li>
    );
  };

  return (
    <section className="flex flex-col gap-3" data-testid="client-technical-history" aria-labelledby="client-technical-history-title">
      <h3 id="client-technical-history-title" className="m-0 font-heading text-base font-extrabold text-ink">
        {t("femme.technical.clientHistory.title")}
      </h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="technical-history-template">{t("femme.technical.clientHistory.filterTemplate")}</Label>
          <Select
            id="technical-history-template"
            value={template}
            onChange={(e) => {
              setTemplate(e.target.value as "" | TechnicalTemplateName);
              setPage(0);
            }}
          >
            <option value="">{t("femme.technical.clientHistory.all")}</option>
            {TEMPLATES.map((name) => (
              <option key={name} value={name}>
                {t(`femme.technical.template.${name}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="technical-history-professional">{t("femme.technical.clientHistory.filterProfessional")}</Label>
          <Select
            id="technical-history-professional"
            value={professionalId}
            onChange={(e) => {
              setProfessionalId(e.target.value);
              setPage(0);
            }}
          >
            <option value="">{t("femme.technical.clientHistory.allProfessionals")}</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {error ? (
        <Alert variant="destructive">{error}</Alert>
      ) : data == null ? (
        <div className="flex items-center gap-2">
          <Spinner size="sm" />
          <Text variant="muted">{t("femme.technical.clientHistory.loading")}</Text>
        </div>
      ) : data.content.length === 0 ? (
        <Text variant="muted" data-testid="technical-history-empty">
          {t(filtered ? "femme.technical.clientHistory.emptyFiltered" : "femme.technical.clientHistory.empty")}
        </Text>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="technical-history-list">
            {data.content.map(renderEntry)}
          </ul>
          {data.totalPages > 1 ? (
            <Pagination
              page={data.page + 1}
              pageCount={data.totalPages}
              onPageChange={(p) => setPage(p - 1)}
              previousLabel={t("femme.pagination.previous")}
              nextLabel={t("femme.pagination.next")}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
