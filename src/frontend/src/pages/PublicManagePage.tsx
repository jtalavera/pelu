import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Alert, Button, Card, Heading, Spinner, Text, Textarea, ThemeToggle } from "@design-system";
import {
  PublicBookingError,
  cancelManaged,
  confirmManaged,
  fetchManageDay,
  fetchManageDays,
  fetchManageView,
  rescheduleManaged,
  tokenFromLink,
  type PublicBooked,
  type PublicDaySlots,
  type PublicManageView,
  type PublicSlot,
} from "../api/publicBooking";
import { translateApiError } from "../api/parseApiErrorMessage";
import { FieldValidationError } from "../components/FieldValidationError";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { addDaysYmd, formatDayLabel, minYmd } from "../lib/publicBookingDates";
import { formatParaguayDateTime } from "../lib/paraguayDateTime";

const WINDOW_DAYS = 14;
const REASON_MAX = 200;

type State =
  | { kind: "loading" }
  | { kind: "error" }
  /** The salon is not open: the one neutral page (RT-01). */
  | { kind: "unavailable" }
  /** A bad, old or finished link: always the same page, whatever the reason (RSV-06, criterio 8). */
  | { kind: "gone" }
  | { kind: "ready"; view: PublicManageView }
  | { kind: "cancelled"; done: PublicBooked }
  | { kind: "moved"; done: PublicBooked };

type Panel = "none" | "cancel" | "move";
type DayItem = { date: string; freeSlots: number };

/**
 * `/r/:slug/turno/:token` — the page of the signed link of a turno (RSV-06). The person who holds
 * the link can see ONLY that turno, cancel it (with an optional reason) or move it to another free
 * time of the same service and professional, until the salon's deadline. No login and no new
 * verification: the link is the credential, which is why a change kills the link it was made with
 * (a move brings a new one) and every bad link looks the same.
 */
export default function PublicManagePage() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage?.startsWith("es") ? "es" : "en";
  const navigate = useNavigate();
  const { slug = "", token = "" } = useParams<{ slug: string; token: string }>();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [panel, setPanel] = useState<Panel>("none");

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: "loading" });
    setPanel("none");
    fetchManageView(slug, token, controller.signal)
      .then((view) => setState(view.available ? { kind: "ready", view } : { kind: "unavailable" }))
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setState(err instanceof PublicBookingError && err.status === 404 ? { kind: "gone" } : { kind: "error" });
      });
    return () => controller.abort();
  }, [slug, token, attempt]);

  const name = state.kind === "ready" ? state.view.businessName : undefined;
  useEffect(() => {
    document.title = name ? name : t("femme.publicBooking.documentTitle");
  }, [name, t]);

  const dateLong = useCallback((ymd: string) => formatDayLabel(ymd, language, "long"), [language]);

  return (
    <main className="min-h-screen min-w-0 bg-page p-4">
      <div className="mx-auto flex w-full min-w-0 max-w-2xl flex-col gap-4">
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2" data-testid="public-booking-toolbar">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
        <Card className="w-full min-w-0 p-6" data-testid="public-manage-card">
          {state.kind === "loading" ? (
            <div className="flex flex-col items-center gap-3 py-6" role="status" aria-live="polite">
              <Spinner />
              <Text>{t("femme.publicBooking.loading")}</Text>
            </div>
          ) : null}

          {state.kind === "error" ? (
            <div className="flex flex-col gap-4">
              <Alert variant="destructive" role="alert">
                {t("femme.publicBooking.errorNetwork")}
              </Alert>
              <Button type="button" onClick={() => setAttempt((n) => n + 1)}>
                {t("femme.publicBooking.retry")}
              </Button>
            </div>
          ) : null}

          {state.kind === "unavailable" ? (
            <div className="flex flex-col gap-2" data-testid="public-booking-unavailable">
              <Heading as="h1" className="text-xl">
                {t("femme.publicBooking.unavailableTitle")}
              </Heading>
              <Text>{t("femme.publicBooking.unavailableBody")}</Text>
            </div>
          ) : null}

          {state.kind === "gone" ? (
            <div className="flex flex-col gap-2" data-testid="public-manage-gone">
              <Heading as="h1" className="text-xl">
                {t("femme.publicManage.goneTitle")}
              </Heading>
              <Text>{t("femme.publicManage.goneBody")}</Text>
              <Link className="text-sm font-semibold text-primary underline" to={`/r/${slug}`} data-testid="public-manage-book-again">
                {t("femme.publicManage.bookAgain")}
              </Link>
            </div>
          ) : null}

          {state.kind === "cancelled" ? (
            <div className="flex flex-col gap-3" data-testid="public-manage-cancelled">
              <Heading as="h1" className="text-xl">
                {t("femme.publicManage.cancelledTitle")}
              </Heading>
              <Text>
                {t("femme.publicManage.cancelledBody", {
                  service: state.done.serviceName,
                  date: dateLong(state.done.date ?? ""),
                  time: state.done.time,
                })}
              </Text>
              <Link className="text-sm font-semibold text-primary underline" to={`/r/${slug}`} data-testid="public-manage-book-again">
                {t("femme.publicManage.bookAgain")}
              </Link>
            </div>
          ) : null}

          {state.kind === "moved" ? (
            <MovedDone
              done={state.done}
              dateLong={dateLong}
              onSeeTurno={() => {
                const next = state.done.manageUrl ? tokenFromLink(state.done.manageUrl) : null;
                if (next) navigate(`/r/${slug}/turno/${next}`, { replace: true });
                else setAttempt((n) => n + 1);
              }}
            />
          ) : null}

          {state.kind === "ready" ? (
            <ReadyView
              slug={slug}
              token={token}
              view={state.view}
              panel={panel}
              setPanel={setPanel}
              dateLong={dateLong}
              onCancelled={(done) => setState({ kind: "cancelled", done })}
              onMoved={(done) => setState({ kind: "moved", done })}
              onGone={() => setState({ kind: "gone" })}
              onReload={() => setAttempt((n) => n + 1)}
              onConfirmed={(view) => setState({ kind: "ready", view })}
            />
          ) : null}
        </Card>
      </div>
    </main>
  );
}

function MovedDone({ done, dateLong, onSeeTurno }: { done: PublicBooked; dateLong: (ymd: string) => string; onSeeTurno: () => void }) {
  const { t } = useTranslation();
  const pending = done.status === "PENDING";
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="public-manage-moved">
      <Heading as="h1" className="text-xl" data-testid="public-manage-moved-title">
        {t("femme.publicManage.movedTitle")}
      </Heading>
      <div className="flex min-w-0 flex-col gap-1 rounded-card border border-primary bg-primary-lt p-4">
        <Text className="font-semibold text-ink" data-testid="public-manage-moved-status">
          {pending ? t("femme.publicBooking.checkout.statusPending") : t("femme.publicBooking.checkout.statusConfirmed")}
        </Text>
        <Text className="break-words font-semibold">{done.serviceName}</Text>
        <Text data-testid="public-manage-moved-when">
          {t("femme.publicBooking.summaryWhen", { date: dateLong(done.date ?? ""), time: done.time })}
        </Text>
      </div>
      {pending ? <Text>{t("femme.publicBooking.checkout.pendingNote")}</Text> : null}
      <Text>{t("femme.publicManage.movedLinkNote")}</Text>
      <Button type="button" className="self-start" onClick={onSeeTurno} data-testid="public-manage-see-turno">
        {t("femme.publicManage.seeTurno")}
      </Button>
    </div>
  );
}

type ReadyProps = {
  slug: string;
  token: string;
  view: PublicManageView;
  panel: Panel;
  setPanel: (p: Panel) => void;
  dateLong: (ymd: string) => string;
  onCancelled: (done: PublicBooked) => void;
  onMoved: (done: PublicBooked) => void;
  onGone: () => void;
  onReload: () => void;
  onConfirmed: (view: PublicManageView) => void;
};

function ReadyView({ slug, token, view, panel, setPanel, dateLong, onCancelled, onMoved, onGone, onReload, onConfirmed }: ReadyProps) {
  const { t, i18n } = useTranslation();
  const pending = view.status === "PENDING";
  // HU-104: a turno the SALON booked waits for the person's «voy» (not for the salon's approval).
  const awaitingClient = pending && view.canConfirm === true;
  const deadline = view.deadline ? formatParaguayDateTime(view.deadline, i18n.resolvedLanguage ?? "es") : "";

  return (
    <div className="flex min-w-0 flex-col gap-5" data-testid="public-manage-ready">
      <header className="flex min-w-0 flex-col gap-1">
        <Text variant="muted" className="break-words" data-testid="public-manage-salon">
          {view.businessName}
        </Text>
        <Heading as="h1" className="text-2xl">
          {t("femme.publicManage.title")}
        </Heading>
      </header>

      <div className="flex min-w-0 flex-col gap-1 rounded-card border border-primary bg-primary-lt p-4" data-testid="public-manage-summary">
        <Text className="font-semibold text-ink" data-testid="public-manage-status">
          {awaitingClient
            ? t("femme.publicManage.statusAwaitingYou")
            : pending
              ? t("femme.publicBooking.checkout.statusPending")
              : t("femme.publicBooking.checkout.statusConfirmed")}
        </Text>
        <Text className="break-words font-semibold">{view.serviceName}</Text>
        <Text data-testid="public-manage-when">
          {t("femme.publicBooking.summaryWhen", { date: dateLong(view.date ?? ""), time: view.time })}
        </Text>
        <Text>{t("femme.publicBooking.summaryProfessional", { name: view.professionalName })}</Text>
        {view.address ? (
          <Text className="break-words" data-testid="public-manage-address">
            {t("femme.publicBooking.address", { address: view.address })}
          </Text>
        ) : null}
      </div>
      {pending && !awaitingClient ? <Text>{t("femme.publicBooking.checkout.pendingNote")}</Text> : null}

      {awaitingClient ? (
        <ConfirmCard slug={slug} token={token} onConfirmed={onConfirmed} onGone={onGone} />
      ) : view.confirmedByClient ? (
        <Alert variant="success" data-testid="public-manage-confirmed">
          {t("femme.publicManage.confirmedNote")}
        </Alert>
      ) : null}

      {view.cancelPolicyText ? (
        <div className="flex min-w-0 flex-col gap-1 rounded-card border border-line bg-page p-3" data-testid="public-manage-policy">
          <Text className="text-xs font-semibold uppercase tracking-wide text-ink-3">
            {t("femme.publicBooking.checkout.cancelPolicyTitle")}
          </Text>
          <Text className="whitespace-pre-line break-words">{view.cancelPolicyText}</Text>
        </div>
      ) : null}

      {view.canCancel ? (
        <Text data-testid="public-manage-deadline">{t("femme.publicManage.deadline", { when: deadline })}</Text>
      ) : (
        <Alert variant="warning" data-testid="public-manage-late">
          <span className="block font-semibold">{t("femme.publicManage.lateTitle")}</span>
          <span className="block">{t("femme.publicManage.lateBody", { when: deadline })}</span>
          {view.phone ? (
            <span className="block" data-testid="public-manage-late-phone">
              {t("femme.publicBooking.callSalon", { phone: view.phone })}
            </span>
          ) : null}
        </Alert>
      )}

      {view.canCancel && panel === "none" ? (
        <div className="flex min-w-0 flex-wrap gap-2">
          {view.canReschedule ? (
            <Button type="button" onClick={() => setPanel("move")} data-testid="public-manage-move">
              {t("femme.publicManage.move")}
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={() => setPanel("cancel")} data-testid="public-manage-cancel">
            {t("femme.publicManage.cancel")}
          </Button>
        </div>
      ) : null}
      {view.canCancel && !view.canReschedule && panel === "none" ? (
        <Text variant="muted" className="text-xs" data-testid="public-manage-no-move">
          {t("femme.publicManage.noMove")}
        </Text>
      ) : null}

      {panel === "cancel" ? (
        <CancelPanel slug={slug} token={token} onBack={() => setPanel("none")} onCancelled={onCancelled} onGone={onGone} />
      ) : null}
      {panel === "move" ? (
        <MovePanel
          slug={slug}
          token={token}
          view={view}
          dateLong={dateLong}
          onBack={() => setPanel("none")}
          onMoved={onMoved}
          onGone={onGone}
          onReload={onReload}
        />
      ) : null}
    </div>
  );
}

/** HU-104: the one-click «Confirmo mi turno» of the reminder email (and the WhatsApp «Ver mi turno» link). */
function ConfirmCard({
  slug,
  token,
  onConfirmed,
  onGone,
}: {
  slug: string;
  token: string;
  onConfirmed: (view: PublicManageView) => void;
  onGone: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const next = await confirmManaged(slug, token);
      if (next.available) onConfirmed(next);
      else onGone();
    } catch (err) {
      if (err instanceof PublicBookingError && err.status === 404) onGone();
      else setError(translateApiError(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-3 rounded-card border border-primary p-4"
      aria-labelledby="pm-confirm"
      data-testid="public-manage-confirm-card"
    >
      <Heading as="h2" id="pm-confirm" className="text-lg">
        {t("femme.publicManage.confirmTitle")}
      </Heading>
      <Text>{t("femme.publicManage.confirmAsk")}</Text>
      {error ? (
        <Alert variant="destructive" role="alert" data-testid="public-manage-confirm-error">
          {error}
        </Alert>
      ) : null}
      <Button type="button" className="self-start" loading={busy} onClick={() => void confirm()} data-testid="public-manage-confirm">
        {t("femme.publicManage.confirmAction")}
      </Button>
    </section>
  );
}

function CancelPanel({
  slug,
  token,
  onBack,
  onCancelled,
  onGone,
}: {
  slug: string;
  token: string;
  onBack: () => void;
  onCancelled: (done: PublicBooked) => void;
  onGone: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooLong = reason.length > REASON_MAX;

  async function confirm() {
    if (tooLong) return;
    setBusy(true);
    setError(null);
    try {
      onCancelled(await cancelManaged(slug, token, reason.trim() || null));
    } catch (err) {
      if (err instanceof PublicBookingError && err.status === 404) onGone();
      else setError(translateApiError(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-card border border-line p-4" aria-labelledby="pm-cancel" data-testid="public-manage-cancel-panel">
      <Heading as="h2" id="pm-cancel" className="text-lg">
        {t("femme.publicManage.cancelTitle")}
      </Heading>
      <Text>{t("femme.publicManage.cancelAsk")}</Text>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="pm-reason" className="text-sm font-medium text-ink-2">
          {t("femme.publicManage.reason")}
        </label>
        <Textarea
          id="pm-reason"
          rows={3}
          value={reason}
          invalid={tooLong}
          aria-describedby="pm-reason-count"
          onChange={(e) => setReason(e.target.value)}
          data-testid="public-manage-reason"
        />
        <Text id="pm-reason-count" variant="muted" className="text-xs">
          {t("femme.publicBooking.checkout.noteCount", { count: reason.length, max: REASON_MAX })}
        </Text>
        {tooLong ? <FieldValidationError>{t("femme.publicManage.reasonTooLong", { max: REASON_MAX })}</FieldValidationError> : null}
      </div>
      {error ? (
        <Alert variant="destructive" role="alert" data-testid="public-manage-error">
          {error}
        </Alert>
      ) : null}
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button type="button" variant="danger" loading={busy} disabled={tooLong} onClick={() => void confirm()} data-testid="public-manage-confirm-cancel">
          {t("femme.publicManage.confirmCancel")}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onBack} data-testid="public-manage-keep">
          {t("femme.publicManage.keep")}
        </Button>
      </div>
    </section>
  );
}

function MovePanel({
  slug,
  token,
  view,
  dateLong,
  onBack,
  onMoved,
  onGone,
  onReload,
}: {
  slug: string;
  token: string;
  view: PublicManageView;
  dateLong: (ymd: string) => string;
  onBack: () => void;
  onMoved: (done: PublicBooked) => void;
  onGone: () => void;
  onReload: () => void;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage?.startsWith("es") ? "es" : "en";
  const today = view.today ?? "";
  const lastDate = today ? addDaysYmd(today, view.horizonDays ?? 30) : "";

  const [days, setDays] = useState<DayItem[]>([]);
  const [daysState, setDaysState] = useState<"loading" | "error" | "ready">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  const [day, setDay] = useState<PublicDaySlots | null>(null);
  const [dayState, setDayState] = useState<"idle" | "loading" | "error" | "ready">("idle");
  const [slot, setSlot] = useState<PublicSlot | null>(null);
  const [alternatives, setAlternatives] = useState<PublicSlot[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastLoaded = days.length > 0 ? days[days.length - 1].date : null;

  useEffect(() => {
    if (!today) return;
    const controller = new AbortController();
    setDaysState("loading");
    fetchManageDays(slug, token, { from: today, to: minYmd(addDaysYmd(today, WINDOW_DAYS - 1), lastDate) }, controller.signal)
      .then((r) => {
        setDays(r.days ?? []);
        setDaysState("ready");
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        if (err instanceof PublicBookingError && err.status === 404) onGone();
        else if (err instanceof PublicBookingError && err.status === 409) onReload(); // the deadline passed meanwhile
        else setDaysState("error");
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, token, today]);

  useEffect(() => {
    if (date === null) {
      setDay(null);
      setDayState("idle");
      return;
    }
    const controller = new AbortController();
    setDayState("loading");
    fetchManageDay(slug, token, date, controller.signal)
      .then((r) => {
        setDay(r);
        setDayState("ready");
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setDayState("error");
      });
    return () => controller.abort();
  }, [slug, token, date]);

  async function loadMore() {
    if (lastLoaded === null) return;
    const from = addDaysYmd(lastLoaded, 1);
    setLoadingMore(true);
    try {
      const r = await fetchManageDays(slug, token, { from, to: minYmd(addDaysYmd(from, WINDOW_DAYS - 1), lastDate) });
      setDays((prev) => [...prev, ...(r.days ?? [])]);
    } catch {
      setDaysState("error");
    } finally {
      setLoadingMore(false);
    }
  }

  async function confirm(at: PublicSlot) {
    setBusy(true);
    setError(null);
    setAlternatives([]);
    try {
      onMoved(await rescheduleManaged(slug, token, at.startAt));
    } catch (err) {
      if (err instanceof PublicBookingError && err.code === "SLOT_NO_LONGER_AVAILABLE") setAlternatives(err.alternatives);
      else if (err instanceof PublicBookingError && err.status === 404) onGone();
      else setError(translateApiError(err, t));
    } finally {
      setBusy(false);
    }
  }

  const canLoadMore = lastLoaded !== null && lastLoaded < lastDate;
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-card border border-line p-4" aria-labelledby="pm-move" data-testid="public-manage-move-panel">
      <Heading as="h2" id="pm-move" className="text-lg">
        {t("femme.publicManage.moveTitle")}
      </Heading>
      <Text>{t("femme.publicManage.moveHint", { service: view.serviceName, professional: view.professionalName })}</Text>

      {daysState === "loading" ? (
        <div role="status" aria-live="polite" className="flex items-center gap-2">
          <Spinner />
          <Text>{t("femme.publicBooking.loading")}</Text>
        </div>
      ) : null}
      {daysState === "error" ? (
        <Alert variant="destructive" role="alert">
          {t("femme.publicBooking.errorAvailability")}
        </Alert>
      ) : null}
      {daysState === "ready" && !days.some((d) => d.freeSlots > 0) ? (
        <Text data-testid="public-manage-no-availability">{t("femme.publicBooking.noAvailabilityAtAll")}</Text>
      ) : null}

      {days.length > 0 ? (
        <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
          {days.map((d) => (
            <button
              key={d.date}
              type="button"
              disabled={d.freeSlots === 0}
              aria-pressed={d.date === date}
              data-testid={`public-manage-day-${d.date}`}
              className={`flex min-h-11 w-full min-w-0 flex-col rounded-card border px-3 py-2 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 ${
                d.date === date ? "border-primary bg-primary-lt font-semibold text-primary" : "border-line bg-surface text-ink hover:bg-primary-lt"
              }`}
              onClick={() => {
                setDate(d.date);
                setSlot(null);
                setAlternatives([]);
              }}
            >
              <span className="font-semibold capitalize">{formatDayLabel(d.date, language)}</span>
              <span className="text-xs font-normal text-ink-2">
                {d.freeSlots === 0 ? t("femme.publicBooking.noSlotsShort") : t("femme.publicBooking.slotsCount", { count: d.freeSlots })}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {canLoadMore && daysState === "ready" ? (
        <Button type="button" variant="outline" className="self-start" loading={loadingMore} onClick={() => void loadMore()} data-testid="public-manage-more-days">
          {t("femme.publicBooking.moreDays")}
        </Button>
      ) : null}

      {date !== null ? (
        <div className="flex min-w-0 flex-col gap-2">
          <Heading as="h3" className="text-base">
            {t("femme.publicBooking.timeTitle", { date: dateLong(date) })}
          </Heading>
          {dayState === "loading" ? (
            <div role="status" aria-live="polite" className="flex items-center gap-2">
              <Spinner />
              <Text>{t("femme.publicBooking.loading")}</Text>
            </div>
          ) : null}
          {dayState === "error" ? (
            <Alert variant="destructive" role="alert">
              {t("femme.publicBooking.errorAvailability")}
            </Alert>
          ) : null}
          {dayState === "ready" && (day?.slots ?? []).length === 0 ? (
            <Text data-testid="public-manage-no-slots">{t("femme.publicBooking.noSlotsDay")}</Text>
          ) : null}
          {dayState === "ready" && (day?.slots ?? []).length > 0 ? (
            <div className="grid min-w-0 grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {(day?.slots ?? []).map((s) => {
                const selected = slot?.startAt === s.startAt;
                return (
                  <button
                    key={s.startAt}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`public-manage-slot-${s.time}`}
                    className={`min-h-11 w-full min-w-0 rounded-card border px-3 py-2 text-center text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      selected ? "border-primary bg-primary-lt font-semibold text-primary" : "border-line bg-surface text-ink hover:bg-primary-lt"
                    }`}
                    onClick={() => setSlot(s)}
                  >
                    {s.time}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {alternatives.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-2" role="alert" data-testid="public-manage-slot-lost">
          <Text className="font-semibold text-ink">{t("femme.publicBooking.checkout.lostTitle")}</Text>
          <Text>{t("femme.publicBooking.checkout.lostBodyMove")}</Text>
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
            {alternatives.map((alt, i) => (
              <Button key={alt.startAt} type="button" variant="secondary" loading={busy} data-testid={`public-manage-alternative-${i}`} onClick={() => void confirm(alt)}>
                {t("femme.publicBooking.checkout.alternative", { date: formatDayLabel(alt.date, language), time: alt.time })}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {error ? (
        <Alert variant="destructive" role="alert" data-testid="public-manage-error">
          {error}
        </Alert>
      ) : null}

      <div className="flex min-w-0 flex-wrap gap-2">
        <Button type="button" disabled={slot === null} loading={busy} onClick={() => slot && void confirm(slot)} data-testid="public-manage-confirm-move">
          {slot ? t("femme.publicManage.confirmMoveTo", { date: dateLong(slot.date), time: slot.time }) : t("femme.publicManage.confirmMove")}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onBack} data-testid="public-manage-keep">
          {t("femme.publicManage.keep")}
        </Button>
      </div>
    </section>
  );
}
