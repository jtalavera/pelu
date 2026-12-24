import { useCallback, useEffect, useState } from "react";
import { useKeepScrollOnChange } from "../../hooks/useKeepScrollOnChange";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  Input,
  Label,
  Spinner,
  Switch,
  TabsContent,
  Tabs,
  TabsList,
  TabsTrigger,
  Text,
  Textarea,
} from "@design-system";
import {
  getBookingCatalog,
  getBookingSettings,
  updateBookingCatalog,
  updateBookingSettings,
  type BookingCatalog,
  type BookingSettings,
  type BookingSettingsChanges,
} from "../../api/bookingSettings";
import { translateApiError } from "../../api/parseApiErrorMessage";
import { ACTION_BUTTON } from "../../components/actionButtons";
import {
  BookingCatalogSection,
  catalogDraftKey,
  catalogDraftPayload,
  catalogToDraft,
  type CatalogDraft,
  type CatalogSection,
} from "../../components/BookingCatalogSection";
import { BookingRulesSection, type RulesSetter } from "../../components/BookingRulesSection";
import { BookingStatusCard, type BookingStatusTarget } from "../../components/BookingStatusCard";
import { BookingShareSection } from "../../components/BookingShareSection";
import { BookingWhatsAppSection, type WhatsAppForm } from "../../components/BookingWhatsAppSection";
import { FieldValidationError } from "../../components/FieldValidationError";
import { useFeatureFlag } from "../../hooks/useFeatureFlags";
import { bookingSettingsSteps } from "../../tour/steps/bookingSettings";
import { useTour } from "../../tour/useTour";

type Form = {
  welcomeMessage: string;
  showAddress: boolean;
  showPhone: boolean;
  minNoticeHours: string;
  horizonDays: string;
  stepMinutes: string;
  maxFutureAppointments: string;
  allowAnyProfessional: boolean;
  requireApproval: boolean;
  approvalExpiryHours: string;
  cancelDeadlineHours: string;
  cancelPolicyText: string;
  notifyEmail: string;
  wa: WhatsAppForm;
};

type Errors = Partial<Record<"minNotice" | "horizon" | "maxFuture" | "expiry" | "deadline" | "email", string>>;

type TabId = "catalog" | "rules" | "presentation" | "whatsapp" | "share";

/** The tab that holds each field, to open it when the field has an error. */
const ERROR_TAB: Record<keyof Errors, TabId | null> = {
  minNotice: "rules",
  horizon: "rules",
  maxFuture: "rules",
  expiry: "rules",
  deadline: "rules",
  email: "presentation",
};

/** Tabs look like an underline row, so they read as a level below the «Negocio / Timbrado / SIFEN» segments. */
const TAB_LIST_CLASS = "w-full justify-start gap-1 rounded-none border-b border-line bg-transparent p-0 sm:h-auto sm:justify-start";
const TAB_CLASS =
  "min-h-11 rounded-none border-b-[3px] border-transparent px-4 py-3 text-ink-2 hover:bg-transparent hover:text-primary sm:py-3 aria-selected:border-primary aria-selected:bg-transparent aria-selected:text-primary";
const CARD = "flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:p-5";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function toForm(s: BookingSettings): Form {
  return {
    welcomeMessage: s.welcomeMessage ?? "",
    showAddress: s.showAddress,
    showPhone: s.showPhone,
    minNoticeHours: String(s.minNoticeHours),
    horizonDays: String(s.horizonDays),
    stepMinutes: String(s.stepMinutes),
    maxFutureAppointments: String(s.maxFutureAppointments),
    allowAnyProfessional: s.allowAnyProfessional,
    requireApproval: s.requireApproval,
    approvalExpiryHours: String(s.approvalExpiryHours),
    cancelDeadlineHours: String(s.cancelDeadlineHours),
    cancelPolicyText: s.cancelPolicyText ?? "",
    notifyEmail: s.notifyEmail ?? "",
    wa: {
      bookingConfirmations: s.whatsapp.bookingConfirmations,
      reminders: s.whatsapp.reminders,
      replyButtons: s.whatsapp.replyButtons,
      showSalonPhone: s.whatsapp.showSalonPhone,
    },
  };
}

const isInt = (v: string, min: number, max: number) => /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;

/**
 * Configuración → Reservas online (RSV-02, administrator only, ONLINE_BOOKING flag): the salon's
 * public address and link, what can be booked and who does what, the rules, the approval, the
 * cancellation policy, how the page presents the salon, where the notices go and the WhatsApp
 * messages to its clients. Turning bookings on needs everything to be in place; the screen says what
 * is missing.
 */
export default function BookingSettingsPage() {
  const { t } = useTranslation();
  const guidedTourEnabled = useFeatureFlag("GUIDED_TOUR");
  useTour("booking-settings", bookingSettingsSteps, undefined, guidedTourEnabled);

  const [settings, setSettings] = useState<BookingSettings | null>(null);
  const [catalog, setCatalog] = useState<BookingCatalog | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [draft, setDraft] = useState<CatalogDraft | null>(null);
  const [tab, setTab] = useState<TabId>("catalog");
  const [catalogSection, setCatalogSection] = useState<CatalogSection>("services");
  // HU-132: the tabs have very different heights; when the page gets shorter the browser pulls the scroll back and the
  // tab the person just tapped jumps down. The hook keeps it where it was.
  const keepScroll = useKeepScrollOnChange([tab, catalogSection]);
  const [errors, setErrors] = useState<Errors>({});
  const [pageError, setPageError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([getBookingSettings(), getBookingCatalog()]);
      setSettings(s);
      setCatalog(c);
      setForm(toForm(s));
      setDraft(catalogToDraft(c));
      setPageError(null);
    } catch (e) {
      setPageError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Refreshes the server's view (readiness, link) without throwing away unsaved edits. */
  const refreshSettings = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([getBookingSettings(), getBookingCatalog()]);
      setSettings(s);
      setCatalog(c);
    } catch {
      /* the next action will show the error */
    }
  }, []);

  if (!settings || !catalog || !form || !draft) {
    return pageError ? (
      <Alert variant="destructive" role="alert">
        {pageError}
      </Alert>
    ) : (
      <div className="flex justify-center py-8" role="status">
        <Spinner />
      </div>
    );
  }

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setSaved(false);
    setForm((f) => (f ? { ...f, [key]: value } : f));
  };

  const changeDraft = (next: CatalogDraft) => {
    setSaved(false);
    setCatalogError(null);
    setDraft(next);
  };

  const formDirty = JSON.stringify(form) !== JSON.stringify(toForm(settings));
  const catalogDirty = catalogDraftKey(draft) !== catalogDraftKey(catalogToDraft(catalog));
  const dirty = formDirty || catalogDirty;

  function validate(f: Form): Errors {
    const e: Errors = {};
    if (!isInt(f.minNoticeHours, 0, 168)) e.minNotice = t("femme.booking.errors.minNotice");
    if (!isInt(f.horizonDays, 1, 365)) e.horizon = t("femme.booking.errors.horizon");
    if (!isInt(f.maxFutureAppointments, 1, 20)) e.maxFuture = t("femme.booking.errors.maxFuture");
    if (f.requireApproval && !isInt(f.approvalExpiryHours, 1, 72)) e.expiry = t("femme.booking.errors.expiry");
    if (!isInt(f.cancelDeadlineHours, 0, 168)) e.deadline = t("femme.booking.errors.deadline");
    if (f.notifyEmail.trim() !== "" && !EMAIL.test(f.notifyEmail.trim())) e.email = t("femme.booking.errors.email");
    return e;
  }

  /** One save for the whole screen: what is bookable first (readiness depends on it), then the rest. */
  async function saveAll(e: React.FormEvent) {
    e.preventDefault();
    if (!settings || !form || !catalog || !draft) return;
    const found = validate(form);
    setErrors(found);
    setFormError(null);
    setCatalogError(null);
    if (Object.keys(found).length > 0) {
      const firstTab = (Object.keys(found) as Array<keyof Errors>).map((k) => ERROR_TAB[k]).find((x) => x !== null);
      if (firstTab) setTab(firstTab);
      return;
    }
    setBusy(true);
    setSaved(false);
    try {
      if (catalogDirty) {
        try {
          await updateBookingCatalog(catalogDraftPayload(catalog, draft));
        } catch (err) {
          setCatalogError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
          setTab("catalog");
          return;
        }
        const fresh = await getBookingCatalog();
        setCatalog(fresh);
        setDraft(catalogToDraft(fresh));
      }
      const changes: BookingSettingsChanges = {
        welcomeMessage: form.welcomeMessage,
        showAddress: form.showAddress,
        showPhone: form.showPhone,
        minNoticeHours: Number(form.minNoticeHours),
        horizonDays: Number(form.horizonDays),
        stepMinutes: Number(form.stepMinutes),
        maxFutureAppointments: Number(form.maxFutureAppointments),
        allowAnyProfessional: form.allowAnyProfessional,
        requireApproval: form.requireApproval,
        cancelDeadlineHours: Number(form.cancelDeadlineHours),
        cancelPolicyText: form.cancelPolicyText,
        notifyEmail: form.notifyEmail.trim(),
      };
      if (form.requireApproval) changes.approvalExpiryHours = Number(form.approvalExpiryHours);
      if (settings.whatsapp.available && settings.whatsapp.platformConfigured) {
        changes.waBookingConfirmations = form.wa.bookingConfirmations;
        changes.waReminders = form.wa.reminders;
        changes.waReplyButtons = form.wa.replyButtons;
        changes.waShowSalonPhone = form.wa.showSalonPhone;
      }
      const next = await updateBookingSettings(changes);
      setSettings(next);
      setForm(toForm(next));
      setSaved(true);
    } catch (err) {
      setFormError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    if (!settings || !catalog) return;
    setForm(toForm(settings));
    setDraft(catalogToDraft(catalog));
    setErrors({});
    setFormError(null);
    setCatalogError(null);
    setSaved(false);
  }

  /** The status card's step buttons: open the tab (and inner section) where that step is solved. */
  function goTo(target: BookingStatusTarget) {
    if (target === "share") {
      setTab("share");
    } else {
      setTab("catalog");
      setCatalogSection(target);
    }
    window.setTimeout(() => {
      document.querySelector('[data-testid="booking-tabs-anchor"]')?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    }, 0);
  }

  async function setAccepting(on: boolean) {
    setBusy(true);
    setAcceptError(null);
    try {
      const next = await updateBookingSettings({ acceptingBookings: on });
      setSettings(next);
    } catch (err) {
      setAcceptError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
      await refreshSettings();
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!settings?.publicUrl) return;
    try {
      await navigator.clipboard.writeText(settings.publicUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      /* the link is visible and selectable anyway */
    }
  }

  const canToggle = settings.acceptingBookings || (settings.readiness.ready && settings.serverConfigured);
  /** «salon.example.com/r/» — what comes before the address in the link, shown next to it. */
  const linkPrefix =
    settings.publicUrl && settings.slug && settings.publicUrl.endsWith(settings.slug)
      ? settings.publicUrl.slice(0, settings.publicUrl.length - settings.slug.length).replace(/^https?:\/\//, "")
      : null;

  const tabs: Array<{ id: TabId; label: string; visible: boolean }> = [
    { id: "catalog", label: t("femme.booking.tabs.catalog"), visible: true },
    { id: "rules", label: t("femme.booking.tabs.rules"), visible: true },
    { id: "presentation", label: t("femme.booking.tabs.presentation"), visible: true },
    { id: "whatsapp", label: t("femme.booking.tabs.whatsapp"), visible: settings.whatsapp.available },
    { id: "share", label: t("femme.booking.tabs.share"), visible: Boolean(settings.publicUrl) },
  ];
  const tabsWithErrors = new Set<TabId>(
    (Object.keys(errors) as Array<keyof Errors>).map((k) => ERROR_TAB[k]).filter((x): x is TabId => x !== null),
  );
  if (catalogError) tabsWithErrors.add("catalog");

  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="booking-settings-page">
      <Text variant="muted">{t("femme.booking.lead")}</Text>

      {pageError ? (
        <Alert variant="destructive" role="alert">
          {pageError}
        </Alert>
      ) : null}

      <form onSubmit={saveAll} noValidate className="flex min-w-0 flex-col gap-6" data-testid="booking-form">
        {/* ── Summary: is the page open, what is missing, where is it ── */}
        <BookingStatusCard
          settings={settings}
          catalog={catalog}
          busy={busy}
          canToggle={canToggle}
          copied={copied}
          acceptError={acceptError}
          linkPrefix={linkPrefix}
          onToggle={(on) => void setAccepting(on)}
          onCopy={() => void copyLink()}
          onGo={goTo}
        />

        {/* ── One topic at a time ── */}
        <div data-testid="booking-tabs-anchor" className="-mt-4" aria-hidden />
        <div ref={keepScroll}>
        <Tabs value={tab} onValueChange={(v) => setTab(v as TabId)}>
          <TabsList className={TAB_LIST_CLASS} aria-label={t("femme.booking.tabs.aria")}>
            {tabs
              .filter((x) => x.visible)
              .map((x) => (
                <TabsTrigger key={x.id} value={x.id} className={TAB_CLASS} data-tour={`booking-tab-${x.id}`} data-testid={`booking-tab-${x.id}`}>
                  {x.label}
                  {tabsWithErrors.has(x.id) ? (
                    <>
                      <span className="ml-2 size-2 rounded-full bg-danger" aria-hidden />
                      <span className="sr-only">{t("femme.booking.tabs.hasErrors")}</span>
                    </>
                  ) : null}
                </TabsTrigger>
              ))}
          </TabsList>

          <TabsContent value="catalog">
            <BookingCatalogSection
              catalog={catalog}
              draft={draft}
              onChange={changeDraft}
              error={catalogError}
              section={catalogSection}
              onSectionChange={setCatalogSection}
            />
          </TabsContent>

          <TabsContent value="rules">
            <BookingRulesSection form={form} errors={errors} set={set as RulesSetter} />
          </TabsContent>

          <TabsContent value="presentation">
            <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start" data-testid="booking-presentation-section">
              <section className={CARD}>
                <h3 className="font-heading text-base font-extrabold text-ink">{t("femme.booking.presentation.pageTitle")}</h3>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="booking-welcome">{t("femme.booking.presentation.welcome")}</Label>
                  <Textarea id="booking-welcome" rows={3} maxLength={300} value={form.welcomeMessage} onChange={(e) => set("welcomeMessage", e.target.value)} />
                  <p className="text-sm text-ink-3">{t("femme.booking.presentation.welcomeCount", { count: form.welcomeMessage.length })}</p>
                </div>
                <div className="flex min-h-11 items-center justify-between gap-3 border-t border-line pt-3">
                  <Label htmlFor="booking-show-address">{t("femme.booking.presentation.showAddress")}</Label>
                  <Switch id="booking-show-address" checked={form.showAddress} onChange={(e) => set("showAddress", e.target.checked)} data-testid="booking-show-address" />
                </div>
                <div className="flex min-h-11 items-center justify-between gap-3 border-t border-line pt-3">
                  <Label htmlFor="booking-show-phone">{t("femme.booking.presentation.showPhone")}</Label>
                  <Switch id="booking-show-phone" checked={form.showPhone} onChange={(e) => set("showPhone", e.target.checked)} data-testid="booking-show-phone" />
                </div>
              </section>
              <section className={CARD}>
                <h3 className="font-heading text-base font-extrabold text-ink">{t("femme.booking.presentation.noticesTitle")}</h3>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="booking-email">{t("femme.booking.presentation.notifyEmail")}</Label>
                  <Input
                    id="booking-email"
                    type="email"
                    value={form.notifyEmail}
                    onChange={(e) => set("notifyEmail", e.target.value)}
                    placeholder={settings.defaultNotifyEmail ?? t("femme.booking.presentation.notifyEmailPlaceholder")}
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={errors.email ? "booking-email-error" : "booking-email-hint"}
                  />
                  <p id="booking-email-hint" className="text-sm text-ink-3">
                    {t("femme.booking.presentation.notifyEmailHint")}
                  </p>
                  {errors.email ? <FieldValidationError id="booking-email-error">{errors.email}</FieldValidationError> : null}
                </div>
              </section>
            </div>
          </TabsContent>

          {settings.whatsapp.available ? (
            <TabsContent value="whatsapp">
              <BookingWhatsAppSection info={settings.whatsapp} form={form.wa} onChange={(wa) => set("wa", wa)} />
            </TabsContent>
          ) : null}

          {settings.publicUrl ? (
            <TabsContent value="share">
              {/* RSV-10: share the link, QR and bookings by origin */}
              <BookingShareSection />
            </TabsContent>
          ) : null}
        </Tabs>
        </div>

        {formError ? (
          <Alert variant="destructive" role="alert" data-testid="booking-form-error">
            {formError}
          </Alert>
        ) : null}

        {/* ── One save for the whole screen, always within reach (on a phone, above the bottom bar) ── */}
        <div
          className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-t border-line bg-surface px-4 py-3 shadow-[0_-4px_12px_rgba(10,31,51,0.06)] sm:bottom-0"
          data-testid="booking-save-bar"
        >
          {saved && !dirty ? (
            <p role="status" className="flex items-center gap-2 text-sm font-semibold text-success" data-testid="booking-saved">
              {t("femme.booking.saved")}
            </p>
          ) : dirty ? (
            <p className="flex items-center gap-2 text-sm text-ink-2" data-testid="booking-unsaved">
              <span className="size-2 rounded-full bg-warning" aria-hidden />
              {t("femme.booking.saveBar.unsaved")}
            </p>
          ) : (
            <p className="text-sm text-ink-3">{t("femme.booking.saveBar.clean")}</p>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className={ACTION_BUTTON} disabled={!dirty || busy} onClick={discard} data-testid="booking-discard">
              {t("femme.booking.saveBar.discard")}
            </Button>
            <Button type="submit" className={ACTION_BUTTON} disabled={busy} data-testid="booking-save">
              {busy ? t("femme.booking.saving") : t("femme.booking.save")}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
