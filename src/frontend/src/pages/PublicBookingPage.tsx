import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { Alert, Button, Card, Heading, Spinner, Text, ThemeToggle } from "@design-system";
import { fetchPublicBooking, publicImageUrl, type PublicBookingInfo } from "../api/publicBooking";
import { useTenantSkin } from "../hooks/useTenantSkin";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { PublicBookingImage } from "../components/PublicBookingImage";
import { PublicBookingPicker } from "../components/PublicBookingPicker";

type State =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; info: PublicBookingInfo };

/**
 * `/r/:slug` — a salon's public booking page (no login). RSV A0 is the skeleton: it resolves the
 * salon by its address and shows either its name or the one neutral «link not available» page, which
 * is identical for an unknown address, a salon with the feature off, suspended or not accepting
 * bookings (RT-01). When the salon is open it shows its name and the service / professional / day /
 * time pickers (A3); confirming the booking arrives with A4. The language and light/dark toggles are
 * always available.
 */
export default function PublicBookingPage() {
  const { t } = useTranslation();
  const { slug = "" } = useParams<{ slug: string }>();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: "loading" });
    fetchPublicBooking(slug, controller.signal)
      .then((info) => setState({ kind: "ready", info }))
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setState({ kind: "error" });
      });
    return () => controller.abort();
  }, [slug, attempt]);

  const available = state.kind === "ready" && state.info.available;
  const name = state.kind === "ready" ? state.info.businessName : undefined;
  // HU-RSV-03 criterio 2: the page wears the salon's skin (only while it is open).
  useTenantSkin(available && state.kind === "ready" ? state.info.skin : null);

  useEffect(() => {
    document.title = available && name ? name : t("femme.publicBooking.documentTitle");
  }, [available, name, t]);

  return (
    <main className="min-h-screen min-w-0 bg-page p-4">
      <div className="mx-auto flex w-full min-w-0 max-w-2xl flex-col gap-4">
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2" data-testid="public-booking-toolbar">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>

        <Card className="w-full min-w-0 p-6" data-testid="public-booking-card">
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

          {state.kind === "ready" && !state.info.available ? (
            <div className="flex flex-col gap-2" data-testid="public-booking-unavailable">
              <Heading as="h1" className="text-xl">
                {t("femme.publicBooking.unavailableTitle")}
              </Heading>
              <Text>{t("femme.publicBooking.unavailableBody")}</Text>
            </div>
          ) : null}

          {available && state.kind === "ready" ? (
            <div className="flex min-w-0 flex-col gap-6" data-testid="public-booking-open">
              <header className="flex min-w-0 flex-col gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  {state.info.hasLogo && slug ? (
                    <PublicBookingImage
                      src={publicImageUrl(slug, "logo")}
                      alt={t("femme.publicBooking.logoAlt", { name })}
                      className="max-h-16 w-auto max-w-[8rem] rounded-card object-contain"
                      testId="public-booking-logo"
                      fallback={null}
                    />
                  ) : null}
                  <Heading as="h1" className="min-w-0 break-words text-2xl" data-testid="public-booking-name">
                    {name}
                  </Heading>
                </div>
                {state.info.welcomeMessage ? (
                  <Text className="whitespace-pre-line break-words" data-testid="public-booking-welcome">
                    {state.info.welcomeMessage}
                  </Text>
                ) : null}
                {state.info.address ? (
                  <Text variant="muted" className="break-words" data-testid="public-booking-address">
                    {t("femme.publicBooking.address", { address: state.info.address })}
                  </Text>
                ) : null}
                {state.info.phone ? (
                  <Text variant="muted" className="break-words" data-testid="public-booking-phone">
                    {t("femme.publicBooking.phone", { phone: state.info.phone })}
                  </Text>
                ) : null}
              </header>
              <PublicBookingPicker slug={slug} info={state.info} />
            </div>
          ) : null}
        </Card>
      </div>
    </main>
  );
}
