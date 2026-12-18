import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Tabs, TabsContent, TabsList, TabsTrigger, Text } from "@design-system";
import type { BookingCatalog } from "../api/bookingSettings";
import { BookingCatalogProfessionals } from "./BookingCatalogProfessionals";
import { BookingCatalogServices } from "./BookingCatalogServices";

type ProState = { bookable: boolean; serviceIds: number[] };

/** What the administrator has marked; saved together with the rest of the screen («Guardar cambios»). */
export type CatalogDraft = { services: number[]; pros: Record<number, ProState> };

export function catalogToDraft(catalog: BookingCatalog): CatalogDraft {
  return {
    services: catalog.services.filter((s) => s.bookable).map((s) => s.id),
    pros: Object.fromEntries(catalog.professionals.map((p) => [p.id, { bookable: p.bookable, serviceIds: p.serviceIds }])),
  };
}

/** Stable text of a draft, to tell whether anything changed (order of the marks does not matter). */
export function catalogDraftKey(draft: CatalogDraft): string {
  const pros = Object.keys(draft.pros)
    .map(Number)
    .sort((a, b) => a - b)
    .map((id) => [id, draft.pros[id].bookable, [...draft.pros[id].serviceIds].sort((a, b) => a - b)]);
  return JSON.stringify([[...draft.services].sort((a, b) => a - b), pros]);
}

export function catalogDraftPayload(catalog: BookingCatalog, draft: CatalogDraft) {
  return {
    serviceIds: draft.services,
    professionals: catalog.professionals.map((p) => ({
      id: p.id,
      bookable: draft.pros[p.id]?.bookable ?? false,
      serviceIds: draft.pros[p.id]?.serviceIds ?? [],
    })),
  };
}

type Props = {
  catalog: BookingCatalog;
  draft: CatalogDraft;
  onChange: (next: CatalogDraft) => void;
  /** The server's refusal when saving what is bookable (shown here: the tab opens on it). */
  error: string | null;
  /** Controlled section (the status card's step buttons open one); without it the section keeps its own state. */
  section?: CatalogSection;
  onSectionChange?: (next: CatalogSection) => void;
};

export type CatalogSection = "services" | "professionals";
type Section = CatalogSection;

const SEGMENT_LIST = "h-auto sm:h-auto sm:min-h-0 w-auto justify-start gap-1 self-start rounded-full bg-primary-lt p-1";
const SEGMENT =
  "min-h-11 gap-2 rounded-full border-2 border-transparent px-4 text-sm font-semibold text-ink-2 aria-selected:border-primary aria-selected:bg-surface aria-selected:font-extrabold aria-selected:text-primary";

/**
 * RSV-02 criterios 3 y 4, HU-87: which services are offered online, which professionals can be chosen
 * and which of the offered services each one does. Two sections («Services» / «Professionals») instead
 * of two side-by-side cards, so it stays readable with many services and many professionals. It only
 * edits the draft; the screen's save bar saves it.
 */
export function BookingCatalogSection({ catalog, draft, onChange, error, section: sectionProp, onSectionChange }: Props) {
  const { t } = useTranslation();
  const [ownSection, setOwnSection] = useState<Section>("services");
  const section = sectionProp ?? ownSection;
  const setSection = (next: Section) => {
    setOwnSection(next);
    onSectionChange?.(next);
  };
  const offered = useMemo(() => new Set(draft.services), [draft.services]);

  function setServices(ids: number[], on: boolean) {
    const touched = new Set(ids);
    const services = on
      ? [...new Set([...draft.services, ...ids])]
      : draft.services.filter((s) => !touched.has(s));
    // A service that is no longer offered cannot be done by anyone.
    const pros = on
      ? draft.pros
      : Object.fromEntries(
          Object.entries(draft.pros).map(([k, v]) => [k, { ...v, serviceIds: v.serviceIds.filter((s) => !touched.has(s)) }]),
        );
    onChange({ services, pros });
  }

  function setPro(id: number, patch: Partial<ProState>) {
    onChange({ ...draft, pros: { ...draft.pros, [id]: { ...(draft.pros[id] ?? { bookable: false, serviceIds: [] }), ...patch } } });
  }

  return (
    <section className="flex min-w-0 flex-col gap-4" data-tour="booking-catalog" data-testid="booking-catalog">
      <Text variant="muted">{t("femme.booking.catalog.lead")}</Text>

      {error ? (
        <Alert variant="destructive" role="alert" data-testid="booking-catalog-error">
          {error}
        </Alert>
      ) : null}

      <div className="flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:p-5">
        <Tabs value={section} onValueChange={(v) => setSection(v as Section)}>
          <TabsList className={SEGMENT_LIST} aria-label={t("femme.booking.catalog.sectionAria")}>
            <TabsTrigger value="services" className={SEGMENT} data-testid="booking-catalog-tab-services">
              {t("femme.booking.catalog.servicesTitle")}
              <span className="text-xs font-bold text-ink-3" data-testid="booking-catalog-tab-services-count">
                {t("femme.booking.catalog.servicesTabCount", { offered: offered.size, total: catalog.services.length })}
              </span>
            </TabsTrigger>
            <TabsTrigger value="professionals" className={SEGMENT} data-testid="booking-catalog-tab-professionals">
              {t("femme.booking.catalog.professionalsTitle")}
              <span className="text-xs font-bold text-ink-3" data-testid="booking-catalog-tab-professionals-count">
                {catalog.professionals.length}
              </span>
            </TabsTrigger>
          </TabsList>
          <TabsContent value="services" className="mt-4">
            <BookingCatalogServices catalog={catalog} offered={offered} onSetServices={setServices} />
          </TabsContent>
          <TabsContent value="professionals" className="mt-4">
            <BookingCatalogProfessionals
              catalog={catalog}
              offered={offered}
              pros={draft.pros}
              onSetPro={setPro}
              onGoToServices={() => setSection("services")}
            />
          </TabsContent>
        </Tabs>
      </div>
    </section>
  );
}
