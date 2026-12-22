import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Label, Select } from "@design-system";
import type { GroupView, RatesView } from "../../api/commissions";
import { ACTION_BUTTON } from "../../components/actionButtons";
import { formatPercent } from "./common";
import { allRateItems, resolveRate } from "./ruleMath";

const GROUPS = "/app/commissions/configurar/grupos";
const RATES = "/app/commissions/configurar/comisiones";
const SHOWN = 3;

export type LadderProfessional = { id: number; name: string };

function LadderCard({
  n,
  title,
  help,
  big,
  rows,
  more,
  action,
  testId,
}: {
  n: number;
  title: string;
  help: string;
  big: string;
  rows: ReactNode;
  more?: string;
  action: ReactNode;
  testId: string;
}) {
  return (
    <section className="flex min-w-0 flex-1 basis-56 flex-col gap-2 rounded-card border border-line bg-surface px-4 pb-4 pt-3.5" data-testid={testId}>
      <h3 className="flex items-center gap-2 font-heading text-base font-extrabold text-ink">
        <span aria-hidden className="inline-flex size-[26px] flex-none items-center justify-center rounded-full bg-primary text-[13px] font-extrabold text-white">
          {n}
        </span>
        {title}
      </h3>
      <p className="text-[13px] leading-snug text-ink-3">{help}</p>
      <p className="font-heading text-2xl font-extrabold text-ink" data-testid={`${testId}-count`}>
        {big}
      </p>
      <div className="flex flex-col">{rows}</div>
      {more && <p className="text-[13px] text-ink-3">{more}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">{action}</div>
    </section>
  );
}

const rowCls = "flex items-center justify-between gap-2 border-t border-line py-1.5 text-sm text-ink first:border-t-0";

/**
 * Step 2 of «Configurar» (HU-COM-34): the three layers of a commission in the order they apply — group, a service
 * with its own %, a professional paid differently — with how many rules each has, and «Probá un caso» to see which
 * rule decides what a given professional earns on a given service.
 */
export function RulesLadder({
  groups,
  rates,
  professionals,
  primary,
  missing,
}: {
  groups: GroupView[] | null;
  rates: RatesView | null;
  professionals: LadderProfessional[];
  primary: boolean;
  missing: number;
}) {
  const { t } = useTranslation();
  const items = useMemo(() => (rates ? allRateItems(rates) : []), [rates]);
  const ownItems = items.filter((i) => i.ownPercent !== null);
  const proRules = items.flatMap((i) => i.exceptions.map((e) => ({ key: `${i.serviceId}-${e.professionalId}`, pro: e.professionalName, item: i.name, percent: e.percent })));

  const none = t("femme.commissions.config.ladder.none");
  const more = (n: number) => (n > SHOWN ? t("femme.commissions.config.ladder.more", { count: n - SHOWN }) : undefined);

  return (
    <div className="flex flex-col gap-3.5 px-4 pb-[18px] pt-4 sm:px-5" data-testid="config-ladder">
      <p className="text-sm text-ink-2">{t("femme.commissions.config.ladder.intro")}</p>
      {missing > 0 && <p className="text-sm text-ink-2" data-testid="config-ladder-missing">{t("femme.commissions.config.step2.intro", { count: missing })}</p>}
      <div className="flex flex-col gap-2 md:flex-row md:items-stretch">
        <LadderCard
          n={1}
          testId="config-ladder-group"
          title={t("femme.commissions.config.ladder.group.title")}
          help={t("femme.commissions.config.ladder.group.help")}
          big={groups && groups.length > 0 ? t("femme.commissions.config.ladder.group.count", { count: groups.length }) : none}
          rows={
            groups && groups.length > 0
              ? groups.map((g) => (
                  <Link
                    key={g.id}
                    to={`${RATES}?q=${encodeURIComponent(g.name)}`}
                    data-testid="config-group-chip"
                    data-missing={g.percent === null}
                    className={`${rowCls} min-h-9 ${g.percent === null ? "text-warning" : ""}`}
                  >
                    <span className="min-w-0 truncate font-semibold">{g.name}</span>{" "}
                    <span className={`flex-none font-extrabold ${g.percent === null ? "" : "text-ink-2"}`}>
                      {g.percent === null ? t("femme.commissions.workspace.noPercent") : formatPercent(g.percent)}
                    </span>
                  </Link>
                ))
              : null
          }
          action={
            <>
              <Link to={RATES} data-testid="config-step-2-link">
                <Button type="button" variant={primary ? "primary" : "secondary"} className={ACTION_BUTTON}>
                  {t("femme.commissions.config.step2.open")}
                </Button>
              </Link>
              <Link to={GROUPS} data-testid="config-step-2-order-link" className="inline-flex min-h-11 items-center text-sm font-extrabold text-primary">
                {t("femme.commissions.config.step2.order")}
              </Link>
            </>
          }
        />
        <span aria-hidden className="hidden flex-none items-center text-ink-3 md:flex">
          →
        </span>
        <LadderCard
          n={2}
          testId="config-ladder-service"
          title={t("femme.commissions.config.ladder.service.title")}
          help={t("femme.commissions.config.ladder.service.help")}
          big={rates ? (ownItems.length > 0 ? t("femme.commissions.config.ladder.service.count", { count: ownItems.length }) : none) : "…"}
          rows={ownItems.slice(0, SHOWN).map((i) => (
            <div key={i.serviceId} className={rowCls} data-testid="config-ladder-service-row">
              <span className="min-w-0 truncate">{i.name}</span>
              <span className="flex-none rounded-full bg-warning-lt px-2.5 py-0.5 text-[13px] font-extrabold text-warning">{formatPercent(i.ownPercent)}</span>
            </div>
          ))}
          more={more(ownItems.length)}
          action={
            <Link to={`${GROUPS}?tab=exceptions`} data-testid="config-exceptions-link" className="inline-flex">
              <Button type="button" variant="secondary" className={ACTION_BUTTON}>
                {t("femme.commissions.config.ladder.seeAdd")}
              </Button>
            </Link>
          }
        />
        <span aria-hidden className="hidden flex-none items-center text-ink-3 md:flex">
          →
        </span>
        <LadderCard
          n={3}
          testId="config-ladder-pro"
          title={t("femme.commissions.config.ladder.pro.title")}
          help={t("femme.commissions.config.ladder.pro.help")}
          big={rates ? (proRules.length > 0 ? t("femme.commissions.config.ladder.pro.count", { count: proRules.length }) : none) : "…"}
          rows={proRules.slice(0, SHOWN).map((r) => (
            <div key={r.key} className={rowCls} data-testid="config-ladder-pro-row">
              <span className="min-w-0 truncate">
                {r.pro} · {r.item}
              </span>
              <span className="flex-none rounded-full bg-primary-lt px-2.5 py-0.5 text-[13px] font-extrabold text-primary">{formatPercent(r.percent)}</span>
            </div>
          ))}
          more={more(proRules.length)}
          action={
            <Link to="/app/commissions/equipo" data-testid="config-pro-rules-link" className="inline-flex">
              <Button type="button" variant="secondary" className={ACTION_BUTTON}>
                {t("femme.commissions.config.ladder.seeAdd")}
              </Button>
            </Link>
          }
        />
      </div>
      <p className="text-[13px] text-ink-3" data-testid="config-ladder-cost-hint">
        {t("femme.commissions.config.ladder.costHint")}
      </p>
      {rates && items.length > 0 && <RateTester rates={rates} professionals={professionals} />}
    </div>
  );
}


/** «Probá un caso»: pick a service and a professional; shows the rules that apply and which one wins. */
function RateTester({ rates, professionals }: { rates: RatesView; professionals: LadderProfessional[] }) {
  const { t } = useTranslation();
  const items = useMemo(() => [...allRateItems(rates)].sort((a, b) => a.name.localeCompare(b.name, "es")), [rates]);
  // First case shown: a service where somebody is paid differently, so the example already tells something.
  const sample = items.find((i) => i.exceptions.length > 0) ?? items[0];
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [professionalId, setProfessionalId] = useState<string | null>(null);

  const svc = serviceId ?? String(sample.serviceId);
  const pro = professionalId ?? (serviceId === null ? String(sample.exceptions[0]?.professionalId ?? "") : "");
  const result = resolveRate(rates, Number(svc), pro === "" ? null : Number(pro));
  const names = new Map(professionals.map((p) => [p.id, p.name]));
  for (const i of items) for (const e of i.exceptions) names.set(e.professionalId, e.professionalName);
  const options = [...names.entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));

  return (
    <section className="flex flex-col gap-3 rounded-card border border-primary/40 bg-primary-lt px-4 py-3.5" data-testid="config-tester">
      <h3 className="font-heading text-[15px] font-extrabold text-primary-dk">{t("femme.commissions.config.ladder.tester.title")}</h3>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <Label htmlFor="config-tester-service">{t("femme.commissions.config.ladder.tester.service")}</Label>
          <Select id="config-tester-service" value={svc} data-testid="config-tester-service" onChange={(e) => setServiceId(e.target.value)}>
            {items.map((i) => (
              <option key={i.serviceId} value={i.serviceId}>
                {i.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="min-w-0 flex-1 basis-56">
          <Label htmlFor="config-tester-pro">{t("femme.commissions.config.ladder.tester.pro")}</Label>
          <Select id="config-tester-pro" value={pro} data-testid="config-tester-pro" onChange={(e) => setProfessionalId(e.target.value)}>
            <option value="">{t("femme.commissions.config.ladder.tester.anyone")}</option>
            {options.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {result && (
        <div className="flex flex-col gap-1.5" data-testid="config-tester-result" data-layer={result.winner.layer} data-percent={result.winner.percent}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm">
            {result.steps.map((s, idx) => (
              <span key={s.layer} className="inline-flex items-center gap-2">
                {idx > 0 && <span aria-hidden className="text-ink-3">→</span>}
                <span
                  data-testid={`config-tester-step-${s.layer}`}
                  data-winner={s === result.winner}
                  className={s === result.winner ? "rounded-full bg-primary px-3 py-1 font-extrabold text-white" : "text-ink-3"}
                >
                  {t(`femme.commissions.config.ladder.layer.${s.layer}`)} {formatPercent(s.percent)}
                </span>
              </span>
            ))}
            <span className="ml-auto font-heading text-lg font-extrabold text-ink" data-testid="config-tester-pays">
              {t("femme.commissions.config.ladder.tester.pays", { percent: formatPercent(result.winner.percent) })}
            </span>
          </div>
          <p className="text-[13px] text-ink-2" data-testid="config-tester-why">
            {t(`femme.commissions.config.ladder.tester.why.${result.winner.layer}`, { name: result.winner.name })}
          </p>
        </div>
      )}
    </section>
  );
}
