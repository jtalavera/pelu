import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Alert, Button, Checkbox, Heading, Input, Label, Text, Textarea } from "@design-system";
import { ACTION_BUTTON } from "./actionButtons";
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
import { formatDayLabel, formatDayParts } from "../lib/publicBookingDates";
import { FieldValidationError } from "./FieldValidationError";

const NOTE_MAX = 200;
/** Action links of the confirmation: the same 48 px pill as the buttons beside them. */
const ACTION_LINK =
  "inline-flex min-h-12 min-w-0 items-center justify-center gap-2.5 rounded-full px-6 text-[15px] font-bold";
/** The path of a management link (`/r/<slug>/turno/<token>`), to open it inside the app. */
function manageHref(url: string): string | null {
  try {
    const u = new URL(url, window.location.origin);
    return u.pathname.includes("/turno/") ? u.pathname : null;
  } catch {
    return null;
  }
}

/**
 * HU-144: the CI or RUC (required). Letters, digits, dots, hyphens and spaces; 3 to 20 characters
 * once those separators are removed. The server checks it again.
 */
function isValidDocument(raw: string): boolean {
  const text = raw.trim();
  if (!/^[\p{L}\p{N}.\- ]+$/u.test(text)) return false;
  const length = text.replace(/[^\p{L}\p{N}]/gu, "").length;
  return length >= 3 && length <= 20;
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
  const [documentNumber, setDocumentNumber] = useState("");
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
      document: isValidDocument(documentNumber) ? null : t("femme.publicBooking.checkout.documentInvalid"),
      email:
        needsEmail && emailText === ""
          ? t("femme.publicBooking.checkout.emailNeeded")
          : emailText !== "" && !EMAIL_PATTERN.test(emailText)
            ? t("femme.publicBooking.checkout.emailInvalid")
            : null,
      note: note.length > NOTE_MAX ? t("femme.publicBooking.checkout.noteTooLong", { max: NOTE_MAX }) : null,
      terms: terms ? null : t("femme.publicBooking.checkout.termsRequired"),
    }),
    [fullName, phone, documentNumber, emailText, needsEmail, note, terms, t],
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
        document: documentNumber.trim(),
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
    const dayParts = booked.date ? formatDayParts(booked.date, language) : null;
    const manageUrl = booked.manageUrl;
    const manageLink = manageUrl ? manageHref(manageUrl) : null;
    const hasDetails = Boolean(booked.serviceName || (booked.date && booked.time) || booked.professionalName || booked.address);
    return (
      <section className="flex min-w-0 flex-col gap-6" aria-labelledby="pb-done" data-testid="public-booking-done">
        <div className="flex min-w-0 items-start gap-4">
          <span
            className={`flex size-12 shrink-0 items-center justify-center rounded-full ${pending ? "bg-primary-lt text-primary" : "bg-success-lt text-success"}`}
            aria-hidden="true"
          >
            {pending ? <DoneIcon name="clock" className="size-6" /> : <DoneIcon name="check" className="size-6" />}
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Heading as="h2" id="pb-done" className="text-xl sm:text-2xl" data-testid="public-booking-done-title">
              {pending ? t("femme.publicBooking.checkout.donePending") : t("femme.publicBooking.checkout.doneConfirmed")}
            </Heading>
            {pending ? <Text className="text-ink-2">{t("femme.publicBooking.checkout.pendingNote")}</Text> : null}
          </div>
        </div>

        <ol className="grid min-w-0 grid-cols-3" aria-label={t("femme.publicBooking.checkout.stepsLabel")} data-testid="public-booking-done-steps">
          <DoneStep
            index={0}
            state="done"
            label={t("femme.publicBooking.checkout.stepSent")}
          />
          <DoneStep
            index={1}
            state={pending ? "current" : "done"}
            label={t("femme.publicBooking.checkout.statusPending")}
            testId={pending ? "public-booking-done-status" : undefined}
          />
          <DoneStep
            index={2}
            state={pending ? "todo" : "done"}
            label={t("femme.publicBooking.checkout.statusConfirmed")}
            testId={pending ? undefined : "public-booking-done-status"}
          />
        </ol>

        {hasDetails ? (
          <div className="flex min-w-0 items-center gap-4 rounded-card border border-line p-4 sm:gap-5 sm:p-[18px]" data-testid="public-booking-done-details">
            {dayParts ? (
              <div
                className="flex w-[68px] shrink-0 flex-col items-center rounded-xl bg-primary-lt py-2.5 leading-tight sm:w-[76px]"
                aria-hidden="true"
              >
                <span className="text-xs font-extrabold tracking-wider text-primary-dk">{dayParts.weekday}</span>
                <span className="py-0.5 text-3xl font-extrabold text-ink">{dayParts.day}</span>
                <span className="text-xs font-extrabold tracking-wider text-primary-dk">{dayParts.month}</span>
              </div>
            ) : null}
            <div className="flex min-w-0 flex-col gap-2">
              {booked.serviceName ? <Text className="break-words text-xl font-extrabold leading-tight text-ink">{booked.serviceName}</Text> : null}
              {booked.date && booked.time ? (
                <Text className="flex items-start gap-2 text-ink-2" data-testid="public-booking-done-when">
                  <DoneIcon name="clock" className="mt-0.5 size-[18px] text-primary" />
                  <span className="min-w-0 break-words">
                    {t("femme.publicBooking.summaryWhen", { date: dateLong(booked.date), time: booked.time })}
                  </span>
                </Text>
              ) : null}
              {booked.professionalName ? (
                <Text className="flex items-start gap-2 text-ink-2">
                  <DoneIcon name="user" className="mt-0.5 size-[18px] text-primary" />
                  <span className="min-w-0 break-words">{t("femme.publicBooking.summaryProfessional", { name: booked.professionalName })}</span>
                </Text>
              ) : null}
              {booked.address ? (
                <Text className="flex items-start gap-2 text-ink-2" data-testid="public-booking-done-address">
                  <DoneIcon name="pin" className="mt-0.5 size-[18px] text-primary" />
                  <span className="min-w-0 break-words">{t("femme.publicBooking.address", { address: booked.address })}</span>
                </Text>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-wrap gap-3">
          {ics ? (
            <a
              className={`${ACTION_LINK} flex-1 basis-56 bg-primary text-primary-fg hover:bg-primary-dk`}
              href={`data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`}
              download="turno.ics"
              data-testid="public-booking-ics"
            >
              <DoneIcon name="calendar" className="size-5" />
              {t("femme.publicBooking.checkout.addToCalendar")}
            </a>
          ) : null}
          {manageLink ? (
            <Link
              className={`${ACTION_LINK} flex-1 basis-56 border-[1.5px] border-primary text-ink hover:bg-primary-lt`}
              to={manageLink}
              data-testid="public-booking-open-manage"
            >
              <DoneIcon name="edit" className="size-5 text-primary" />
              {t("femme.publicBooking.checkout.openLink")}
            </Link>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-2.5" data-testid="public-booking-save-notice">
          <span className="text-sm font-extrabold text-ink">
            {manageUrl ? t("femme.publicBooking.checkout.saveLinkTitle") : t("femme.publicBooking.checkout.saveTitle")}
          </span>
          {manageUrl ? (
            <div className="flex min-w-0 items-center gap-2 rounded-card border border-line bg-page py-1.5 pl-3.5 pr-1.5" data-testid="public-booking-manage">
              <DoneIcon name="link" className="size-[18px] text-ink-3" />
              <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink-2" title={manageUrl} data-testid="public-booking-manage-link">
                {manageUrl}
              </span>
              <Button
                type="button"
                variant="secondary"
                className={`${ACTION_BUTTON} shrink-0 gap-2`}
                onClick={() => void copyLink(manageUrl)}
                data-testid="public-booking-copy-link"
              >
                <DoneIcon name="copy" className="size-[18px]" />
                {t("femme.publicBooking.checkout.copyLink")}
              </Button>
            </div>
          ) : null}
          <span role="status" aria-live="polite" className="text-sm text-success empty:hidden" data-testid="public-booking-copied">
            {copied ? t("femme.publicBooking.checkout.copied") : ""}
          </span>
          <span className="block text-sm leading-relaxed text-ink-2">{messageNotice}</span>
          <span className="block text-sm leading-relaxed text-ink-2">
            {manageUrl
              ? !emailText && !(optIn && channel === "WHATSAPP" && info.whatsappNotices)
                ? t("femme.publicBooking.checkout.saveLinkOnly")
                : t("femme.publicBooking.checkout.saveLinkBody")
              : t("femme.publicBooking.checkout.saveBody")}
          </span>
          {info.phone ? <span className="block text-sm leading-relaxed text-ink-2">{t("femme.publicBooking.callSalon", { phone: info.phone })}</span> : null}
        </div>

        <div className="flex justify-center border-t border-line pt-4">
          <Button type="button" variant="ghost" className={`${ACTION_BUTTON} gap-2 font-bold text-primary-dk underline underline-offset-4`} onClick={onRestart} data-testid="public-booking-restart">
            <DoneIcon name="plus" className="size-[18px]" />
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
          <Label htmlFor="pb-document" required>
            {t("femme.publicBooking.checkout.document")}
          </Label>
          <Input
            id="pb-document"
            autoComplete="off"
            value={documentNumber}
            maxLength={30}
            placeholder={t("femme.publicBooking.checkout.documentPlaceholder")}
            invalid={showErrors && errors.document !== null}
            aria-describedby={showErrors && errors.document ? "pb-document-error" : "pb-document-hint"}
            onChange={(e) => setDocumentNumber(e.target.value)}
            data-testid="public-booking-document-input"
          />
          <Text id="pb-document-hint" variant="muted" className="text-xs">
            {t("femme.publicBooking.checkout.documentHint")}
          </Text>
          {showErrors ? <FieldValidationError id="pb-document-error">{errors.document}</FieldValidationError> : null}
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

const ICON_PATHS = {
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M8 3v4M16 3v4M3.5 10h17M12 13v5M9.5 15.5h5" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 10 18.7l1-1" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2.5" />
      <path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  edit: <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  pin: (
    <>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
} as const;

/** Small decorative stroke icons of the confirmation screen (colour comes from `currentColor`). */
function DoneIcon({ name, className }: { name: keyof typeof ICON_PATHS; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className ?? ""}`}
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

/** One step of the booking progress: the connecting lines and the dot sit on top, the label below. */
function DoneStep({
  index,
  state,
  label,
  testId,
}: {
  index: 0 | 1 | 2;
  state: "done" | "current" | "todo";
  label: string;
  testId?: string;
}) {
  const left = index === 0 ? "bg-transparent" : state === "todo" ? "bg-line" : "bg-primary";
  const right = index === 2 ? "bg-transparent" : state === "done" ? "bg-primary" : "bg-line";
  return (
    <li className="flex min-w-0 flex-col items-center gap-2" aria-current={state === "current" ? "step" : undefined}>
      <div className="flex w-full items-center" aria-hidden="true">
        <span className={`h-0.5 flex-1 ${left}`} />
        {state === "done" ? (
          <span className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-fg">
            <DoneIcon name="check" className="size-4" />
          </span>
        ) : state === "current" ? (
          <span className="flex size-7 items-center justify-center rounded-full border-[3px] border-primary bg-surface">
            <span className="size-2 rounded-full bg-primary" />
          </span>
        ) : (
          <span className="size-7 rounded-full border-2 border-line bg-surface" />
        )}
        <span className={`h-0.5 flex-1 ${right}`} />
      </div>
      <span
        className={`px-1 text-center text-[13px] leading-tight ${state === "current" ? "font-bold text-ink" : state === "todo" ? "font-semibold text-ink-3" : "font-semibold text-ink"}`}
        data-testid={testId}
      >
        {label}
      </span>
    </li>
  );
}
