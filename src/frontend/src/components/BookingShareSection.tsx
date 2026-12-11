import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Modal, Spinner, Text, Textarea } from "@design-system";
import { fetchBookingQr, getBookingShare, whatsappShareUrl, type BookingShare } from "../api/bookingShare";
import { ACTION_BUTTON } from "./actionButtons";

/** The origin printed on the poster's QR: the sign at the salon. */
const POSTER_ORIGIN = "local";

/**
 * RSV-10: the administrator's «Compartir» screen inside «Reservas online» — the texts for the
 * Instagram bio and WhatsApp (WhatsApp opens with the message ready; it never uses the WhatsApp API),
 * the QR as a PNG and as a printable sign, and how many online bookings each origin brought in the
 * last 30 days. Shown once the salon has its address.
 */
export function BookingShareSection() {
  const { t } = useTranslation();
  const [share, setShare] = useState<BookingShare | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrBlob, setQrBlob] = useState<Blob | null>(null);
  const [qrError, setQrError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getBookingShare()
      .then((s) => {
        if (!cancelled) setShare(s);
      })
      .catch(() => {
        if (!cancelled) setShare(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!share) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    setQrError(false);
    fetchBookingQr(POSTER_ORIGIN)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setQrBlob(blob);
        setQrUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setQrError(true);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [share]);

  const copyText = useCallback(async () => {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(share.instagramText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* no clipboard permission: the text stays selectable in the box */
    }
  }, [share]);

  const download = () => {
    if (!qrBlob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(qrBlob);
    a.download = "reservas-qr.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const print = () => {
    document.body.classList.add("print-booking-poster");
    const done = () => {
      document.body.classList.remove("print-booking-poster");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  };

  if (!share) return null;

  const total = share.counts.reduce((sum, c) => sum + c.count, 0);
  const shown = share.counts.filter((c) => c.count > 0).sort((a, b) => b.count - a.count);

  return (
    <section className="flex min-w-0 flex-col gap-4" data-testid="booking-share">
      <Text variant="muted">{t("femme.booking.share.lead")}</Text>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-surface p-4 sm:p-5">
            <label htmlFor="booking-share-text" className="font-heading text-base font-extrabold text-ink">
              {t("femme.booking.share.instagramTitle")}
            </label>
            <Textarea id="booking-share-text" value={share.instagramText} readOnly rows={3} data-testid="booking-share-text" />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" variant="outline" className={ACTION_BUTTON} onClick={() => void copyText()} data-testid="booking-share-copy">
                {copied ? t("femme.booking.share.copied") : t("femme.booking.share.copyText")}
              </Button>
              <a
                href={whatsappShareUrl(share.whatsappText)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-primary-md px-4 text-sm font-semibold text-ink hover:bg-primary-lt"
                data-testid="booking-share-whatsapp"
              >
                {t("femme.booking.share.whatsapp")}
              </a>
            </div>
            <p className="text-sm text-ink-3">{t("femme.booking.share.whatsappHint")}</p>
          </div>

          <div className="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-surface p-4 sm:p-5" data-testid="booking-share-stats">
            <h3 className="font-heading text-base font-extrabold text-ink">
              {t("femme.booking.share.statsTitle", { days: share.days })}
            </h3>
            <p className="text-sm text-ink-3">{t("femme.booking.share.statsHint")}</p>
            {total === 0 ? (
              <p className="text-sm text-ink-2" data-testid="booking-share-stats-empty">
                {t("femme.booking.share.statsEmpty")}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-0 text-sm">
                  <tbody>
                    {shown.map((c) => (
                      <tr key={c.origin} data-testid={`booking-share-count-${c.origin}`} className="border-b border-line">
                        <td className="py-2 pr-4 text-ink">{t(`femme.booking.share.origin.${c.origin}`)}</td>
                        <td className="py-2 text-right font-bold tabular-nums text-ink">{c.count}</td>
                      </tr>
                    ))}
                    <tr data-testid="booking-share-count-total">
                      <td className="py-2 pr-4 font-bold text-ink">{t("femme.booking.share.statsTotal")}</td>
                      <td className="py-2 text-right font-bold tabular-nums text-ink">{total}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-surface p-4 sm:p-5">
          <h3 className="font-heading text-base font-extrabold text-ink">{t("femme.booking.share.qrTitle")}</h3>
          <p className="text-sm text-ink-3">{t("femme.booking.share.qrHint")}</p>
          {qrError ? (
            <Alert variant="destructive">
              <p role="alert">{t("femme.booking.share.qrError")}</p>
            </Alert>
          ) : qrUrl ? (
            <img
              src={qrUrl}
              alt={t("femme.booking.share.qrAlt")}
              width={192}
              height={192}
              className="h-48 w-48 rounded-lg border border-line bg-white p-2"
              data-testid="booking-share-qr"
            />
          ) : (
            <div className="flex items-center gap-2 text-sm text-ink-3">
              <Spinner size="sm" /> {t("femme.booking.share.qrLoading")}
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" variant="outline" className={ACTION_BUTTON} disabled={!qrBlob} onClick={download} data-testid="booking-share-download">
              {t("femme.booking.share.download")}
            </Button>
            <Button type="button" variant="outline" className={ACTION_BUTTON} disabled={!qrUrl} onClick={() => setPrintOpen(true)} data-testid="booking-share-print">
              {t("femme.booking.share.print")}
            </Button>
          </div>
        </div>
      </div>

      <Modal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        title={t("femme.booking.share.printTitle")}
        footer={
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" className={ACTION_BUTTON} onClick={() => setPrintOpen(false)}>
              {t("femme.booking.share.printClose")}
            </Button>
            <Button size="sm" className={ACTION_BUTTON} onClick={print} data-testid="booking-share-print-now">
              {t("femme.booking.share.printNow")}
            </Button>
          </div>
        }
      >
        <div
          id="booking-poster"
          data-testid="booking-poster"
          className="flex flex-col items-center gap-4 rounded-lg border border-line bg-white p-6 text-center text-black"
        >
          <div className="font-heading text-2xl font-extrabold">{share.salonName}</div>
          <div className="text-xl font-bold">{t("femme.booking.share.posterHeading")}</div>
          {qrUrl ? <img src={qrUrl} alt={t("femme.booking.share.qrAlt")} width={240} height={240} /> : null}
          <div className="text-base">{t("femme.booking.share.posterSteps")}</div>
          <div className="break-all text-sm">{share.url}</div>
        </div>
      </Modal>
    </section>
  );
}
