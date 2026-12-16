import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Avatar, Button, Heading, Spinner, Text, cn } from "@design-system";
import {
  fetchPublicDay,
  fetchPublicDays,
  publicImageUrl,
  type PublicBookingInfo,
  type PublicDaySlots,
  type PublicService,
  type PublicSlot,
} from "../api/publicBooking";
import { formatGuaraniesGs } from "../lib/formatMoney";
import { addDaysYmd, formatDayLabel, minYmd } from "../lib/publicBookingDates";
import { PublicBookingImage } from "./PublicBookingImage";
import { PublicBookingCheckout } from "./PublicBookingCheckout";

/** How many days one availability call asks for (the API allows at most 14). */
const WINDOW_DAYS = 14;
const ANY = "any" as const;

type DayItem = { date: string; freeSlots: number };

const choiceClass = (selected: boolean) =>
  cn(
    "min-h-11 w-full min-w-0 rounded-card border px-3 py-2 text-left text-sm transition-colors",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
    selected
      ? "border-primary bg-primary-lt font-semibold text-primary"
      : "border-line bg-surface text-ink hover:bg-primary-lt",
  );

/**
 * RSV-03/04: the choices of the public booking page — service, professional («Cualquiera» when the
 * salon allows it), day and time. It only SHOWS real free times; confirming the booking arrives with
 * A4. Times are the salon's local clock (RT-06), exactly as the API returns them.
 */
export function PublicBookingPicker({ slug, info }: { slug: string; info: PublicBookingInfo }) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage?.startsWith("es") ? "es" : "en";
  const today = info.today ?? "";
  const lastDate = today ? addDaysYmd(today, info.horizonDays ?? 30) : "";
  const categories = info.categories ?? [];

  const [serviceId, setServiceId] = useState<number | null>(null);
  const [choice, setChoice] = useState<number | typeof ANY | null>(null);
  const [days, setDays] = useState<DayItem[]>([]);
  const [earliest, setEarliest] = useState<PublicSlot | null>(null);
  const [daysState, setDaysState] = useState<"idle" | "loading" | "error" | "ready">("idle");
  const [loadingMore, setLoadingMore] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  const [day, setDay] = useState<PublicDaySlots | null>(null);
  const [dayState, setDayState] = useState<"idle" | "loading" | "error" | "ready">("idle");
  const [slot, setSlot] = useState<PublicSlot | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [restartKey, setRestartKey] = useState(0);

  const service: PublicService | null = useMemo(
    () => categories.flatMap((c) => c.services).find((s) => s.id === serviceId) ?? null,
    [categories, serviceId],
  );
  const professionalId = choice === ANY ? null : choice;
  const ready = service !== null && choice !== null;
  const lastLoaded = days.length > 0 ? days[days.length - 1].date : null;

  function pickService(s: PublicService) {
    setServiceId(s.id);
    // With a single professional and no «Cualquiera» there is nothing to choose.
    setChoice(s.professionals.length === 1 && !info.anyProfessionalAllowed ? s.professionals[0].id : null);
    setDate(null);
    setSlot(null);
    setDays([]);
    setEarliest(null);
    setDaysState("idle");
  }

  function pickProfessional(c: number | typeof ANY) {
    setChoice(c);
    setDate(null);
    setSlot(null);
  }

  // Days of the first window (and the earliest free time) whenever the service or professional changes.
  useEffect(() => {
    if (!ready || service === null) return;
    const controller = new AbortController();
    setDaysState("loading");
    setDays([]);
    setEarliest(null);
    fetchPublicDays(
      slug,
      { serviceId: service.id, professionalId, from: today, to: minYmd(addDaysYmd(today, WINDOW_DAYS - 1), lastDate) },
      controller.signal,
    )
      .then((r) => {
        setDays(r.days ?? []);
        setEarliest(r.earliest ?? null);
        setDaysState("ready");
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setDaysState("error");
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, service?.id, professionalId, ready]);

  // Times of the chosen day.
  useEffect(() => {
    if (!ready || service === null || date === null) {
      setDay(null);
      setDayState("idle");
      return;
    }
    const controller = new AbortController();
    setDayState("loading");
    fetchPublicDay(slug, { serviceId: service.id, professionalId, date }, controller.signal)
      .then((r) => {
        setDay(r);
        setDayState("ready");
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setDayState("error");
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, service?.id, professionalId, ready, date]);

  async function loadMoreDays() {
    if (service === null || lastLoaded === null) return;
    const from = addDaysYmd(lastLoaded, 1);
    setLoadingMore(true);
    try {
      const r = await fetchPublicDays(slug, {
        serviceId: service.id,
        professionalId,
        from,
        to: minYmd(addDaysYmd(from, WINDOW_DAYS - 1), lastDate),
      });
      setDays((prev) => [...prev, ...(r.days ?? [])]);
    } catch {
      setDaysState("error");
    } finally {
      setLoadingMore(false);
    }
  }

  function goTo(s: PublicSlot) {
    setDate(s.date);
    setSlot(s);
  }

  const anySlotAtAll = days.some((d) => d.freeSlots > 0) || earliest !== null;
  const canLoadMore = lastLoaded !== null && lastLoaded < lastDate;

  function restart() {
    setServiceId(null);
    setChoice(null);
    setDate(null);
    setSlot(null);
    setDays([]);
    setEarliest(null);
    setDaysState("idle");
    setCheckingOut(false);
    setRestartKey((k) => k + 1);
  }

  if (checkingOut && slot !== null && service !== null) {
    return (
      <PublicBookingCheckout
        key={restartKey}
        slug={slug}
        info={info}
        service={service}
        slot={slot}
        professionalId={professionalId}
        onChangeSlot={(s) => {
          setSlot(s);
          setDate(s.date);
        }}
        onBack={() => setCheckingOut(false)}
        onRestart={restart}
      />
    );
  }

  if (categories.length === 0) {
    return (
      <Alert variant="info" data-testid="public-booking-no-services">
        {t("femme.publicBooking.noServices")}
      </Alert>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="public-booking-picker">
      {/* 1 · service */}
      <section className="flex flex-col gap-3" aria-labelledby="pb-services">
        <Heading as="h2" id="pb-services" className="text-lg">
          {t("femme.publicBooking.servicesTitle")}
        </Heading>
        {categories.map((c) => (
          <div key={c.name} className="flex min-w-0 flex-col gap-2" data-testid="public-booking-category">
            {c.name ? (
              <Text variant="muted" className="text-xs font-semibold uppercase tracking-wide">
                {c.name}
              </Text>
            ) : null}
            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
              {c.services.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={choiceClass(s.id === serviceId)}
                  aria-pressed={s.id === serviceId}
                  data-testid={`public-booking-service-${s.id}`}
                  onClick={() => pickService(s)}
                >
                  <span className="block break-words">{s.name}</span>
                  {s.durationMinutes != null || s.price != null ? (
                    <span className="block text-xs font-normal text-ink-2" data-testid={`public-booking-service-meta-${s.id}`}>
                      {[
                        s.durationMinutes != null ? t("femme.publicBooking.durationMinutes", { count: s.durationMinutes }) : null,
                        s.price != null ? formatGuaraniesGs(s.price) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>

      {/* 2 · professional */}
      {service !== null ? (
        <section className="flex flex-col gap-3" aria-labelledby="pb-professionals">
          <Heading as="h2" id="pb-professionals" className="text-lg">
            {t("femme.publicBooking.professionalTitle")}
          </Heading>
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            {info.anyProfessionalAllowed ? (
              <button
                type="button"
                className={choiceClass(choice === ANY)}
                aria-pressed={choice === ANY}
                data-testid="public-booking-professional-any"
                onClick={() => pickProfessional(ANY)}
              >
                <span className="block font-semibold">{t("femme.publicBooking.anyProfessional")}</span>
                <span className="block text-xs font-normal text-ink-2">
                  {t("femme.publicBooking.anyProfessionalHint")}
                </span>
              </button>
            ) : null}
            {service.professionals.map((p) => (
              <button
                key={p.id}
                type="button"
                className={choiceClass(choice === p.id)}
                aria-pressed={choice === p.id}
                data-testid={`public-booking-professional-${p.id}`}
                onClick={() => pickProfessional(p.id)}
              >
                <span className="flex min-w-0 items-center gap-3">
                  {p.hasPhoto ? (
                    <PublicBookingImage
                      src={publicImageUrl(slug, `professionals/${p.id}/photo`)}
                      alt={t("femme.publicBooking.photoAlt", { name: p.name })}
                      className="size-10 rounded-full"
                      testId={`public-booking-professional-photo-${p.id}`}
                      fallback={<Avatar alt={p.name} size="md" />}
                    />
                  ) : (
                    <Avatar alt={p.name} size="md" />
                  )}
                  <span className="min-w-0 break-words">{p.name}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* 3 · day */}
      {ready ? (
        <section className="flex flex-col gap-3" aria-labelledby="pb-days">
          <Heading as="h2" id="pb-days" className="text-lg">
            {t("femme.publicBooking.dayTitle")}
          </Heading>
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
          {daysState === "ready" && !anySlotAtAll ? (
            <div className="flex flex-col gap-1" data-testid="public-booking-no-availability">
              <Text>{t("femme.publicBooking.noAvailabilityAtAll")}</Text>
              {info.phone ? (
                <Text variant="muted">{t("femme.publicBooking.callSalon", { phone: info.phone })}</Text>
              ) : null}
            </div>
          ) : null}
          {daysState === "ready" && earliest ? (
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              data-testid="public-booking-earliest"
              onClick={() => goTo(earliest)}
            >
              {t("femme.publicBooking.earliest")}
            </Button>
          ) : null}
          {days.length > 0 ? (
            <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {days.map((d) => (
                <button
                  key={d.date}
                  type="button"
                  disabled={d.freeSlots === 0}
                  className={cn(choiceClass(d.date === date), "flex flex-col disabled:cursor-not-allowed disabled:opacity-50")}
                  aria-pressed={d.date === date}
                  data-testid={`public-booking-day-${d.date}`}
                  onClick={() => {
                    setDate(d.date);
                    setSlot(null);
                  }}
                >
                  <span className="font-semibold capitalize">{formatDayLabel(d.date, language)}</span>
                  <span className="text-xs font-normal text-ink-2">
                    {d.freeSlots === 0
                      ? t("femme.publicBooking.noSlotsShort")
                      : t("femme.publicBooking.slotsCount", { count: d.freeSlots })}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
          {canLoadMore && daysState === "ready" ? (
            <Button
              type="button"
              variant="outline"
              className="self-start"
              loading={loadingMore}
              data-testid="public-booking-more-days"
              onClick={() => void loadMoreDays()}
            >
              {t("femme.publicBooking.moreDays")}
            </Button>
          ) : null}
        </section>
      ) : null}

      {/* 4 · time */}
      {ready && date !== null ? (
        <section className="flex flex-col gap-3" aria-labelledby="pb-times">
          <Heading as="h2" id="pb-times" className="text-lg">
            {t("femme.publicBooking.timeTitle", { date: formatDayLabel(date, language, "long") })}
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
            <div className="flex flex-col gap-2" data-testid="public-booking-no-slots">
              <Text>{t("femme.publicBooking.noSlotsDay")}</Text>
              {info.phone ? (
                <Text variant="muted" data-testid="public-booking-phone-hint">
                  {t("femme.publicBooking.callSalon", { phone: info.phone })}
                </Text>
              ) : null}
              {day?.nextWithSlots ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="self-start"
                  data-testid="public-booking-next-day"
                  onClick={() => goTo(day.nextWithSlots as PublicSlot)}
                >
                  {t("femme.publicBooking.nextDay", {
                    date: formatDayLabel((day.nextWithSlots as PublicSlot).date, language, "long"),
                  })}
                </Button>
              ) : null}
            </div>
          ) : null}
          {dayState === "ready" && (day?.slots ?? []).length > 0 ? (
            <div className="grid min-w-0 grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {(day?.slots ?? []).map((s) => {
                const selected = slot?.startAt === s.startAt && slot.professionalId === s.professionalId;
                return (
                  <button
                    key={`${s.startAt}-${s.professionalId}`}
                    type="button"
                    className={cn(choiceClass(selected), "text-center")}
                    aria-pressed={selected}
                    data-testid={`public-booking-slot-${s.time}`}
                    onClick={() => setSlot(s)}
                  >
                    {s.time}
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* the choice so far */}
      {ready && slot !== null && service !== null ? (
        <section
          className="flex min-w-0 flex-col gap-1 rounded-card border border-primary bg-primary-lt p-4"
          aria-labelledby="pb-summary"
          data-testid="public-booking-summary"
        >
          <Heading as="h2" id="pb-summary" className="text-lg">
            {t("femme.publicBooking.summaryTitle")}
          </Heading>
          <Text className="break-words font-semibold">{service.name}</Text>
          <Text data-testid="public-booking-summary-when">
            {t("femme.publicBooking.summaryWhen", {
              date: formatDayLabel(slot.date, language, "long"),
              time: slot.time,
            })}
          </Text>
          <Text data-testid="public-booking-summary-professional">
            {t("femme.publicBooking.summaryProfessional", { name: slot.professionalName })}
          </Text>
          <Button
            type="button"
            className="mt-2 self-start"
            data-testid="public-booking-continue"
            onClick={() => setCheckingOut(true)}
          >
            {t("femme.publicBooking.checkout.continue")}
          </Button>
        </section>
      ) : null}
    </div>
  );
}
