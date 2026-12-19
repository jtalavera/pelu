import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Modal, Spinner, Text, Textarea } from "@design-system";
import { fetchBookingQr, getBookingShare, whatsappShareUrl, type BookingShare } from "../api/bookingShare";
import { ACTION_BUTTON } from "./actionButtons";
import { MoreActionsMenu, type MoreActionsItem } from "./MoreActionsMenu";

/** Order of the rows: where salons share first; unknown origins go last. */
const ROW_ORDER = ["instagram", "whatsapp", "local", "google", "facebook", "tiktok"];
const orderOf = (origin: string) => {
  const i = ROW_ORDER.indexOf(origin);
  return i === -1 ? ROW_ORDER.length : i;
};

/** Decorative badge of each place (brand abbreviations, not copy); the sign shows its QR instead. */
const ORIGIN_BADGE: Record<string, string> = { instagram: "Ig", whatsapp: "Wa", google: "G", facebook: "Fb", tiktok: "Tk" };

const iconProps = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, className: "size-4" } as const;
const IconText = () => (
  <svg {...iconProps}>
    <path d="M5 6h14M5 12h14M5 18h9" />
  </svg>
);
const IconDownload = () => (
  <svg {...iconProps}>
    <path d="M12 4v10M8 10l4 4 4-4M5 19h14" />
  </svg>
);
const IconPrint = () => (
  <svg {...iconProps}>
    <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2" />
    <rect x="7" y="14" width="10" height="6" rx="1" />
  </svg>
);

/** The origin printed on the poster's QR: the sign at the salon. */
const POSTER_ORIGIN = "local";

/**
 * RSV-10 / HU-90: the administrator's «Compartir» screen inside «Reservas online». One list, one row per
 * place (Instagram, WhatsApp, the sign at the salon, Google, Facebook, TikTok): its link with its own `?c=`
 * (so the bookings can be counted), how many online bookings it brought in the last 30 days, and its own
 * action — the Instagram bio text, the WhatsApp message (opens wa.me with it ready; it never uses the
 * WhatsApp API), or the QR as a PNG and as a printable sign. The total sits at the top. Shown once the
 * salon has its address.
 */
export function BookingShareSection() {
  const { t } = useTranslation();
  const [share, setShare] = useState<BookingShare | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrBlob, setQrBlob] = useState<Blob | null>(null);
  const [qrError, setQrError] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  /** The row whose suggested text (Instagram bio / WhatsApp message) is open. */
  const [openText, setOpenText] = useState<string | null>(null);
  /** The row whose «⋯» menu is open. */
  const [menuOpen, setMenuOpen] = useState<string | null>(null);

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

  const countOf = (origin: string) => share.counts.find((c) => c.origin === origin)?.count ?? 0;
  const total = share.counts.reduce((sum, c) => sum + c.count, 0);
  const direct = countOf("direct");
  const maxCount = Math.max(1, ...share.links.map((l) => countOf(l.origin)));
  const rows = [...share.links].sort((x, y) => orderOf(x.origin) - orderOf(y.origin));

  const ROW_GRID = "grid-cols-[minmax(0,1fr)_auto] min-[1600px]:grid-cols-[minmax(0,1fr)_8rem_6.5rem_2.75rem]";
  const anyEmpty = rows.some((l) => countOf(l.origin) === 0);

  return (
    <section className="flex min-w-0 flex-col gap-4" data-testid="booking-share">
      <Text variant="muted">{t("femme.booking.share.lead")}</Text>

      <div className="flex min-w-0 flex-col rounded-card border border-line bg-surface" data-testid="booking-share-stats">
        <div className="flex min-w-0 items-start justify-between gap-4 border-b border-line p-4 sm:p-5">
          <div className="min-w-0">
            <h3 className="font-heading text-base font-extrabold text-ink">{t("femme.booking.share.listTitle")}</h3>
            <p className="text-sm text-ink-3">{t("femme.booking.share.listHint")}</p>
          </div>
          <div className="shrink-0 text-right" data-testid="booking-share-count-total">
            <div className="font-heading text-3xl font-extrabold leading-none tabular-nums text-ink">{total}</div>
            <div className="mt-1 text-xs text-ink-3">{t("femme.booking.share.totalCaption", { days: share.days })}</div>
          </div>
        </div>
        {total === 0 ? (
          <p className="border-b border-line px-4 py-3 text-sm text-ink-2 sm:px-5" data-testid="booking-share-stats-empty">
            {t("femme.booking.share.statsEmpty")}
          </p>
        ) : null}

        {/* One grid for every row: place (with its link under it) · bookings · copy · menu fall on the same vertical in all of them. */}
        <div
          className={`hidden gap-x-4 border-b border-line bg-surface-2 px-4 py-2 text-xs font-bold uppercase tracking-wide text-ink-3 sm:px-5 min-[1600px]:grid ${ROW_GRID}`}
          data-testid="booking-share-columns"
        >
          <span>{t("femme.booking.share.columnPlace")}</span>
          <span className="text-right">{t("femme.booking.share.columnBookings")}</span>
        </div>
        <ul className="flex min-w-0 flex-col divide-y divide-line" data-testid="booking-share-links">
          {rows.map((l) => {
            const origin = t(`femme.booking.share.origin.${l.origin}`);
            const key = `link-${l.origin}`;
            const count = countOf(l.origin);
            const text = l.origin === "instagram" ? share.instagramText : l.origin === "whatsapp" ? share.whatsappText : null;
            const open = openText === l.origin;
            const items: MoreActionsItem[] = [];
            if (text !== null) {
              items.push({
                id: `text-${l.origin}`,
                label: l.origin === "instagram" ? t("femme.booking.share.bioText") : t("femme.booking.share.whatsappMessage"),
                icon: <IconText />,
                active: open,
                testId: `booking-share-text-toggle-${l.origin}`,
                onSelect: () => setOpenText(open ? null : l.origin),
              });
            }
            if (l.origin === "local") {
              items.push(
                {
                  id: "download",
                  label: t("femme.booking.share.download"),
                  icon: <IconDownload />,
                  disabled: !qrBlob,
                  testId: "booking-share-download",
                  onSelect: download,
                },
                {
                  id: "print",
                  label: t("femme.booking.share.print"),
                  icon: <IconPrint />,
                  disabled: !qrUrl,
                  testId: "booking-share-print",
                  onSelect: () => setPrintOpen(true),
                },
              );
            }
            return (
              <li key={l.origin} className="min-w-0" data-testid={`booking-share-link-row-${l.origin}`}>
                <div className={`grid min-w-0 items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5 ${ROW_GRID}`}>
                  <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-3">
                    <div
                      aria-hidden={l.origin !== "local"}
                      className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-lt text-xs font-extrabold text-primary"
                    >
                      {l.origin === "local" ? (
                        qrError ? null : qrUrl ? (
                          <img
                            src={qrUrl}
                            alt={t("femme.booking.share.qrAlt")}
                            width={40}
                            height={40}
                            className="h-10 w-10 bg-white p-0.5"
                            data-testid="booking-share-qr"
                          />
                        ) : (
                          <Spinner size="sm" label={t("femme.booking.share.qrLoading")} />
                        )
                      ) : (
                        ORIGIN_BADGE[l.origin] ?? origin.slice(0, 2)
                      )}
                    </div>
                    <span className="min-w-0 truncate text-sm font-bold text-ink">{origin}</span>
                  </div>
                  <div
                    className="col-span-2 row-start-2 min-w-0 truncate text-sm text-ink-2 min-[1600px]:col-span-1 min-[1600px]:pl-[3.25rem]"
                    title={l.url}
                    data-testid={`booking-share-link-${l.origin}`}
                  >
                    {l.url}
                  </div>
                  <div className="col-start-2 row-start-1 flex min-w-0 items-center justify-end gap-3 min-[1600px]:row-span-2 min-[1600px]:self-center">
                    {count > 0 ? (
                      <>
                        <div className="hidden h-2 w-12 overflow-hidden rounded-full bg-line min-[1600px]:block" aria-hidden>
                          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((count / maxCount) * 100)}%` }} />
                        </div>
                        <span
                          className="text-lg font-extrabold tabular-nums text-ink"
                          aria-label={t("femme.booking.share.bookingsAria", { count, origin })}
                          data-testid={`booking-share-count-${l.origin}`}
                        >
                          {count}
                        </span>
                      </>
                    ) : (
                      <span
                        className="text-sm text-ink-3 before:content-['—'] [&>span]:sr-only"
                        data-testid={`booking-share-none-${l.origin}`}
                      >
                        <span>{t("femme.booking.share.noBookings")}</span>
                      </span>
                    )}
                  </div>
                  <div className="col-span-2 row-start-3 flex min-w-0 items-center gap-2 min-[1600px]:contents">
                    <Button
                      type="button"
                      variant="outline"
                      className={`${ACTION_BUTTON} w-full whitespace-nowrap sm:w-auto min-[1600px]:col-start-3 min-[1600px]:row-span-2 min-[1600px]:row-start-1 min-[1600px]:w-full min-[1600px]:self-center`}
                      onClick={() => void copy(key, l.url)}
                      aria-label={t("femme.booking.share.copyLinkAria", { origin })}
                      data-testid={`booking-share-link-copy-${l.origin}`}
                    >
                      {copiedKey === key ? t("femme.booking.share.copied") : t("femme.booking.share.copyLink")}
                    </Button>
                    {items.length > 0 ? (
                      <div className="min-[1600px]:col-start-4 min-[1600px]:row-span-2 min-[1600px]:row-start-1 min-[1600px]:self-center">
                      <MoreActionsMenu
                        compact
                        label={t("femme.booking.share.moreActions", { origin })}
                        items={items}
                        open={menuOpen === l.origin}
                        onOpenChange={(o) => setMenuOpen(o ? l.origin : null)}
                        triggerTestId={`booking-share-more-${l.origin}`}
                        menuTestId={`booking-share-menu-${l.origin}`}
                      />
                      </div>
                    ) : null}
                  </div>
                </div>
                {l.origin === "local" && qrError ? (
                  <div className="px-4 pb-4 sm:px-5">
                    <Alert variant="destructive">
                      <p role="alert">{t("femme.booking.share.qrError")}</p>
                    </Alert>
                  </div>
                ) : null}
                {text !== null && open ? (
                  <div
                    id={`booking-share-text-panel-${l.origin}`}
                    className="flex min-w-0 flex-col gap-2 border-t border-line bg-primary-lt/40 p-4 sm:px-5"
                    data-testid={`booking-share-text-panel-${l.origin}`}
                  >
                    <label
                      htmlFor={`booking-share-text-${l.origin}`}
                      className="text-sm font-bold text-ink"
                    >
                      {l.origin === "instagram" ? t("femme.booking.share.instagramTitle") : t("femme.booking.share.whatsappTitle")}
                      <span className="sr-only"> · {l.origin === "instagram" ? t("femme.booking.share.textReady") : t("femme.booking.share.messageReady")}</span>
                    </label>
                    <Textarea
                      id={`booking-share-text-${l.origin}`}
                      value={text}
                      readOnly
                      rows={3}
                      data-testid={l.origin === "instagram" ? "booking-share-text" : "booking-share-whatsapp-text"}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className={ACTION_BUTTON}
                        onClick={() => void copy(`${l.origin}-text`, text)}
                        data-testid={l.origin === "instagram" ? "booking-share-copy" : "booking-share-whatsapp-copy"}
                      >
                        {copiedKey === `${l.origin}-text` ? t("femme.booking.share.copied") : t("femme.booking.share.copyText")}
                      </Button>
                      {l.origin === "whatsapp" ? (
                        <a
                          href={whatsappShareUrl(share.whatsappText)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-primary-md px-4 text-sm font-semibold text-ink hover:bg-primary-lt"
                          data-testid="booking-share-whatsapp"
                        >
                          {t("femme.booking.share.whatsapp")}
                        </a>
                      ) : null}
                      <Button type="button" variant="ghost" className={ACTION_BUTTON} onClick={() => setOpenText(null)}>
                        {t("femme.booking.share.closeText")}
                      </Button>
                    </div>
                    {l.origin === "whatsapp" ? <p className="text-sm text-ink-3">{t("femme.booking.share.whatsappHint")}</p> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        {anyEmpty && total > 0 ? (
          <p className="border-t border-line px-4 py-3 text-xs text-ink-3 sm:px-5" data-testid="booking-share-dash-note">
            {t("femme.booking.share.dashNote")}
          </p>
        ) : null}
        {direct > 0 ? (
          <p className="border-t border-line px-4 py-3 text-sm text-ink-3 sm:px-5" data-testid="booking-share-count-direct">
            {t("femme.booking.share.directNote", { count: direct })}
          </p>
        ) : null}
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
