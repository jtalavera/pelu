import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Alert, Button, Checkbox, Heading, Input, Label, Text, Textarea } from "@design-system";
import {
  PublicBookingError,
  confirmPublicBooking,
  originFromAddress,
  requestPublicOtp,
  type PublicBooked,
  type PublicBookingInfo,
  type PublicService,
  type PublicSlot,
} from "../api/publicBooking";
import { translateApiError } from "../api/parseApiErrorMessage";
import { buildIcs } from "../lib/publicBookingIcs";
import { formatDayLabel } from "../lib/publicBookingDates";
import { FieldValidationError } from "./FieldValidationError";

const NOTE_MAX = 200;
/** The path of a management link (`/r/<slug>/turno/<token>`), to open it inside the app. */
function manageHref(url: string): string | null {
  try {
    const u = new URL(url, window.location.origin);
    return u.pathname.includes("/turno/") ? u.pathname : null;
  } catch {
    return null;
  }
}

const EMAIL_PATTERN = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;
type Channel = "WHATSAPP" | "EMAIL";
type Step = "details" | "code" | "done";

type Props = {
  slug: string;
  info: PublicBookingInfo;
  service: PublicService;
  slot: PublicSlot;
  /** `null` is «Cualquiera». */
  professionalId: number | null;
  /** The chosen time was lost and the person took one of the closest: the picker follows. */
  onChangeSlot: (slot: PublicSlot) => void;
  onBack: () => void;
  onRestart: () => void;
};

/**
 * RSV-05: from the chosen time to a booked turno. The person leaves her name and phone (and,
 * optionally, email, a note and the WhatsApp consent), receives a 6-digit code on WhatsApp or by
 * email, types it, and sees the confirmation. Nothing is trusted from here: the server checks the
 * code and the time again, and a lost time comes back with the three closest ones.
 */
export function PublicBookingCheckout({
  slug,
  info,
  service,
  slot,
  professionalId,
  onChangeSlot,
  onBack,
  onRestart,
}: Props) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage?.startsWith("es") ? "es" : "en";

  const [step, setStep] = useState<Step>("details");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [terms, setTerms] = useState(false);
  const [channel, setChannel] = useState<Channel>("WHATSAPP");
  const [honeypot, setHoneypot] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [alternatives, setAlternatives] = useState<PublicSlot[]>([]);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [booked, setBooked] = useState<PublicBooked | null>(null);
  const [copied, setCopied] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  const emailText = email.trim();
  const needsEmail = channel === "EMAIL";
  const secondsLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));

  // The resend countdown.
  useEffect(() => {
    if (resendAt <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [resendAt]);

  const errors = useMemo(
    () => ({
      fullName: fullName.trim().length < 2 ? t("femme.publicBooking.checkout.fullNameInvalid") : null,
      phone: phone.replace(/\D/g, "").length < 7 ? t("femme.publicBooking.checkout.phoneInvalid") : null,
      email:
        needsEmail && emailText === ""
          ? t("femme.publicBooking.checkout.emailNeeded")
          : emailText !== "" && !EMAIL_PATTERN.test(emailText)
            ? t("femme.publicBooking.checkout.emailInvalid")
            : null,
      note: note.length > NOTE_MAX ? t("femme.publicBooking.checkout.noteTooLong", { max: NOTE_MAX }) : null,
      terms: terms ? null : t("femme.publicBooking.checkout.termsRequired"),
    }),
    [fullName, phone, emailText, needsEmail, note, terms, t],
  );
  const detailsValid = Object.values(errors).every((e) => e === null);
  const codeValid = /^\d{6}$/.test(code);

  function show(err: unknown) {
    setError(translateApiError(err, t));
  }

  async function sendCode(via: Channel) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const sent = await requestPublicOtp(slug, {
        phone: phone.trim(),
        email: emailText || null,
        channel: via,
        website: honeypot,
      });
      setChannel(via);
      setResendAt(Date.now() + (sent.resendAfterSeconds ?? 60) * 1000);
      setNow(Date.now());
      setCode("");
      setCodeTouched(false);
      setStep("code");
      return true;
    } catch (err) {
      if (err instanceof PublicBookingError && err.code === "OTP_CHANNEL_UNAVAILABLE" && via === "WHATSAPP") {
        // WhatsApp cannot reach this number: offer the email, without any technical detail.
        setChannel("EMAIL");
        setStep("details");
        setNotice(t("femme.publicBooking.checkout.whatsappUnavailable"));
        window.setTimeout(() => emailRef.current?.focus(), 0);
      } else {
        show(err);
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  function onSubmitDetails(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!detailsValid) return;
    void sendCode(channel);
  }

  async function confirm(at: PublicSlot) {
    setBusy(true);
    setError(null);
    setAlternatives([]);
    try {
      const result = await confirmPublicBooking(slug, {
        serviceId: service.id,
        professionalId,
        startAt: at.startAt,
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: emailText || null,
        note: note.trim() || null,
        whatsappOptIn: optIn,
        termsAccepted: terms,
        code,
        website: honeypot,
        origin: originFromAddress(),
      });
      setBooked(result);
      setStep("done");
    } catch (err) {
      if (err instanceof PublicBookingError && err.code === "SLOT_NO_LONGER_AVAILABLE") {
        setAlternatives(err.alternatives);
      } else {
        show(err);
      }
    } finally {
      setBusy(false);
    }
  }

  function onSubmitCode(e: FormEvent) {
    e.preventDefault();
    setCodeTouched(true);
    if (!codeValid) return;
    void confirm(slot);
  }

  function takeAlternative(alt: PublicSlot) {
    onChangeSlot(alt);
    void confirm(alt);
  }

  const dateLong = (ymd: string) => formatDayLabel(ymd, language, "long");

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Older browsers / no permission: select the text in a throw-away field and copy it.
      const field = document.createElement("textarea");
      field.value = url;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      document.execCommand("copy");
      document.body.removeChild(field);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 3000);
  }

  // ── Done ─────────────────────────────────────────────────────────────────────────────────
  if (step === "done" && booked) {
    const pending = booked.status === "PENDING";
    const ics =
      booked.startAt && booked.endAt
        ? buildIcs({
            uid: `${booked.startAt}-${slug}`,
            title: `${booked.serviceName ?? ""} · ${booked.businessName ?? ""}`,
            startAt: booked.startAt,
            endAt: booked.endAt,
            location: booked.address,
            description: booked.professionalName
              ? t("femme.publicBooking.checkout.summaryProfessional", { name: booked.professionalName })
              : undefined,
          })
        : null;
    const messageNotice = emailText
      ? t("femme.publicBooking.checkout.noticeEmail", { email: emailText })
      : optIn && channel === "WHATSAPP" && info.whatsappNotices
        ? t("femme.publicBooking.checkout.noticeWhatsapp")
        : t("femme.publicBooking.checkout.noticeNone");
    return (
      <section className="flex min-w-0 flex-col gap-4" aria-labelledby="pb-done" data-testid="public-booking-done">
        <Heading as="h2" id="pb-done" className="text-xl" data-testid="public-booking-done-title">
          {pending ? t("femme.publicBooking.checkout.donePending") : t("femme.publicBooking.checkout.doneConfirmed")}
        </Heading>
        <div className="flex min-w-0 flex-col gap-1 rounded-card border border-primary bg-primary-lt p-4">
          <Text className="font-semibold text-ink" data-testid="public-booking-done-status">
            {pending ? t("femme.publicBooking.checkout.statusPending") : t("femme.publicBooking.checkout.statusConfirmed")}
          </Text>
          {booked.serviceName ? <Text className="break-words font-semibold">{booked.serviceName}</Text> : null}
          {booked.date && booked.time ? (
            <Text data-testid="public-booking-done-when">
              {t("femme.publicBooking.summaryWhen", { date: dateLong(booked.date), time: booked.time })}
            </Text>
          ) : null}
          {booked.professionalName ? (
            <Text>{t("femme.publicBooking.summaryProfessional", { name: booked.professionalName })}</Text>
          ) : null}
          {booked.address ? (
            <Text className="break-words" data-testid="public-booking-done-address">
              {t("femme.publicBooking.address", { address: booked.address })}
            </Text>
          ) : null}
        </div>
        {pending ? <Text>{t("femme.publicBooking.checkout.pendingNote")}</Text> : null}
        <Alert variant="info" data-testid="public-booking-save-notice">
          <span className="block font-semibold">
            {booked.manageUrl ? t("femme.publicBooking.checkout.saveLinkTitle") : t("femme.publicBooking.checkout.saveTitle")}
          </span>
          <span className="block">{messageNotice}</span>
          <span className="block">
            {booked.manageUrl
              ? !emailText && !(optIn && channel === "WHATSAPP" && info.whatsappNotices)
                ? t("femme.publicBooking.checkout.saveLinkOnly")
                : t("femme.publicBooking.checkout.saveLinkBody")
              : t("femme.publicBooking.checkout.saveBody")}
          </span>
          {info.phone ? <span className="block">{t("femme.publicBooking.callSalon", { phone: info.phone })}</span> : null}
        </Alert>
        {booked.manageUrl ? (
          <div className="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-page p-3" data-testid="public-booking-manage">
            <Text className="break-all font-mono text-sm text-ink" data-testid="public-booking-manage-link">
              {booked.manageUrl}
            </Text>
            <div className="flex min-w-0 flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => void copyLink(booked.manageUrl as string)} data-testid="public-booking-copy-link">
                {t("femme.publicBooking.checkout.copyLink")}
              </Button>
              {manageHref(booked.manageUrl) ? (
                <Link
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-primary-md px-5 text-sm font-semibold text-ink hover:bg-primary-lt"
                  to={manageHref(booked.manageUrl) as string}
                  data-testid="public-booking-open-manage"
                >
                  {t("femme.publicBooking.checkout.openLink")}
                </Link>
              ) : null}
            </div>
            <span role="status" aria-live="polite" className="text-sm text-success" data-testid="public-booking-copied">
              {copied ? t("femme.publicBooking.checkout.copied") : ""}
            </span>
          </div>
        ) : null}
        <div className="flex min-w-0 flex-wrap gap-2">
          {ics ? (
            <a
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary-lt px-5 text-sm font-semibold text-primary-dk hover:bg-primary-md/40"
              href={`data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`}
              download="turno.ics"
              data-testid="public-booking-ics"
            >
              {t("femme.publicBooking.checkout.addToCalendar")}
            </a>
          ) : null}
          <Button type="button" variant="outline" onClick={onRestart} data-testid="public-booking-restart">
            {t("femme.publicBooking.checkout.bookAnother")}
          </Button>
        </div>
      </section>
    );
  }

  // ── The choice so far, on top of the form and of the code step ───────────────────────────
  const choice = (
    <div
      className="flex min-w-0 flex-col gap-1 rounded-card border border-primary bg-primary-lt p-4"
      data-testid="public-booking-checkout-choice"
    >
      <Text className="break-words font-semibold text-ink">{service.name}</Text>
      <Text>{t("femme.publicBooking.summaryWhen", { date: dateLong(slot.date), time: slot.time })}</Text>
      <Text>{t("femme.publicBooking.summaryProfessional", { name: slot.professionalName })}</Text>
    </div>
  );

  // ── Lost time ────────────────────────────────────────────────────────────────────────────
  const lost =
    alternatives.length > 0 ? (
      <div className="flex min-w-0 flex-col gap-2" role="alert" data-testid="public-booking-slot-lost">
        <Text className="font-semibold text-ink">{t("femme.publicBooking.checkout.lostTitle")}</Text>
        <Text>{t("femme.publicBooking.checkout.lostBody")}</Text>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
          {alternatives.map((alt, i) => (
            <Button
              key={alt.startAt + alt.professionalId}
              type="button"
              variant="secondary"
              loading={busy}
              data-testid={`public-booking-alternative-${i}`}
              onClick={() => takeAlternative(alt)}
            >
              {t("femme.publicBooking.checkout.alternative", { date: formatDayLabel(alt.date, language), time: alt.time })}
            </Button>
          ))}
        </div>
      </div>
    ) : null;

  // ── Code ─────────────────────────────────────────────────────────────────────────────────
  if (step === "code") {
    return (
      <section className="flex min-w-0 flex-col gap-4" aria-labelledby="pb-code" data-testid="public-booking-code-step">
        <Heading as="h2" id="pb-code" className="text-lg">
          {channel === "EMAIL" ? t("femme.publicBooking.checkout.codeTitleEmail") : t("femme.publicBooking.checkout.codeTitle")}
        </Heading>
        {choice}
        <Text data-testid="public-booking-code-sent">
          {channel === "EMAIL"
            ? t("femme.publicBooking.checkout.codeSentEmail", { email: emailText })
            : t("femme.publicBooking.checkout.codeSentWhatsapp", { phone: phone.trim() })}
        </Text>
        <form className="flex min-w-0 flex-col gap-3" onSubmit={onSubmitCode} noValidate>
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="pb-code-input" required>
              {t("femme.publicBooking.checkout.codeLabel")}
            </Label>
            <Input
              id="pb-code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              invalid={codeTouched && !codeValid}
              aria-describedby={codeTouched && !codeValid ? "pb-code-error" : undefined}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className="max-w-[12rem] text-lg tracking-widest"
              data-testid="public-booking-code-input"
            />
            {codeTouched && !codeValid ? (
              <FieldValidationError id="pb-code-error">{t("femme.publicBooking.checkout.codeInvalid")}</FieldValidationError>
            ) : null}
          </div>
          {error ? (
            <Alert variant="destructive" role="alert" data-testid="public-booking-error">
              {error}
            </Alert>
          ) : null}
          {notice ? <Alert variant="info">{notice}</Alert> : null}
          {lost}
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button type="submit" loading={busy} data-testid="public-booking-confirm">
              {busy ? t("femme.publicBooking.checkout.confirming") : t("femme.publicBooking.checkout.confirm")}
            </Button>
            <Button type="button" variant="outline" onClick={() => setStep("details")} data-testid="public-booking-edit-data">
              {t("femme.publicBooking.checkout.editData")}
            </Button>
          </div>
        </form>
        <div className="flex min-w-0 flex-col items-start gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={busy || secondsLeft > 0}
            onClick={() => void sendCode(channel).then((ok) => ok && setNotice(t("femme.publicBooking.checkout.resent")))}
            data-testid="public-booking-resend"
          >
            {secondsLeft > 0
              ? t("femme.publicBooking.checkout.resendIn", { seconds: secondsLeft })
              : t("femme.publicBooking.checkout.resend")}
          </Button>
          {channel === "WHATSAPP" ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (EMAIL_PATTERN.test(emailText)) {
                  void sendCode("EMAIL");
                } else {
                  setChannel("EMAIL");
                  setStep("details");
                  window.setTimeout(() => emailRef.current?.focus(), 0);
                }
              }}
              data-testid="public-booking-use-email"
            >
              {t("femme.publicBooking.checkout.useEmail")}
            </Button>
          ) : null}
        </div>
      </section>
    );
  }

  // ── Details ──────────────────────────────────────────────────────────────────────────────
  const showErrors = submitted;
  return (
    <section className="flex min-w-0 flex-col gap-4" aria-labelledby="pb-details" data-testid="public-booking-details-step">
      <Heading as="h2" id="pb-details" className="text-lg">
        {t("femme.publicBooking.checkout.title")}
      </Heading>
      {choice}
      <Button type="button" variant="ghost" className="self-start" onClick={onBack} data-testid="public-booking-back">
        {t("femme.publicBooking.checkout.back")}
      </Button>
      <form className="flex min-w-0 flex-col gap-4" onSubmit={onSubmitDetails} noValidate>
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="pb-name" required>
            {t("femme.publicBooking.checkout.fullName")}
          </Label>
          <Input
            id="pb-name"
            autoComplete="name"
            value={fullName}
            maxLength={120}
            placeholder={t("femme.publicBooking.checkout.fullNamePlaceholder")}
            invalid={showErrors && errors.fullName !== null}
            aria-describedby={showErrors && errors.fullName ? "pb-name-error" : undefined}
            onChange={(e) => setFullName(e.target.value)}
            data-testid="public-booking-name-input"
          />
          {showErrors ? <FieldValidationError id="pb-name-error">{errors.fullName}</FieldValidationError> : null}
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="pb-phone" required>
            {t("femme.publicBooking.checkout.phone")}
          </Label>
          <Input
            id="pb-phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            value={phone}
            placeholder={t("femme.publicBooking.checkout.phonePlaceholder")}
            invalid={showErrors && errors.phone !== null}
            aria-describedby={showErrors && errors.phone ? "pb-phone-error" : "pb-phone-hint"}
            onChange={(e) => setPhone(e.target.value)}
            data-testid="public-booking-phone-input"
          />
          <Text id="pb-phone-hint" variant="muted" className="text-xs">
            {t("femme.publicBooking.checkout.phoneHint")}
          </Text>
          {showErrors ? <FieldValidationError id="pb-phone-error">{errors.phone}</FieldValidationError> : null}
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="pb-email" required={needsEmail}>
            {needsEmail ? t("femme.publicBooking.checkout.emailRequired") : t("femme.publicBooking.checkout.email")}
          </Label>
          <Input
            id="pb-email"
            ref={emailRef}
            type="email"
            autoComplete="email"
            value={email}
            maxLength={200}
            placeholder={t("femme.publicBooking.checkout.emailPlaceholder")}
            invalid={showErrors && errors.email !== null}
            aria-describedby={showErrors && errors.email ? "pb-email-error" : undefined}
            onChange={(e) => setEmail(e.target.value)}
            data-testid="public-booking-email-input"
          />
          {showErrors || emailText !== "" ? <FieldValidationError id="pb-email-error">{errors.email}</FieldValidationError> : null}
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="pb-note">{t("femme.publicBooking.checkout.note")}</Label>
          <Textarea
            id="pb-note"
            rows={3}
            value={note}
            invalid={errors.note !== null}
            aria-describedby="pb-note-count"
            onChange={(e) => setNote(e.target.value)}
            data-testid="public-booking-note-input"
          />
          <Text id="pb-note-count" variant="muted" className="text-xs">
            {t("femme.publicBooking.checkout.noteCount", { count: note.length, max: NOTE_MAX })}
          </Text>
          <FieldValidationError>{errors.note}</FieldValidationError>
        </div>

        {info.whatsappNotices ? (
          <div className="flex min-w-0 items-start gap-3">
            <Checkbox
              id="pb-optin"
              className="mt-0.5"
              checked={optIn}
              onChange={(e) => setOptIn(e.target.checked)}
              data-testid="public-booking-optin"
            />
            <Label htmlFor="pb-optin" className="min-w-0 break-words font-normal">
              {t("femme.publicBooking.checkout.whatsappConsent")}
            </Label>
          </div>
        ) : null}

        <div className="flex min-w-0 items-start gap-3">
          <Checkbox
            id="pb-email-channel"
            className="mt-0.5"
            checked={needsEmail}
            onChange={(e) => setChannel(e.target.checked ? "EMAIL" : "WHATSAPP")}
            data-testid="public-booking-email-channel"
          />
          <Label htmlFor="pb-email-channel" className="min-w-0 break-words font-normal">
            {t("femme.publicBooking.checkout.emailChannel")}
          </Label>
        </div>

        {info.cancelPolicyText ? (
          <div className="flex min-w-0 flex-col gap-1 rounded-card border border-line bg-page p-3" data-testid="public-booking-cancel-policy">
            <Text className="text-xs font-semibold uppercase tracking-wide text-ink-3">
              {t("femme.publicBooking.checkout.cancelPolicyTitle")}
            </Text>
            <Text className="whitespace-pre-line break-words">{info.cancelPolicyText}</Text>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 items-start gap-3">
            <Checkbox
              id="pb-terms"
              className="mt-0.5"
              checked={terms}
              aria-invalid={showErrors && errors.terms !== null ? true : undefined}
              aria-describedby={showErrors && errors.terms ? "pb-terms-error" : undefined}
              onChange={(e) => setTerms(e.target.checked)}
              data-testid="public-booking-terms"
            />
            <Label htmlFor="pb-terms" className="min-w-0 break-words font-normal">
              {t("femme.publicBooking.checkout.terms")}
            </Label>
          </div>
          {showErrors ? <FieldValidationError id="pb-terms-error">{errors.terms}</FieldValidationError> : null}
        </div>

        {/* Honeypot: invisible to people and to screen readers; only robots fill it in. */}
        <div aria-hidden="true" className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            {t("femme.publicBooking.checkout.honeypotLabel")}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              data-testid="public-booking-honeypot"
            />
          </label>
        </div>

        {notice ? <Alert variant="info" data-testid="public-booking-notice">{notice}</Alert> : null}
        {error ? (
          <Alert variant="destructive" role="alert" data-testid="public-booking-error">
            {error}
          </Alert>
        ) : null}

        <Button type="submit" loading={busy} data-testid="public-booking-send-code">
          {busy ? t("femme.publicBooking.checkout.sending") : t("femme.publicBooking.checkout.sendCode")}
        </Button>
      </form>
    </section>
  );
}
