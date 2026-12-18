import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, DataTable, Modal, Spinner, Text, Textarea } from "@design-system";
import type { DataTableColumn } from "@design-system";
import { fetchBookingQr, getBookingShare, whatsappShareUrl, type BookingShare } from "../api/bookingShare";
import { ACTION_BUTTON } from "./actionButtons";

/** A line of the bookings-by-origin table; `origin: null` is the total. */
type StatsLine = { origin: string | null; count: number };

/** The origin printed on the poster's QR: the sign at the salon. */
const POSTER_ORIGIN = "local";

/**
 * RSV-10: the administrator's «Compartir» screen inside «Reservas online» — the texts for the
 * Instagram bio and WhatsApp (WhatsApp opens with the message ready; it never uses the WhatsApp API),
 * one copyable link per origin (Instagram, Facebook, TikTok, Google, sign, WhatsApp — each carries its
 * `?c=` so the bookings can be counted), the QR as a PNG and as a printable sign, and how many online
 * bookings each origin brought in the last 30 days. Shown once the salon has its address.
 */
export function BookingShareSection() {
  const { t } = useTranslation();
  const [share, setShare] = useState<BookingShare | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrBlob, setQrBlob] = useState<Blob | null>(null);
  const [qrError, setQrError] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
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

  /** Copies `text` and flags `key` as copied for two seconds. */
  const copy = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 2000);
    } catch {
      /* no clipboard permission: the text stays selectable on screen */
    }
  }, []);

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
  const statsColumns: DataTableColumn<StatsLine>[] = [
    {
      id: "origin",
      header: t("femme.booking.share.statsOrigin"),
      cell: (r) =>
        r.origin ? (
          t(`femme.booking.share.origin.${r.origin}`)
        ) : (
          <span className="font-bold">{t("femme.booking.share.statsTotal")}</span>
        ),
    },
    {
      id: "count",
      header: t("femme.booking.share.statsCount"),
      align: "right",
      cell: (r) => <span className="font-bold tabular-nums">{r.count}</span>,
    },
  ];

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
              <Button
                type="button"
                variant="outline"
                className={ACTION_BUTTON}
                onClick={() => void copy("instagram-text", share.instagramText)}
                data-testid="booking-share-copy"
              >
                {copiedKey === "instagram-text" ? t("femme.booking.share.copied") : t("femme.booking.share.copyText")}
              </Button>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-surface p-4 sm:p-5">
            <label htmlFor="booking-share-whatsapp-text" className="font-heading text-base font-extrabold text-ink">
              {t("femme.booking.share.whatsappTitle")}
            </label>
            <Textarea
              id="booking-share-whatsapp-text"
              value={share.whatsappText}
              readOnly
              rows={3}
              data-testid="booking-share-whatsapp-text"
            />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                className={ACTION_BUTTON}
                onClick={() => void copy("whatsapp-text", share.whatsappText)}
                data-testid="booking-share-whatsapp-copy"
              >
                {copiedKey === "whatsapp-text" ? t("femme.booking.share.copied") : t("femme.booking.share.copyText")}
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

          <div
            className="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-surface p-4 sm:p-5"
            data-testid="booking-share-links"
          >
            <h3 className="font-heading text-base font-extrabold text-ink">{t("femme.booking.share.linksTitle")}</h3>
            <p className="text-sm text-ink-3">{t("femme.booking.share.linksHint")}</p>
            <ul className="flex min-w-0 flex-col divide-y divide-line">
              {share.links.map((l) => {
                const origin = t(`femme.booking.share.origin.${l.origin}`);
                const key = `link-${l.origin}`;
                return (
                  <li
                    key={l.origin}
                    className="flex min-w-0 flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                    data-testid={`booking-share-link-row-${l.origin}`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-ink">{origin}</div>
                      <div className="break-all text-sm text-ink-2" data-testid={`booking-share-link-${l.origin}`}>
                        {l.url}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className={ACTION_BUTTON}
                      onClick={() => void copy(key, l.url)}
                      aria-label={t("femme.booking.share.copyLinkAria", { origin })}
                      data-testid={`booking-share-link-copy-${l.origin}`}
                    >
                      {copiedKey === key ? t("femme.booking.share.copied") : t("femme.booking.share.copyLink")}
                    </Button>
                  </li>
                );
              })}
            </ul>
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
              <div className="overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-default)]">
                <DataTable<StatsLine>
                  className="px-2"
                  testId="booking-share-stats-table"
                  columns={statsColumns}
                  rows={[...shown.map((c) => ({ origin: c.origin, count: c.count })), { origin: null, count: total }]}
                  getRowId={(r) => r.origin ?? "total"}
                  rowTestId={(r) => (r.origin ? `booking-share-count-${r.origin}` : "booking-share-count-total")}
                  minWidthClassName="min-w-0"
                />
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
