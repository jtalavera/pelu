import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Badge,
  Button,
  Card,
  Heading,
  Input,
  Label,
  LocalityCombobox,
  Modal,
  Select,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Text,
  type Locality,
} from "@design-system";
import { femmeJson, femmePutJson, femmePostJson } from "../api/femmeClient";
import {
  listAppointments,
  listClientAppointmentHistory,
  type Appointment,
} from "../api/appointments";
import { listInvoicesPaged, type InvoiceListItem } from "../api/invoices";
import { translateApiError } from "../api/parseApiErrorMessage";
import { focusMessageBox } from "../util/focusMessageBox";
import { FieldValidationError } from "../components/FieldValidationError";
import {
  ClientProfileExtrasFields,
  EMPTY_PROFILE_EXTRAS,
  profileExtrasFromClient,
  profileExtrasPayload,
  validateProfileExtras,
  type ClientProfileExtras,
} from "../components/ClientProfileExtrasFields";
import { useClientSummary, type ClientSummary } from "../components/ClientSummary";
import { ClientTechnicalSheetForm } from "../components/ClientTechnicalSheetForm";
import { ClientListPager } from "../components/ClientListPager";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { InvoiceDetailModal } from "../components/InvoiceDetailModal";
import { InvoiceStatePill } from "../components/InvoiceStatePill";
import { StatusBadge } from "../components/StatusBadge";
import { useDateLocale } from "../i18n/dateLocale";
import { useLocalitySearch } from "../hooks/useLocalitySearch";
import { isBirthdayOn } from "../lib/clientBirthday";
import { formatAmountDecimal } from "../lib/formatMoney";
import { formatParaguayPhone, isCompleteParaguayPhone, toLocalParaguayPhone, toWhatsAppPhone } from "../lib/paraguayPhone";
import { buildWhatsAppUrl, isMobileDevice, WHATSAPP_WINDOW_NAME } from "../lib/whatsappShare";
import { isValidEmail } from "../lib/validateEmail";
import { validateRuc } from "../lib/validateRuc";
import { WhatsAppConsentSwitch } from "../components/WhatsAppConsentSwitch";
import { useFeatureFlag } from "../hooks/useFeatureFlags";
import { useTour } from "../tour/useTour";
import { useTourContext } from "../tour/TourContext";
import { clientDetailSteps } from "../tour/steps/clientDetail";

type Client = {
  id: number;
  fullName: string;
  phone: string | null;
  email: string | null;
  ruc: string | null;
  active: boolean;
  visitCount: number;
  address?: string | null;
  departmentCode?: string | null;
  departmentName?: string | null;
  cityCode?: string | null;
  cityName?: string | null;
  identityDocumentNumber?: string | null;
  identityDocumentType?: string | null;
  taxpayerType?: string | null;
  businessName?: string | null;
  birthdayDay?: number | null;
  birthdayMonth?: number | null;
  birthdayYear?: number | null;
  acquisitionChannel?: string | null;
  acquisitionChannelOther?: string | null;
  whatsappOptIn?: boolean;
  whatsappOptInAt?: string | null;
};

const IDENTITY_DOCUMENT_TYPE_OPTIONS = [
  { value: "RUC", labelKey: "femme.clients.identityDocumentTypeRuc" },
  { value: "CEDULA_PARAGUAYA", labelKey: "femme.clients.identityDocumentTypeCedulaParaguaya" },
  { value: "PASAPORTE", labelKey: "femme.clients.identityDocumentTypePasaporte" },
  { value: "CEDULA_EXTRANJERA", labelKey: "femme.clients.identityDocumentTypeCedulaExtranjera" },
  { value: "CARNET_RESIDENCIA", labelKey: "femme.clients.identityDocumentTypeCarnetResidencia" },
  { value: "TARJETA_DIPLOMATICA", labelKey: "femme.clients.identityDocumentTypeTarjetaDiplomatica" },
  { value: "OTRO", labelKey: "femme.clients.identityDocumentTypeOtro" },
  { value: "INNOMINADO", labelKey: "femme.clients.identityDocumentTypeInnominado" },
] as const;

/** Client tabs: "data" is the default and not written to the URL. */
const CLIENT_TABS = ["data", "appointments", "invoices", "sheet", "radiography"] as const;
type ClientTab = (typeof CLIENT_TABS)[number];
/**
 * Segmented tab bar (same look as the approved mockup): a soft container, transparent tabs and a
 * white "raised" pill for the selected one. The last tab (client history) carries the only orange
 * accent on the screen.
 */
const TAB_LIST_CLASS =
  "w-full rounded-2xl p-1 gap-1 sm:h-auto sm:min-h-0 sm:justify-start";
const TAB_TRIGGER_CLASS =
  "min-h-11 flex-1 rounded-[10px] bg-transparent px-4 py-2 font-bold text-ink-2 hover:bg-transparent sm:py-2 " +
  "aria-selected:bg-surface aria-selected:text-primary aria-selected:shadow-[0_1px_2px_rgba(10,31,51,0.12)]";
const TAB_TRIGGER_ACCENT_CLASS =
  "bg-gradient-to-br from-[#FBE3CC] to-[#F7C9A6] font-extrabold text-[#7A3E00] " +
  "aria-selected:bg-gradient-to-br aria-selected:from-[#F3A66B] aria-selected:to-[#E0783A] aria-selected:text-white";
const HISTORY_PAGE_SIZE = 10;

/** Same legacy derivation the backend uses (ClientIdentityDocumentType.resolve). */
function resolveIdentityDocumentTypeAndNumber(client: Client): { type: string; number: string } {
  if (client.identityDocumentType) {
    const number =
      client.identityDocumentType === "RUC"
        ? (client.ruc ?? "")
        : (client.identityDocumentNumber ?? "");
    return { type: client.identityDocumentType, number };
  }
  if (client.ruc) return { type: "RUC", number: client.ruc };
  if (client.identityDocumentNumber) {
    return { type: "CEDULA_PARAGUAYA", number: client.identityDocumentNumber };
  }
  return { type: "RUC", number: "" };
}

function localityFromClient(c: Client): Locality | null {
  if (!c.departmentCode || !c.departmentName || !c.cityCode || !c.cityName) return null;
  return {
    departmentCode: c.departmentCode,
    departmentName: c.departmentName,
    cityCode: c.cityCode,
    cityName: c.cityName,
  };
}

function formatShortDate(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatLongDate(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatTime(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function Disclosure({
  id,
  label,
  open,
  onToggle,
  testId,
  children,
}: {
  id: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <section data-testid={testId} className="border-t border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        data-testid={`${testId}-toggle`}
        onClick={onToggle}
        className="flex min-h-11 w-full items-center justify-between py-2 text-left font-semibold text-ink"
      >
        {label}
        <span aria-hidden="true" className={`transition-transform ${open ? "rotate-180" : ""}`}>
          ⌄
        </span>
      </button>
      {open ? (
        <div id={id} className="flex flex-col gap-4 pb-4">
          {children}
        </div>
      ) : null}
    </section>
  );
}

function RankBars({
  rows,
  tone,
  testId,
}: {
  rows: Array<{ key: string; label: string; value: number; display: string }>;
  tone: "orange" | "primary";
  testId: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="flex flex-col gap-3" data-testid={testId} role="list">
      {rows.map((r) => (
        <li key={r.key} data-testid={`${testId}-item`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1">
          <span className="break-words font-semibold text-ink">{r.label}</span>
          <span className="text-sm font-semibold text-ink-3">{r.display}</span>
          <span className="col-span-2 h-2.5 overflow-hidden rounded-full bg-primary-lt">
            <span
              className={`block h-full rounded-full ${
                tone === "orange" ? "bg-gradient-to-r from-[#F3A66B] to-[#E0783A]" : "bg-primary"
              }`}
              style={{ width: `${Math.round((r.value / max) * 100)}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Client "radiography": spend, most-used services, usual professionals and the latest services. */
function ClientRadiography({
  client,
  summaryState,
  locale,
}: {
  client: Client;
  summaryState: { summary: ClientSummary | null; error: string | null };
  locale: string;
}) {
  const { t } = useTranslation();
  const { summary, error } = summaryState;
  if (error) {
    return (
      <Alert variant="destructive" title={t("femme.clients.errorTitle")}>
        {error}
      </Alert>
    );
  }
  if (!summary) {
    return (
      <div className="flex items-center justify-center gap-2 py-6">
        <Spinner size="md" />
        <Text>{t("femme.clients.loading")}</Text>
      </div>
    );
  }
  const totalPro = summary.professionalRanking.reduce((acc, p) => acc + p.serviceCount, 0);
  const empty = summary.topServices.length === 0 && summary.lastServices.length === 0;
  const stat = (label: string, value: string, id: string) => (
    <div data-testid={id} className="flex flex-col gap-0.5 rounded-xl bg-primary-lt p-3">
      <b className="font-heading text-xl font-extrabold text-ink">{value}</b>
      <span className="text-xs text-ink-2">{label}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-4" data-testid="client-radiography">
      <Card className="flex flex-col gap-3 p-4 sm:p-5">
        <Heading as="h2" className="text-base">
          {t("femme.clients.radiography.title")}
        </Heading>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {stat(t("femme.clients.radiography.visits"), String(client.visitCount), "client-radiography-visits")}
          {stat(
            t("femme.clients.radiography.spent"),
            `Gs. ${formatAmountDecimal(summary.spentLast12Months ?? 0)}`,
            "client-radiography-spent",
          )}
          {stat(
            t("femme.clients.radiography.ticket"),
            `Gs. ${formatAmountDecimal(summary.averageTicketLast12Months ?? 0)}`,
            "client-radiography-ticket",
          )}
        </div>
      </Card>

      {empty ? (
        <Card className="p-4">
          <Text variant="muted" data-testid="client-radiography-empty">
            {t("femme.clients.radiography.empty")}
          </Text>
        </Card>
      ) : (
        <>
          <Card className="flex flex-col gap-3 p-4 sm:p-5">
            <Heading as="h2" className="text-base">
              {t("femme.clients.radiography.topServices")}
            </Heading>
            <RankBars
              testId="client-radiography-services"
              tone="orange"
              rows={summary.topServices.map((s) => ({
                key: s.serviceName,
                label: s.serviceName,
                value: s.count,
                display: t("femme.clients.radiography.times", { count: s.count }),
              }))}
            />
          </Card>

          <Card className="flex flex-col gap-3 p-4 sm:p-5">
            <Heading as="h2" className="text-base">
              {t("femme.clients.radiography.professionals")}
            </Heading>
            <RankBars
              testId="client-radiography-professionals"
              tone="primary"
              rows={summary.professionalRanking.map((p) => ({
                key: String(p.id),
                label: p.fullName,
                value: p.serviceCount,
                display: `${Math.round((p.serviceCount / Math.max(1, totalPro)) * 100)}%`,
              }))}
            />
          </Card>

          <Card className="flex flex-col gap-1 p-4 sm:p-5">
            <Heading as="h2" className="mb-2 text-base">
              {t("femme.clients.radiography.lastServices")}
            </Heading>
            <ul className="flex flex-col" role="list" data-testid="client-radiography-last">
              {summary.lastServices.map((s, i) => (
                <li
                  key={`${s.performedAt}-${i}`}
                  className="flex items-start gap-3 border-t border-line py-3 first:border-t-0"
                >
                  <div className="w-16 shrink-0 font-semibold text-ink">
                    {formatShortDate(s.performedAt, locale)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-ink">{s.serviceName}</div>
                    {s.professionalName ? (
                      <div className="text-sm text-ink-3">{s.professionalName}</div>
                    ) : null}
                  </div>
                  <div className="shrink-0 font-semibold text-ink">Gs. {formatAmountDecimal(s.price)}</div>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}

export type ClientNotice = "updated" | "activated" | "deactivated";

/** History entries added since the window opened (set by `useOpenClientDetail`); absent when opened by address. */
function nextWindowState(state: unknown) {
  const steps = (state as { clientWindowSteps?: number } | null)?.clientWindowSteps;
  return typeof steps === "number" ? { clientWindowSteps: steps + 1 } : undefined;
}

/**
 * HU-137 · The detail of a client as a centered window over the list (Clientes, Inactivos, Inicio) instead of
 * a screen of its own. The active tab lives in the URL (?tab=…) next to ?cliente=ID.
 */
export function ClientDetailModal({
  clientId: id,
  onClose,
  onDone,
}: {
  clientId: string;
  onClose: () => void;
  /** Saved, activated or deactivated: the window closes and the screen behind reports the outcome. */
  onDone: (notice: ClientNotice) => void;
}) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const guidedTourEnabled = useFeatureFlag("GUIDED_TOUR");
  const { startTour } = useTourContext();
  useTour("client-detail", clientDetailSteps, undefined, guidedTourEnabled);
  const location = useLocation();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [client, setClient] = useState<Client | null>(null);

  // The active tab lives in the URL (?tab=…); no / unknown value = "Datos".
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab = CLIENT_TABS.includes(tabParam as ClientTab) ? (tabParam as ClientTab) : "data";
  const setTab = (next: string) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === "data") params.delete("tab");
        else params.set("tab", next);
        return params;
      },
      // Each tab is a history entry (HU-70: «Atrás» goes back through the tabs); the window remembers how many
      // entries it added so that closing it returns to the screen as it was before opening.
      { replace: false, state: nextWindowState(location.state) },
    );
  };

  // Edit form state
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [identityDocumentType, setIdentityDocumentType] = useState("RUC");
  const [identityDocumentNumber, setIdentityDocumentNumber] = useState("");
  const [taxpayerType, setTaxpayerType] = useState("PERSONA_FISICA");
  const [businessName, setBusinessName] = useState("");
  const [address, setAddress] = useState("");
  const [locality, setLocality] = useState<Locality | null>(null);
  const [extras, setExtras] = useState<ClientProfileExtras>(EMPTY_PROFILE_EXTRAS);
  const [openSection, setOpenSection] = useState<"fiscal" | "profile" | null>(null);
  const localitySearch = useLocalitySearch();
  const [fieldError, setFieldError] = useState<{
    fullName?: string;
    identityDocumentNumber?: string;
    phone?: string;
    email?: string;
    birthday?: string;
    acquisitionOther?: string;
  } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveMessagesRef = useRef<HTMLDivElement | null>(null);
  const [saving, setSaving] = useState(false);

  // HU-137: closing with unsaved edits asks first. The baseline is the form as it was right after loading.
  const formSnapshot = JSON.stringify([
    fullName,
    phone,
    email,
    identityDocumentType,
    identityDocumentNumber,
    taxpayerType,
    businessName,
    address,
    locality,
    extras,
  ]);
  const [baseline, setBaseline] = useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const dirty = baseline !== null && baseline !== formSnapshot;
  function requestClose() {
    if (dirty && !saving) setDiscardOpen(true);
    else onClose();
  }

  const [deactivating, setDeactivating] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Client | null>(null);
  const [reactivating, setReactivating] = useState(false);

  // Appointments and invoices load only once their tab is opened.
  const [apptsLoading, setApptsLoading] = useState(false);
  const [apptsError, setApptsError] = useState<string | null>(null);
  const [apptsLoaded, setApptsLoaded] = useState(false);
  const [upcoming, setUpcoming] = useState<Appointment[]>([]);
  const [pastAppts, setPastAppts] = useState<Appointment[]>([]);
  const [pastPage, setPastPage] = useState(0);
  const [pastTotalPages, setPastTotalPages] = useState(0);
  const [pastTotal, setPastTotal] = useState(0);
  const [pastSize, setPastSize] = useState(HISTORY_PAGE_SIZE);
  const [invLoading, setInvLoading] = useState(false);
  const [invError, setInvError] = useState<string | null>(null);
  const [invLoaded, setInvLoaded] = useState(false);
  const [invoices, setInvoices] = useState<InvoiceListItem[]>([]);
  const [invoicePage, setInvoicePage] = useState(0);
  const [invoiceTotalPages, setInvoiceTotalPages] = useState(0);
  const [invoiceTotal, setInvoiceTotal] = useState(0);
  const [invoiceSize, setInvoiceSize] = useState(HISTORY_PAGE_SIZE);
  /** What the invoice list is showing: state chip and the number searched (typed text apart, until «Buscar»). */
  const [invoiceState, setInvoiceState] = useState<"" | "APPROVED" | "VOIDED">("");
  const [invoiceQuery, setInvoiceQuery] = useState("");
  const [invoiceSearchText, setInvoiceSearchText] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await femmeJson<Client>(`/api/clients/${id ?? ""}`);
      setClient(data);
      setFullName(data.fullName);
      setPhone(toLocalParaguayPhone(data.phone));
      setEmail(data.email ?? "");
      const resolved = resolveIdentityDocumentTypeAndNumber(data);
      setIdentityDocumentType(resolved.type);
      setIdentityDocumentNumber(resolved.number);
      setTaxpayerType(data.taxpayerType ?? "PERSONA_FISICA");
      setBusinessName(data.businessName ?? "");
      setAddress(data.address ?? "");
      setLocality(localityFromClient(data));
      setExtras(profileExtrasFromClient(data));
    } catch {
      setLoadError(t("femme.clients.profileLoadError"));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    // The form just took the loaded client: that is what «unsaved» is measured against.
    // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
    if (client) setBaseline(formSnapshot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  const clientIdNum = id ? Number(id) : NaN;
  const summaryState = useClientSummary(clientIdNum);

  useEffect(() => {
    if (tab !== "appointments" || apptsLoaded || !id || Number.isNaN(clientIdNum)) return;
    let cancelled = false;
    (async () => {
      setApptsLoading(true);
      setApptsError(null);
      const now = new Date();
      const futureEnd = new Date(now);
      futureEnd.setMonth(futureEnd.getMonth() + 6);
      futureEnd.setHours(23, 59, 59, 999);
      try {
        const [next, past] = await Promise.all([
          listAppointments(now.toISOString(), futureEnd.toISOString(), null, clientIdNum),
          listClientAppointmentHistory(clientIdNum, 0, HISTORY_PAGE_SIZE),
        ]);
        if (cancelled) return;
        setUpcoming(next);
        setPastAppts(past.content);
        setPastPage(0);
        setPastTotalPages(past.totalPages);
        setPastTotal(past.totalElements);
        setApptsLoaded(true);
      } catch (e) {
        if (!cancelled) setApptsError(translateApiError(e, t, "femme.clients.historyLoadError"));
      } finally {
        if (!cancelled) setApptsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, apptsLoaded, id, clientIdNum, t]);

  useEffect(() => {
    if (tab !== "invoices" || invLoaded || !id || Number.isNaN(clientIdNum)) return;
    let cancelled = false;
    (async () => {
      setInvLoading(true);
      setInvError(null);
      try {
        const inv = await listInvoicesPaged({ clientId: clientIdNum, page: 0, size: HISTORY_PAGE_SIZE });
        if (cancelled) return;
        setInvoices(inv.content);
        setInvoicePage(0);
        setInvoiceTotalPages(inv.totalPages);
        setInvoiceTotal(inv.totalElements);
        setInvLoaded(true);
      } catch (e) {
        if (!cancelled) setInvError(translateApiError(e, t, "femme.clients.historyLoadError"));
      } finally {
        if (!cancelled) setInvLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, invLoaded, id, clientIdNum, t]);

  /** HU-140: a page of past appointments replaces the one on screen. */
  async function goToPastPage(page: number, size = pastSize) {
    setLoadingMore(true);
    try {
      const past = await listClientAppointmentHistory(clientIdNum, page, size);
      setPastAppts(past.content);
      setPastPage(page);
      setPastSize(size);
      setPastTotalPages(past.totalPages);
      setPastTotal(past.totalElements);
    } catch (e) {
      setApptsError(translateApiError(e, t, "femme.clients.historyLoadError"));
    } finally {
      setLoadingMore(false);
    }
  }

  /** HU-140: a page of invoices, for the state chip and number given (any change of filter starts at page 1). */
  async function goToInvoicePage(
    page: number,
    opts: { size?: number; state?: "" | "APPROVED" | "VOIDED"; query?: string } = {},
  ) {
    const size = opts.size ?? invoiceSize;
    const state = opts.state ?? invoiceState;
    const query = opts.query ?? invoiceQuery;
    setLoadingMore(true);
    try {
      const inv = await listInvoicesPaged({
        clientId: clientIdNum,
        page,
        size,
        status: state || undefined,
        q: query.trim() || undefined,
      });
      setInvoices(inv.content);
      setInvoicePage(page);
      setInvoiceSize(size);
      setInvoiceState(state);
      setInvoiceQuery(query);
      setInvoiceTotalPages(inv.totalPages);
      setInvoiceTotal(inv.totalElements);
      setInvError(null);
    } catch (e) {
      setInvError(translateApiError(e, t, "femme.clients.historyLoadError"));
    } finally {
      setLoadingMore(false);
    }
  }

  const nextAppointment = useMemo(
    () =>
      [...upcoming].sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())[0] ??
      null,
    [upcoming],
  );

  const pastSorted = useMemo(
    () => [...pastAppts].sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime()),
    [pastAppts],
  );

  /** Desktop opens WhatsApp Web directly (no "app or web" chooser), reusing one tab; phones open the app. */
  function openWhatsApp(phone: string | null) {
    const wa = toWhatsAppPhone(phone);
    if (!wa) return;
    const mobile = isMobileDevice();
    window.open(
      buildWhatsAppUrl(wa, "", mobile),
      mobile ? "_blank" : WHATSAPP_WINDOW_NAME,
      mobile ? "noopener,noreferrer" : undefined,
    );
  }

  useEffect(() => {
    if (saveError) focusMessageBox(saveMessagesRef.current);
  }, [saveError]);

  async function saveClient() {
    setFieldError(null);
    setSaveError(null);
    const nextErr: NonNullable<typeof fieldError> = {};

    if (!fullName.trim()) {
      nextErr.fullName = t("femme.clients.fullNameRequired");
    }
    const isRucType = identityDocumentType === "RUC";
    const isInnominado = identityDocumentType === "INNOMINADO";
    const documentNumberTrim = isInnominado ? "" : identityDocumentNumber.trim();
    if (isRucType && documentNumberTrim && !validateRuc(documentNumberTrim)) {
      nextErr.identityDocumentNumber = t("femme.clients.rucInvalid");
    }
    if (phone.trim() && !isCompleteParaguayPhone(phone.trim())) {
      nextErr.phone = t("femme.clients.phoneInvalid");
    }
    if (email.trim() && !isValidEmail(email.trim())) {
      nextErr.email = t("femme.clients.emailInvalid");
    }
    const extrasErr = validateProfileExtras(extras, t);
    if (extrasErr.birthday) nextErr.birthday = extrasErr.birthday;
    if (extrasErr.other) nextErr.acquisitionOther = extrasErr.other;
    if (Object.keys(nextErr).length > 0) {
      setFieldError(nextErr);
      if (nextErr.identityDocumentNumber) setOpenSection("fiscal");
      else if (nextErr.birthday || nextErr.acquisitionOther) setOpenSection("profile");
      return;
    }

    setSaving(true);
    try {
      await femmePutJson<Client>(`/api/clients/${id ?? ""}`, {
        fullName: fullName.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        ruc: isRucType ? documentNumberTrim || null : null,
        identityDocumentNumber: !isRucType && !isInnominado ? documentNumberTrim || null : null,
        identityDocumentType: documentNumberTrim ? identityDocumentType : null,
        taxpayerType: isRucType ? taxpayerType : null,
        businessName: !isInnominado ? businessName.trim() || null : null,
        address: address.trim() || null,
        departmentCode: locality?.departmentCode ?? null,
        departmentName: locality?.departmentName ?? null,
        cityCode: locality?.cityCode ?? null,
        cityName: locality?.cityName ?? null,
        ...profileExtrasPayload(extras),
      });
      // Saving closes the window: the screen behind shows the success notice.
      onDone("updated");
    } catch (e) {
      setSaveError(translateApiError(e, t, "femme.clients.saveError"));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeactivate() {
    if (!deactivateTarget || !id) return;
    setDeactivating(true);
    setSaveError(null);
    try {
      await femmePostJson<Client>(`/api/clients/${id}/deactivate`, {});
      setDeactivateTarget(null);
      onDone("deactivated");
    } catch (e) {
      setSaveError(translateApiError(e, t, "femme.clients.saveError"));
      setDeactivateTarget(null);
    } finally {
      setDeactivating(false);
    }
  }

  async function activateClient() {
    if (!client || !id) return;
    setReactivating(true);
    setSaveError(null);
    try {
      await femmePostJson<Client>(`/api/clients/${id}/activate`, {});
      onDone("activated");
    } catch (e) {
      setSaveError(translateApiError(e, t, "femme.clients.saveError"));
    } finally {
      setReactivating(false);
    }
  }

  if (loading) {
    return (
      <Modal open onClose={onClose} title={t("femme.clients.title")} className="max-w-3xl">
        <div className="flex min-h-[30vh] items-center justify-center gap-3">
          <Spinner size="lg" />
          <Text>{t("femme.clients.loading")}</Text>
        </div>
      </Modal>
    );
  }

  if (loadError || !client) {
    return (
      <Modal open onClose={onClose} title={t("femme.clients.title")} className="max-w-3xl">
        <Alert variant="destructive" title={t("femme.clients.errorTitle")}>
          {loadError ?? t("femme.clients.profileLoadError")}
        </Alert>
      </Modal>
    );
  }

  const { summary } = summaryState;
  const phoneDigits = client.phone ? client.phone.replace(/[^\d+]/g, "") : "";

  const modalTitle = (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="break-words" data-testid="client-detail-name">
        {client.fullName}
      </span>
      {isBirthdayOn(client.birthdayDay ?? null, client.birthdayMonth ?? null, new Date()) ? (
        <Badge data-testid="client-birthday-today">{t("femme.clients.birthday.today")}</Badge>
      ) : null}
    </span>
  );

  return (
    <>
      <Modal
        open
        onClose={requestClose}
        title={modalTitle}
        // HU-139: the window keeps one size whichever tab is open (the body scrolls inside it), so it does not
        // grow and shrink while the person moves between tabs.
        className="h-[min(46rem,calc(100dvh-2rem))] max-w-3xl"
        footer={
          tab === "data" ? (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={requestClose}
                disabled={saving}
                className="min-h-11"
                data-testid="client-edit-cancel"
              >
                {t("femme.clients.cancel")}
              </Button>
              <Button
                type="button"
                onClick={() => void saveClient()}
                disabled={saving || !client.active}
                className="min-h-11"
                data-testid="client-edit-save"
              >
                {saving ? t("femme.clients.saving") : t("femme.clients.save")}
              </Button>
            </>
          ) : null
        }
      >
        <div className="flex flex-col gap-5">
          <div data-tour="client-detail-header" className="flex flex-col gap-2">
            <div className="flex items-center justify-end gap-3">
              {guidedTourEnabled ? (
                // The floating «?» of the shell sits under the window's backdrop, so the window carries its own.
                <button
                  type="button"
                  onClick={startTour}
                  aria-label={t("femme.tour.helpButton.aria")}
                  title={t("femme.tour.helpButton.aria")}
                  data-testid="client-window-tour"
                  className="mr-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-3 text-sm font-semibold text-ink-2 hover:border-primary hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <span
                    aria-hidden
                    className="inline-flex size-5 items-center justify-center rounded-full bg-primary-lt text-xs font-extrabold text-primary"
                  >
                    ?
                  </span>
                  {t("femme.tour.helpButton.label")}
                </button>
              ) : null}
          <div data-tour="client-detail-status" className="flex shrink-0 items-center gap-2">
            <span className="text-sm font-bold text-ink-2" data-testid="client-active-label">
              {client.active ? t("femme.clients.activeLabel") : t("femme.clients.inactiveLabel")}
            </span>
            <Switch
              className="min-h-11 min-w-11 justify-center"
              checked={client.active}
              disabled={deactivating || reactivating}
              aria-label={t("femme.clients.activeSwitchAria", { name: client.fullName })}
              data-testid="client-active-switch"
              onChange={() => (client.active ? setDeactivateTarget(client) : void activateClient())}
            />
          </div>
            </div>
            <Text variant="muted" data-testid="client-header-facts" className="flex flex-wrap gap-x-4">
          <span>{t("femme.clients.visits", { count: client.visitCount })}</span>
          {summary?.lastVisitAt ? (
            <span>
              {t("femme.clients.lastVisit", { date: formatLongDate(summary.lastVisitAt, dateLocale) })}
            </span>
          ) : null}
        </Text>
        <div className="flex flex-wrap gap-2" data-testid="client-contact-actions">
          {client.phone && isMobileDevice() ? (
            <a
              href={`tel:${phoneDigits}`}
              aria-label={t("femme.clients.keyInfo.call", { phone: client.phone })}
              data-testid="client-call"
              className="inline-flex min-h-11 items-center rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-bg"
            >
              📞 {t("femme.clients.call")}
            </a>
          ) : null}
          {toWhatsAppPhone(client.phone) ? (
            <button
              type="button"
              data-testid="client-whatsapp"
              onClick={() => openWhatsApp(client.phone)}
              className="inline-flex min-h-11 items-center rounded-md border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-bg"
            >
              {t("femme.clients.whatsapp")}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="client-radiography-cta"
            onClick={() => setTab("radiography")}
            className="inline-flex min-h-11 items-center rounded-md bg-gradient-to-br from-[#F3A66B] to-[#E0783A] px-4 text-sm font-extrabold text-white hover:opacity-90"
          >
            ✦ {t("femme.clients.radiography.cta")}
          </button>
        </div>
          </div>

      <Tabs data-tour="client-detail-tabs" value={tab} onValueChange={setTab}>
        <div className="sticky -top-4 z-10 -mx-6 bg-surface px-6 py-2">
        <TabsList className={TAB_LIST_CLASS}>
          <TabsTrigger value="data" className={TAB_TRIGGER_CLASS}>
            {t("femme.clients.tabs.data")}
          </TabsTrigger>
          <TabsTrigger value="appointments" className={TAB_TRIGGER_CLASS}>
            {t("femme.clients.tabs.appointments")}
          </TabsTrigger>
          <TabsTrigger value="invoices" className={TAB_TRIGGER_CLASS}>
            {t("femme.clients.tabs.invoices")}
          </TabsTrigger>
          <TabsTrigger value="sheet" className={TAB_TRIGGER_CLASS}>
            {t("femme.clients.tabs.sheet")}
          </TabsTrigger>
          <TabsTrigger
            value="radiography"
            className={`${TAB_TRIGGER_CLASS} ${TAB_TRIGGER_ACCENT_CLASS}`}
            data-testid="client-tab-radiography"
          >
            ✦ {t("femme.clients.tabs.radiography")}
          </TabsTrigger>
        </TabsList>
        </div>

        <TabsContent value="appointments">
          <div className="flex flex-col gap-4">
            {apptsError ? (
              <Alert variant="destructive" title={t("femme.clients.errorTitle")}>
                {apptsError}
              </Alert>
            ) : null}
            {apptsLoading ? (
              <div className="flex items-center justify-center gap-2 py-6">
                <Spinner size="md" />
                <Text>{t("femme.clients.loading")}</Text>
              </div>
            ) : null}
            {apptsLoaded && !apptsError ? (
              <Card className="px-4 py-2" data-testid="client-appointments">
                {!nextAppointment && pastSorted.length === 0 ? (
                  <Text variant="muted" className="py-3" data-testid="client-appointments-empty">
                    {t("femme.clients.noAppointments")}
                  </Text>
                ) : (
                  <ul className="flex flex-col" role="list">
                    {nextAppointment ? (
                      <li
                        data-testid="client-next-appointment"
                        className="mb-1 grid min-h-11 grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-2.5 rounded-[10px] bg-primary-lt px-2.5 py-1.5"
                      >
                        <span className="whitespace-nowrap font-heading text-sm font-extrabold text-ink">
                          {formatShortDate(nextAppointment.startAt, dateLocale)}
                        </span>
                        <span className="truncate text-ink">
                          <b>{nextAppointment.serviceName}</b>
                          <small className="text-sm text-ink-3">
                            {" "}
                            · {formatTime(nextAppointment.startAt, dateLocale)} ·{" "}
                            {nextAppointment.professionalName}
                          </small>
                        </span>
                        <StatusBadge status={nextAppointment.status} />
                      </li>
                    ) : null}
                    {pastSorted.map((appt) => (
                      <li
                        key={appt.id}
                        data-testid="client-appointment-item"
                        className="grid min-h-11 grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-2.5 border-t border-line py-1.5 first:border-t-0"
                      >
                        <span className="whitespace-nowrap font-heading text-sm font-extrabold text-ink">
                          {formatShortDate(appt.startAt, dateLocale)}
                        </span>
                        <span className="truncate text-ink">
                          {appt.serviceName}
                          <small className="text-sm text-ink-3"> · {appt.professionalName}</small>
                        </span>
                        <StatusBadge status={appt.status} />
                      </li>
                    ))}
                  </ul>
                )}
                <ClientListPager
                  testId="client-appointments-pager"
                  page={pastPage}
                  pageSize={pastSize}
                  totalElements={pastTotal}
                  totalPages={pastTotalPages}
                  busy={loadingMore}
                  onPage={(p) => void goToPastPage(p)}
                  onPageSize={(sz) => void goToPastPage(0, sz)}
                />
              </Card>
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="invoices">
          <div className="flex flex-col gap-4">
            {invError ? (
              <Alert variant="destructive" title={t("femme.clients.errorTitle")}>
                {invError}
              </Alert>
            ) : null}
            {invLoading ? (
              <div className="flex items-center justify-center gap-2 py-6">
                <Spinner size="md" />
                <Text>{t("femme.clients.loading")}</Text>
              </div>
            ) : null}
            {invLoaded && !invError && (invoiceTotal > 0 || invoiceState !== "" || invoiceQuery !== "") ? (
              <div className="flex flex-col gap-3" data-testid="client-invoices-filters">
                <form
                  className="flex flex-wrap items-center gap-2"
                  role="search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void goToInvoicePage(0, { query: invoiceSearchText });
                  }}
                >
                  <Input
                    value={invoiceSearchText}
                    onChange={(e) => setInvoiceSearchText(e.target.value)}
                    placeholder={t("femme.clients.invoiceSearchPlaceholder")}
                    aria-label={t("femme.clients.invoiceSearchPlaceholder")}
                    data-testid="client-invoices-search"
                    className="min-w-0 flex-1 basis-56"
                  />
                  <Button type="submit" variant="secondary" className="min-h-11" data-testid="client-invoices-search-submit">
                    {t("femme.clients.invoiceSearchSubmit")}
                  </Button>
                </form>
                <div role="group" aria-label={t("femme.billing.history.filterStatus")} className="flex flex-wrap gap-2">
                  {(
                    [
                      ["", t("femme.billing.history.filterStatusAll")],
                      ["APPROVED", t("femme.billing.state.issued")],
                      ["VOIDED", t("femme.billing.history.statusVoided")],
                    ] as const
                  ).map(([value, label]) => {
                    const active = invoiceState === value;
                    return (
                      <button
                        key={value || "all"}
                        type="button"
                        aria-pressed={active}
                        data-testid={`client-invoices-state-${value || "all"}`}
                        onClick={() => void goToInvoicePage(0, { state: value })}
                        className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${
                          active ? "border-primary bg-primary-lt text-primary" : "border-line bg-surface text-ink hover:bg-bg"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {invLoaded && !invError ? (
              <Card className="px-4 py-2" data-testid="client-invoices">
                {invoices.length === 0 ? (
                  <Text variant="muted" className="py-3" data-testid="client-invoices-empty">
                    {invoiceState !== "" || invoiceQuery !== ""
                      ? t("femme.clients.noInvoicesMatch")
                      : t("femme.clients.noInvoices")}
                  </Text>
                ) : (
                  <ul className="flex flex-col" role="list">
                    {invoices.map((inv) => (
                      <li key={inv.id} className="border-t border-line first:border-t-0">
                        <button
                          type="button"
                          data-testid="client-invoice-item"
                          onClick={() => setSelectedInvoiceId(inv.id)}
                          aria-label={t("femme.clients.openInvoice", {
                            number: inv.invoiceNumberFormatted,
                          })}
                          className="grid min-h-11 w-full grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-2.5 py-1.5 text-left hover:bg-bg"
                        >
                          <span className="whitespace-nowrap font-heading text-sm font-extrabold text-ink">
                            {formatShortDate(inv.issuedAt, dateLocale)}
                          </span>
                          <span className="flex min-w-0 items-center gap-2 text-ink">
                            <span className="truncate">#{inv.invoiceNumberFormatted}</span>
                            <InvoiceStatePill invoice={inv} />
                          </span>
                          <b className="whitespace-nowrap font-heading text-ink">
                            Gs. {formatAmountDecimal(inv.total)}
                          </b>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <ClientListPager
                  testId="client-invoices-pager"
                  page={invoicePage}
                  pageSize={invoiceSize}
                  totalElements={invoiceTotal}
                  totalPages={invoiceTotalPages}
                  busy={loadingMore}
                  onPage={(p) => void goToInvoicePage(p)}
                  onPageSize={(sz) => void goToInvoicePage(0, { size: sz })}
                />
              </Card>
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="radiography">
          <ClientRadiography client={client} summaryState={summaryState} locale={dateLocale} />
        </TabsContent>

        {/* HU-68 AC5: technical sheet, saved independently of the basic data form. */}
        <TabsContent value="sheet">
          <Card className="p-4 sm:p-6">
            <Heading as="h2" className="mb-3 text-base">
              {t("femme.clients.technicalSheet.title")}
            </Heading>
            <ClientTechnicalSheetForm clientId={client.id} />
          </Card>
        </TabsContent>

        <TabsContent value="data">
          <div data-tour="client-detail-edit">
            <div ref={saveMessagesRef} tabIndex={-1} className="outline-none">
              {saveError ? (
                <Alert variant="destructive" title={t("femme.clients.errorTitle")} className="mb-4">
                  {saveError}
                </Alert>
              ) : null}
            </div>

            <div className="flex flex-col gap-4">
              <div data-testid="client-section-contact" className="flex flex-col gap-4">
                <div>
                  <Label htmlFor="detail-fullname">{t("femme.clients.fullName")}</Label>
                  <Input
                    id="detail-fullname"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    aria-invalid={fieldError?.fullName ? "true" : "false"}
                    aria-describedby={fieldError?.fullName ? "detail-fullname-err" : undefined}
                  />
                  <FieldValidationError id="detail-fullname-err">
                    {fieldError?.fullName}
                  </FieldValidationError>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <Label htmlFor="detail-phone">{t("femme.clients.phone")}</Label>
                    <Input
                      id="detail-phone"
                      inputMode="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(formatParaguayPhone(e.target.value));
                        setFieldError((prev) => (prev ? { ...prev, phone: undefined } : prev));
                      }}
                      onBlur={() => {
                        const trimmed = phone.trim();
                        if (trimmed && !isCompleteParaguayPhone(trimmed)) {
                          setFieldError((prev) => ({
                            ...(prev ?? {}),
                            phone: t("femme.clients.phoneInvalid"),
                          }));
                        }
                      }}
                      placeholder={t("femme.clients.phonePlaceholder")}
                      aria-invalid={fieldError?.phone ? "true" : "false"}
                      aria-describedby={fieldError?.phone ? "detail-phone-err" : undefined}
                    />
                    <FieldValidationError id="detail-phone-err">
                      {fieldError?.phone}
                    </FieldValidationError>
                  </div>

                  <div>
                    <Label htmlFor="detail-email">{t("femme.clients.email")}</Label>
                    <Input
                      id="detail-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setFieldError((prev) => (prev ? { ...prev, email: undefined } : prev));
                      }}
                      onBlur={() => {
                        const trimmed = email.trim();
                        if (trimmed && !isValidEmail(trimmed)) {
                          setFieldError((prev) => ({
                            ...(prev ?? {}),
                            email: t("femme.clients.emailInvalid"),
                          }));
                        }
                      }}
                      placeholder={t("femme.clients.emailPlaceholder")}
                      aria-invalid={fieldError?.email ? "true" : "false"}
                      aria-describedby={fieldError?.email ? "detail-email-err" : undefined}
                    />
                    <FieldValidationError id="detail-email-err">
                      {fieldError?.email}
                    </FieldValidationError>
                  </div>
                </div>

                {client ? (
                  <WhatsAppConsentSwitch
                    clientId={client.id}
                    savedPhone={client.phone}
                    phoneDirty={phone.trim() !== toLocalParaguayPhone(client.phone)}
                    active={client.active}
                    optIn={client.whatsappOptIn ?? false}
                    optInAt={client.whatsappOptInAt}
                    onChanged={(c) =>
                      setClient((prev) =>
                        prev
                          ? {
                              ...prev,
                              whatsappOptIn: c.whatsappOptIn,
                              whatsappOptInAt: c.whatsappOptInAt,
                            }
                          : prev,
                      )
                    }
                  />
                ) : null}

              </div>

              <div>
                <Disclosure
                  id="detail-fiscal-body"
                  testId="client-section-fiscal"
                  label={t("femme.clients.sections.fiscal")}
                  open={openSection === "fiscal"}
                  onToggle={() => setOpenSection(openSection === "fiscal" ? null : "fiscal")}
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <Label htmlFor="detail-identity-document-type">
                        {t("femme.clients.identityDocumentType")}
                      </Label>
                      <Select
                        id="detail-identity-document-type"
                        value={identityDocumentType}
                        onChange={(e) => setIdentityDocumentType(e.target.value)}
                      >
                        {IDENTITY_DOCUMENT_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {t(opt.labelKey)}
                          </option>
                        ))}
                      </Select>
                    </div>

                    {identityDocumentType === "RUC" && (
                      <div>
                        <Label htmlFor="detail-taxpayer-type">
                          {t("femme.clients.taxpayerType")}
                        </Label>
                        <Select
                          id="detail-taxpayer-type"
                          value={taxpayerType}
                          onChange={(e) => setTaxpayerType(e.target.value)}
                        >
                          <option value="PERSONA_FISICA">
                            {t("femme.clients.taxpayerTypePersonaFisica")}
                          </option>
                          <option value="PERSONA_JURIDICA">
                            {t("femme.clients.taxpayerTypePersonaJuridica")}
                          </option>
                        </Select>
                      </div>
                    )}

                    <div>
                      <Label htmlFor="detail-identity-document-number">
                        {t("femme.clients.identityDocumentNumber")}
                      </Label>
                      <Input
                        id="detail-identity-document-number"
                        value={identityDocumentNumber}
                        onChange={(e) => setIdentityDocumentNumber(e.target.value)}
                        placeholder={t("femme.clients.identityDocumentNumberPlaceholder")}
                        disabled={identityDocumentType === "INNOMINADO"}
                        aria-invalid={fieldError?.identityDocumentNumber ? "true" : "false"}
                        aria-describedby={
                          fieldError?.identityDocumentNumber
                            ? "detail-identity-document-number-err"
                            : undefined
                        }
                      />
                      {identityDocumentType === "RUC" && (
                        <Text variant="muted" className="mt-1 text-sm">
                          {t("femme.clients.rucHint")}
                        </Text>
                      )}
                      <FieldValidationError id="detail-identity-document-number-err">
                        {fieldError?.identityDocumentNumber}
                      </FieldValidationError>
                    </div>

                    {identityDocumentType !== "INNOMINADO" && (
                      <div className="md:col-span-2">
                        <Label htmlFor="detail-business-name">{t("femme.clients.businessName")}</Label>
                        <Input
                          id="detail-business-name"
                          value={businessName}
                          onChange={(e) => setBusinessName(e.target.value)}
                          placeholder={t("femme.clients.businessNamePlaceholder")}
                          aria-describedby="detail-business-name-hint"
                        />
                        <Text id="detail-business-name-hint" variant="muted" className="mt-1 text-sm">
                          {t("femme.clients.businessNameHint")}
                        </Text>
                      </div>
                    )}

                    <div className="md:col-span-2">
                      <Label htmlFor="detail-address">{t("femme.clients.address")}</Label>
                      <Input
                        id="detail-address"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder={t("femme.clients.addressPlaceholder")}
                      />
                    </div>

                    <div className="md:col-span-2">
                      <Label htmlFor="detail-locality">{t("femme.clients.locality")}</Label>
                      <LocalityCombobox
                        id="detail-locality"
                        value={locality}
                        onChange={setLocality}
                        onSearch={localitySearch.search}
                        options={localitySearch.options}
                        loading={localitySearch.loading}
                        placeholder={t("femme.clients.localityPlaceholder")}
                        noResultsLabel={t("femme.clients.localityNoResults")}
                      />
                      <Text variant="muted" className="mt-1 text-sm">
                        {t("femme.clients.localityHint")}
                      </Text>
                    </div>
                  </div>
                </Disclosure>

                <Disclosure
                  id="detail-profile-body"
                  testId="client-section-profile"
                  label={t("femme.clients.sections.profile")}
                  open={openSection === "profile"}
                  onToggle={() => setOpenSection(openSection === "profile" ? null : "profile")}
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <ClientProfileExtrasFields
                      idPrefix="detail"
                      alignColumns
                      value={extras}
                      onChange={setExtras}
                      birthdayError={fieldError?.birthday}
                      otherError={fieldError?.acquisitionOther}
                    />
                  </div>
                </Disclosure>
              </div>

            </div>
          </div>
        </TabsContent>
      </Tabs>
        </div>
      </Modal>

      {deactivateTarget ? (
        <ConfirmDialog
          open
          title={t("femme.clients.deactivateDialogTitle")}
          description={t("femme.clients.deactivateDialogDescription", {
            name: deactivateTarget.fullName,
          })}
          cancelLabel={t("femme.clients.cancel")}
          confirmLabel={t("femme.clients.deactivate")}
          onCancel={() => setDeactivateTarget(null)}
          onConfirm={() => void confirmDeactivate()}
        />
      ) : null}

      {discardOpen ? (
        <ConfirmDialog
          open
          title={t("femme.clients.discard.title")}
          description={t("femme.clients.discard.description", { name: client.fullName })}
          cancelLabel={t("femme.clients.discard.keep")}
          confirmLabel={t("femme.clients.discard.confirm")}
          confirmVariant="primary"
          onCancel={() => setDiscardOpen(false)}
          onConfirm={() => {
            setDiscardOpen(false);
            onClose();
          }}
        />
      ) : null}

      {selectedInvoiceId !== null && (
        <InvoiceDetailModal
          invoiceId={selectedInvoiceId}
          onClose={() => setSelectedInvoiceId(null)}
          allowVoid={false}
        />
      )}
    </>
  );
}
