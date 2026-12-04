import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Checkbox, Input, Label, Select, Spinner, Text, Textarea } from "@design-system";
import {
  addPatchTest,
  ALLERGEN_CODES,
  ALLERGY_NOTES_MAX,
  getAllergies,
  listPatchTests,
  PATCH_NOTES_MAX,
  PATCH_PRODUCT_MAX,
  PATCH_REASON_MAX,
  saveAllergies,
  voidPatchTest,
  type AllergenCode,
  type AllergyView,
  type PatchResult,
  type PatchTest,
} from "../api/patchTests";
import { translateApiError } from "../api/parseApiErrorMessage";
import { useDateLocale } from "../i18n/dateLocale";
import { formatParaguayDate } from "../lib/paraguayDateTime";
import { ACTION_BUTTON } from "./actionButtons";
import { FieldValidationError } from "./FieldValidationError";

const todayYmd = () => new Date().toISOString().slice(0, 10);

type Props = {
  clientId: number;
  /** An inactive client: both lists are visible, nothing can be added. */
  readOnly: boolean;
  /** Called after any change so the alert banner asks again. */
  onChanged: () => void;
};

/**
 * HU-FTE-06 criterios 1 y 2: the client's allergies (quick list + free text + survey date) and the
 * patch tests (append-only: a mistake is marked «cargado por error» with a reason). Health data
 * (RT-08): administrator and professional see and register it; it never leaves this screen.
 */
export function ClientHealthSection({ clientId, readOnly, onChanged }: Props) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const [allergy, setAllergy] = useState<AllergyView | null>(null);
  const [codes, setCodes] = useState<AllergenCode[]>([]);
  const [notes, setNotes] = useState("");
  const [tests, setTests] = useState<PatchTest[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [allergyMsg, setAllergyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // New test form.
  const [date, setDate] = useState(todayYmd);
  const [product, setProduct] = useState("");
  const [result, setResult] = useState<PatchResult>("NEGATIVE");
  const [testNotes, setTestNotes] = useState("");
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // «Cargado por error».
  const [voidingId, setVoidingId] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);

  const applyAllergy = useCallback((a: AllergyView) => {
    setAllergy(a);
    setCodes(a.allergens);
    setNotes(a.notes ?? "");
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getAllergies(clientId), listPatchTests(clientId)])
      .then(([a, list]) => {
        if (cancelled) return;
        applyAllergy(a);
        setTests(list);
        setLoadError(null);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(translateApiError(e, t, "femme.apiErrors.GENERIC"));
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, applyAllergy, t]);

  if (loadError) return <Alert variant="destructive">{loadError}</Alert>;
  if (!allergy || !tests) return <Spinner size="sm" />;

  const notesTooLong = notes.length > ALLERGY_NOTES_MAX;

  async function onSaveAllergies(e: FormEvent) {
    e.preventDefault();
    setAllergyMsg(null);
    if (notesTooLong) return;
    setSaving(true);
    try {
      applyAllergy(await saveAllergies(clientId, { allergens: codes, notes: notes.trim() === "" ? null : notes }));
      setAllergyMsg({ ok: true, text: t("femme.patch.health.allergiesSaved") });
      onChanged();
    } catch (err) {
      setAllergyMsg({ ok: false, text: translateApiError(err, t, "femme.apiErrors.GENERIC") });
    } finally {
      setSaving(false);
    }
  }

  async function onAddTest(e: FormEvent) {
    e.preventDefault();
    setTestMsg(null);
    const errs: Record<string, string> = {};
    if (!date) errs.date = t("femme.patch.health.errors.dateRequired");
    else if (date > todayYmd()) errs.date = t("femme.patch.health.errors.dateFuture");
    if (product.trim() === "") errs.product = t("femme.patch.health.errors.productRequired");
    else if (product.trim().length > PATCH_PRODUCT_MAX) errs.product = t("femme.patch.health.errors.productTooLong");
    if (testNotes.length > PATCH_NOTES_MAX) errs.notes = t("femme.patch.health.errors.notesTooLong", { max: PATCH_NOTES_MAX });
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setSaving(true);
    try {
      await addPatchTest(clientId, {
        performedOn: date,
        product: product.trim(),
        result,
        notes: testNotes.trim() === "" ? null : testNotes,
      });
      setTests(await listPatchTests(clientId));
      setProduct("");
      setTestNotes("");
      setResult("NEGATIVE");
      setDate(todayYmd());
      setTestMsg({ ok: true, text: t("femme.patch.health.testSaved") });
      onChanged();
    } catch (err) {
      setTestMsg({ ok: false, text: translateApiError(err, t, "femme.apiErrors.GENERIC") });
    } finally {
      setSaving(false);
    }
  }

  async function onVoid(testId: number) {
    if (reason.trim() === "" || reason.trim().length > PATCH_REASON_MAX) {
      setReasonError(t("femme.patch.health.errors.reasonRequired"));
      return;
    }
    setReasonError(null);
    setSaving(true);
    try {
      await voidPatchTest(clientId, testId, reason.trim());
      setTests(await listPatchTests(clientId));
      setVoidingId(null);
      setReason("");
      onChanged();
    } catch (err) {
      setReasonError(translateApiError(err, t, "femme.apiErrors.GENERIC"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="flex flex-col gap-5" data-testid="client-health" aria-labelledby="client-health-title">
      <h3 id="client-health-title" className="m-0 font-heading text-base font-extrabold text-ink">
        {t("femme.patch.health.title")}
      </h3>
      {readOnly ? <Alert variant="info">{t("femme.patch.health.inactive")}</Alert> : null}

      <form className="flex flex-col gap-3" onSubmit={(e) => void onSaveAllergies(e)} data-testid="allergy-form">
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-sm font-semibold text-ink">{t("femme.patch.health.allergies")}</legend>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {ALLERGEN_CODES.map((code) => (
              <label key={code} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
                <Checkbox
                  data-testid={`allergy-code-${code}`}
                  checked={codes.includes(code)}
                  disabled={readOnly || saving}
                  onChange={(e) => {
                    setCodes((c) => (e.target.checked ? [...c, code] : c.filter((x) => x !== code)));
                    setAllergyMsg(null);
                  }}
                />
                {t(`femme.patch.health.allergyCodes.${code}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1">
          <Label htmlFor="allergy-notes">{t("femme.patch.health.notes")}</Label>
          <Textarea
            id="allergy-notes"
            rows={3}
            value={notes}
            disabled={readOnly || saving}
            invalid={notesTooLong}
            aria-describedby={notesTooLong ? "allergy-notes-err" : undefined}
            onChange={(e) => {
              setNotes(e.target.value);
              setAllergyMsg(null);
            }}
          />
          <Text variant="muted" className="text-xs">
            {t("femme.patch.health.notesCount", { count: notes.length, max: ALLERGY_NOTES_MAX })}
          </Text>
          {notesTooLong ? (
            <FieldValidationError id="allergy-notes-err">
              {t("femme.patch.health.notesTooLong", { max: ALLERGY_NOTES_MAX })}
            </FieldValidationError>
          ) : null}
        </div>
        <Text variant="muted" className="text-sm" data-testid="allergy-surveyed">
          {allergy.surveyedOn
            ? t("femme.patch.health.surveyedOn", { date: formatParaguayDate(`${allergy.surveyedOn}T12:00:00Z`, dateLocale) })
            : t("femme.patch.health.neverSurveyed")}
        </Text>
        {allergyMsg ? (
          <Alert variant={allergyMsg.ok ? "success" : "destructive"} data-testid="allergy-message">
            {allergyMsg.text}
          </Alert>
        ) : null}
        {!readOnly ? (
          <div className="flex justify-end">
            <Button type="submit" className={ACTION_BUTTON} disabled={saving || notesTooLong} data-testid="allergy-save">
              {t("femme.patch.health.saveAllergies")}
            </Button>
          </div>
        ) : null}
      </form>

      <div className="flex flex-col gap-3" data-testid="patch-tests">
        <h4 className="m-0 text-sm font-semibold text-ink">{t("femme.patch.health.tests")}</h4>
        {tests.length === 0 ? (
          <Text variant="muted" data-testid="patch-tests-empty">
            {t("femme.patch.health.noTests")}
          </Text>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {tests.map((p) => (
              <li
                key={p.id}
                data-testid="patch-test-row"
                data-result={p.result}
                data-voided={p.voided ? "true" : "false"}
                className="flex min-w-0 flex-col gap-1 rounded-card border border-line bg-surface p-3 text-sm text-ink"
              >
                <p className={`m-0 font-semibold ${p.voided ? "line-through opacity-70" : ""}`}>
                  {formatParaguayDate(`${p.performedOn}T12:00:00Z`, dateLocale)} · {p.product} ·{" "}
                  {t(`femme.patch.health.results.${p.result}`)}
                </p>
                {p.notes ? <p className="m-0">{p.notes}</p> : null}
                {p.createdByName ? (
                  <p className="m-0 text-ink-3">{t("femme.patch.health.by", { name: p.createdByName })}</p>
                ) : null}
                {p.voided ? (
                  <p className="m-0 font-medium text-danger" data-testid="patch-test-voided">
                    {t("femme.patch.health.voidedLabel")}
                    {p.voidReason ? ` · ${t("femme.patch.health.voidedReason", { reason: p.voidReason })}` : ""}
                  </p>
                ) : !readOnly ? (
                  voidingId === p.id ? (
                    <div className="flex flex-col gap-2">
                      <Label htmlFor={`void-reason-${p.id}`}>{t("femme.patch.health.voidReason")}</Label>
                      <Input
                        id={`void-reason-${p.id}`}
                        value={reason}
                        placeholder={t("femme.patch.health.voidReasonPlaceholder")}
                        invalid={!!reasonError}
                        aria-describedby={reasonError ? `void-reason-err-${p.id}` : undefined}
                        onChange={(e) => setReason(e.target.value)}
                      />
                      {reasonError ? (
                        <FieldValidationError id={`void-reason-err-${p.id}`}>{reasonError}</FieldValidationError>
                      ) : null}
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" className={ACTION_BUTTON} disabled={saving} data-testid="patch-test-void-confirm" onClick={() => void onVoid(p.id)}>
                          {t("femme.patch.health.voidConfirm")}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          className={ACTION_BUTTON}
                          onClick={() => {
                            setVoidingId(null);
                            setReason("");
                            setReasonError(null);
                          }}
                        >
                          {t("femme.patch.health.cancel")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="min-h-11 self-start font-bold text-primary underline"
                      data-testid="patch-test-void"
                      onClick={() => {
                        setVoidingId(p.id);
                        setReason("");
                        setReasonError(null);
                      }}
                    >
                      {t("femme.patch.health.voidTest")}
                    </button>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {!readOnly ? (
          <form className="flex flex-col gap-3 rounded-card border border-line p-3" onSubmit={(e) => void onAddTest(e)} data-testid="patch-test-form">
            <h4 className="m-0 text-sm font-semibold text-ink">{t("femme.patch.health.addTest")}</h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="patch-test-date">{t("femme.patch.health.date")}</Label>
                <Input
                  id="patch-test-date"
                  type="date"
                  value={date}
                  max={todayYmd()}
                  invalid={!!formErrors.date}
                  aria-describedby={formErrors.date ? "patch-test-date-err" : undefined}
                  onChange={(e) => setDate(e.target.value)}
                />
                {formErrors.date ? <FieldValidationError id="patch-test-date-err">{formErrors.date}</FieldValidationError> : null}
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="patch-test-result">{t("femme.patch.health.result")}</Label>
                <Select id="patch-test-result" value={result} onChange={(e) => setResult(e.target.value as PatchResult)}>
                  {(["NEGATIVE", "POSITIVE", "PENDING"] as const).map((r) => (
                    <option key={r} value={r}>
                      {t(`femme.patch.health.results.${r}`)}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="patch-test-product">{t("femme.patch.health.product")}</Label>
              <Input
                id="patch-test-product"
                value={product}
                placeholder={t("femme.patch.health.productPlaceholder")}
                invalid={!!formErrors.product}
                aria-describedby={formErrors.product ? "patch-test-product-err" : undefined}
                onChange={(e) => setProduct(e.target.value)}
              />
              {formErrors.product ? <FieldValidationError id="patch-test-product-err">{formErrors.product}</FieldValidationError> : null}
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="patch-test-notes">{t("femme.patch.health.testNotes")}</Label>
              <Textarea
                id="patch-test-notes"
                rows={2}
                value={testNotes}
                invalid={!!formErrors.notes}
                aria-describedby={formErrors.notes ? "patch-test-notes-err" : undefined}
                onChange={(e) => setTestNotes(e.target.value)}
              />
              {formErrors.notes ? <FieldValidationError id="patch-test-notes-err">{formErrors.notes}</FieldValidationError> : null}
            </div>
            {testMsg ? (
              <Alert variant={testMsg.ok ? "success" : "destructive"} data-testid="patch-test-message">
                {testMsg.text}
              </Alert>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" className={ACTION_BUTTON} disabled={saving} data-testid="patch-test-add">
                {t("femme.patch.health.saveTest")}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </section>
  );
}
