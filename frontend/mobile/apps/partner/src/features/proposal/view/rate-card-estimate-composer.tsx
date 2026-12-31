// Ported from frontend/apps/partner/features/proposal/view/rate-card-estimate-composer.tsx
// (the shell: state, autosave, the server preview, Send's gate, the sheets). The five steps are
// in ./rate-card/, the shared controls in ./rate-card/parts.tsx.
import { ApiRequestError } from "@vsolve/api-client";
import { Spinner, Text, useActionBarLayout, useT } from "@vsolve/mobile-ui";
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { BackHandler, ScrollView, View } from "react-native";

import type { BriefLine } from "@/features/enquiry/model/wire";
import { usePriceBook } from "@/features/price-book/queries";

import {
  CHARGE_OPTIONS,
  EMPTY_COMMERCIAL_ESTIMATE,
  addMaterial,
  applyQuickSet,
  catalogueLabourLine,
  catalogueLineId,
  checkBand,
  commercialEstimateFingerprint,
  hasCommercialEstimateErrors,
  loadCommercialEstimate,
  materialFulfilmentFields,
  removeMaterial,
  resolveMaterialList,
  saveCommercialEstimate,
  setCatalogueQuantity,
  setMaterialQuantity,
  toCommercialPreviewRequest,
  validateCommercialEstimate,
  withAutoText,
  withTemplateInstallments,
  type ChargeCode,
  type CommercialEstimateDraft,
  type MaterialListLineDraft,
  type PriceBookEntry,
  type ProposalRequest,
} from "../model/commercial-estimate-draft";
import {
  isCustomTitleScreened,
  isRateCardUnavailable,
  isRateOutsideBand,
  refusedLineOf,
  useProposalFinancialPreview,
} from "../queries";
import { EstimatePreviewSheet } from "./estimate-preview-sheet";
import { ItemsStep, CustomItemSheet } from "./rate-card/items-step";
import { LabourStep, CustomLabourSheet } from "./rate-card/labour-step";
import { MaterialsStep, MaterialSheet } from "./rate-card/materials-step";
import { ModeStep } from "./rate-card/mode-step";
import { RateSheet, StepDock, StepHeader, type LineRefusal, type Step } from "./rate-card/parts";
import { ReviewStep } from "./rate-card/review-step";
import { TermsStep } from "./rate-card/terms-step";

export type { LineRefusal } from "./rate-card/parts";

/**
 * The on-site estimate in five taps (contract 1.48.0).
 *
 * 1. Says how they price: per point, or people x days.
 * 2. Taps the work from their own rate card, or names something the catalogue lacks.
 * 3. Corrects the customer's shopping list, which the server built from the tapped items'
 *    recipes. No prices: materials are the customer's to buy.
 * 4. Taps the terms: what is not included, the guarantee, how long the price holds, and how
 *    the customer pays it.
 * 5. Reads the server-checked total, previews the customer's page, sends.
 *
 * The body that goes to `POST /proposals/` is the one the server's own preview just priced:
 * `previewIsCurrent` gates Send. No effect writes state: the shopping list is derived on every
 * render through `resolveMaterialList`, and installments are re-allocated inside the same
 * `update` that changed the amount they split.
 */

export interface RateCardEstimateComposerProps {
  readonly invitationId: string;
  readonly siteVisitId: string;
  readonly serviceName: string;
  readonly brief: readonly BriefLine[];
  /** The enquiry's trade: narrows the rate card to one catalogue. */
  readonly pricingSkillCode: string;
  readonly materialFulfilmentMode: "CUSTOMER_PROCURES" | "PARTNER_TURNKEY";
  readonly visitCompleted: boolean;
  /** Current submitted revision, used only when no autosaved revision draft exists. */
  readonly initialDraft: CommercialEstimateDraft | null;
  readonly isSubmitting: boolean;
  /** The last refusal from Send, for the line-level codes. */
  readonly submitError: unknown;
  readonly onSend: (request: ProposalRequest) => void;
  readonly onExit?: () => void;
  readonly notice?: ReactNode;
}

type SheetState =
  | { readonly kind: "rate"; readonly entry: PriceBookEntry }
  | { readonly kind: "custom-item" }
  | { readonly kind: "custom-item-rate"; readonly lineId: string }
  | { readonly kind: "custom-labour" }
  | { readonly kind: "labour-rate"; readonly lineId: string }
  | { readonly kind: "material" }
  | { readonly kind: "charge"; readonly code: ChargeCode };

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [delay, value]);
  return debounced;
}

export function RateCardEstimateComposer({
  invitationId,
  siteVisitId,
  serviceName,
  brief,
  pricingSkillCode,
  materialFulfilmentMode,
  visitCompleted,
  initialDraft,
  isSubmitting,
  submitError,
  onSend,
  notice,
  onExit,
}: RateCardEstimateComposerProps) {
  const t = useT();
  const { sticky } = useActionBarLayout();
  const partnerTurnkey = materialFulfilmentMode === "PARTNER_TURNKEY";
  const [draft, setDraft] = useState<CommercialEstimateDraft>(() =>
    withTemplateInstallments(initialDraft ?? EMPTY_COMMERCIAL_ESTIMATE),
  );
  const [step, setStep] = useState<Step>(() => (draft.mode === null ? 1 : 2));
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const idCounter = useRef(0);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);

  // The saved draft loads asynchronously on a phone. Until it has, autosave stays off so the
  // starting draft cannot overwrite it, and a saved draft that arrives after the vendor
  // started editing never replaces what they did.
  const [restored, setRestored] = useState(false);
  const touched = useRef(false);
  useEffect(() => {
    let active = true;
    void loadCommercialEstimate(invitationId).then((saved) => {
      if (!active) return;
      if (saved !== null && !touched.current) {
        const next = withTemplateInstallments(saved);
        setDraft(next);
        setStep(next.mode === null ? 1 : 2);
      }
      setRestored(true);
    });
    return () => {
      active = false;
    };
  }, [invitationId]);

  function id(kind: string): string {
    idCounter.current += 1;
    return `${kind}-${Date.now()}-${idCounter.current}`;
  }

  /** Every write goes through here so the template split never drifts from the amount. */
  function update(change: (current: CommercialEstimateDraft) => CommercialEstimateDraft) {
    touched.current = true;
    setDraft((current) => withTemplateInstallments(change(current)));
  }

  useEffect(() => {
    if (!restored) return;
    void saveCommercialEstimate(invitationId, draft);
  }, [draft, invitationId, restored]);

  // A new step starts at its top; the phone's back button goes a step back before it leaves.
  useEffect(() => {
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [step]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (step === 1) return false;
      setStep((step - 1) as Step);
      return true;
    });
    return () => subscription.remove();
  }, [step]);

  const priceBook = usePriceBook(undefined, pricingSkillCode);
  const entries = useMemo(() => priceBook.data?.items ?? [], [priceBook.data]);

  const errors = useMemo(() => validateCommercialEstimate(draft, t), [draft, t]);
  const previewBody = useMemo(() => {
    if (hasCommercialEstimateErrors(errors)) return null;
    return toCommercialPreviewRequest({ invitationId, siteVisitId, draft });
  }, [draft, errors, invitationId, siteVisitId]);
  const currentFingerprint =
    previewBody === null ? "incomplete" : commercialEstimateFingerprint(previewBody);
  const debouncedPreview = useDebounced(
    previewBody === null ? null : { body: previewBody, fingerprint: currentFingerprint },
    450,
  );
  const preview = useProposalFinancialPreview({
    invitationId,
    fingerprint: debouncedPreview?.fingerprint ?? "incomplete",
    body: debouncedPreview?.body ?? null,
    keepPrevious: true,
  });
  const previewIsCurrent =
    preview.data !== undefined &&
    !preview.isPlaceholderData &&
    debouncedPreview !== null &&
    debouncedPreview.fingerprint === currentFingerprint;

  const suggested = useMemo<readonly MaterialListLineDraft[]>(
    () =>
      (partnerTurnkey
        ? (preview.data?.suggested_included_supply_list ?? [])
        : (preview.data?.suggested_material_list ?? [])
      ).map((row) => ({
        title: row.title,
        spec: row.spec ?? "",
        unit: row.unit ?? "",
        quantity: row.quantity,
        note: row.note ?? "",
      })),
    [partnerTurnkey, preview.data],
  );
  const materialList = useMemo(() => resolveMaterialList(suggested, draft), [suggested, draft]);

  const lineRefusal = describeLineRefusal(submitError ?? preview.error, draft);
  const rateCardUnavailable = isRateCardUnavailable(preview.error) || isRateCardUnavailable(submitError);

  const linesReady =
    draft.mode !== null &&
    !Object.keys(errors).some((key) => key === "lines" || key.startsWith("item-") || key.startsWith("labour-"));

  function send() {
    if (hasCommercialEstimateErrors(errors) || !previewIsCurrent || previewBody === null) return;
    onSend({
      ...previewBody,
      ...materialFulfilmentFields(materialFulfilmentMode, materialList, draft.materialBrandTier),
    });
  }

  // What is still missing on this step, in the vendor's words. Naming it is the whole point
  // of refusing Continue.
  const blockers = stepBlockers({ t, step, draft, linesReady, materialList });
  const canContinue = blockers.length === 0;

  if (!restored) {
    return (
      <View className="flex-1 items-center justify-center">
        <Spinner />
      </View>
    );
  }

  const dock = (
    <StepDock
      step={step}
      canContinue={canContinue}
      blockers={blockers}
      draft={draft}
      previewIsCurrent={previewIsCurrent}
      blocked={hasCommercialEstimateErrors(errors)}
      isSubmitting={isSubmitting}
      onContinue={() => setStep((step + 1) as Step)}
      onPreview={() => setPreviewing(true)}
      onSend={send}
    />
  );
  return (
    <View className="mx-auto w-full max-w-3xl flex-1">
      <View className="bg-surface px-4 py-2">
        <StepHeader
          step={step}
          partnerTurnkey={partnerTurnkey}
          onBack={step === 1 ? onExit ?? null : () => setStep((step - 1) as Step)}
        />
      </View>
      <ScrollView
        ref={scroller}
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pb-6 pt-2"
        keyboardShouldPersistTaps="handled"
      >
        <Text className="text-sm text-text-secondary">
          {[serviceName, ...brief.map((line) => line.value.trim()), visitCompleted ? t("proposal.ratecard.visitDone") : ""].filter(Boolean).join(" · ")}
        </Text>
        {notice}

        {step === 1 ? (
          <ModeStep
            value={draft.mode}
            partnerTurnkey={partnerTurnkey}
            onChange={(mode) => update((current) => ({ ...current, mode }))}
          />
        ) : null}

        {step === 2 && draft.mode === "ITEM_WISE" ? (
          <ItemsStep
            draft={draft}
            entries={entries}
            loading={priceBook.isPending}
            loadError={priceBook.isError ? priceBook.error : null}
            onRetry={() => void priceBook.refetch()}
            rateCardUnavailable={rateCardUnavailable}
            lineErrors={lineRefusal}
            onQuickSet={(key) => update((current) => applyQuickSet(current, entries, key))}
            onQuantity={(entry, quantity) =>
              update((current) => ({
                ...current,
                itemLines: setCatalogueQuantity(current.itemLines, entry, quantity),
              }))
            }
            onRate={(entry) => setSheet({ kind: "rate", entry })}
            onCustomQuantity={(lineId, quantity) =>
              update((current) => ({
                ...current,
                itemLines:
                  quantity <= 0
                    ? current.itemLines.filter((line) => line.id !== lineId)
                    : current.itemLines.map((line) =>
                        line.id === lineId ? { ...line, quantity: String(quantity) } : line,
                      ),
              }))
            }
            onCustomRate={(lineId) => setSheet({ kind: "custom-item-rate", lineId })}
            onAddCustom={() => setSheet({ kind: "custom-item" })}
          />
        ) : null}

        {step === 2 && draft.mode === "LABOUR_WISE" ? (
          <LabourStep
            draft={draft}
            entries={entries}
            loading={priceBook.isPending}
            loadError={priceBook.isError ? priceBook.error : null}
            onRetry={() => void priceBook.refetch()}
            rateCardUnavailable={rateCardUnavailable}
            onToggle={(entry) =>
              update((current) => {
                const lineId = catalogueLineId(entry.work_item.id);
                const present = current.labourLines.some((line) => line.id === lineId);
                return {
                  ...current,
                  labourLines: present
                    ? current.labourLines.filter((line) => line.id !== lineId)
                    : [...current.labourLines, catalogueLabourLine(entry)],
                };
              })
            }
            onChange={(lineId, patch) =>
              update((current) => ({
                ...current,
                labourLines: current.labourLines.map((line) =>
                  line.id === lineId ? { ...line, ...patch } : line,
                ),
              }))
            }
            onRemove={(lineId) =>
              update((current) => ({
                ...current,
                labourLines: current.labourLines.filter((line) => line.id !== lineId),
              }))
            }
            onRate={(lineId) => setSheet({ kind: "labour-rate", lineId })}
            onAddRole={() => setSheet({ kind: "custom-labour" })}
          />
        ) : null}

        {step === 3 ? (
          <MaterialsStep
            rows={materialList}
            waiting={preview.data === undefined && previewBody !== null}
            tier={draft.materialBrandTier}
            labourWise={draft.mode === "LABOUR_WISE"}
            partnerTurnkey={partnerTurnkey}
            onTier={(materialBrandTier) => update((current) => ({ ...current, materialBrandTier }))}
            onQuantity={(row, quantity) => update((current) => setMaterialQuantity(current, row, quantity))}
            onRemove={(row) => update((current) => removeMaterial(current, row))}
            onAdd={() => setSheet({ kind: "material" })}
          />
        ) : null}

        {step === 4 ? (
          <TermsStep
            draft={draft}
            onChange={update}
            onCharge={(code) => setSheet({ kind: "charge", code })}
            newId={id}
          />
        ) : null}

        {step === 5 ? (
          <ReviewStep
            draft={draft}
            preview={previewIsCurrent ? preview.data : undefined}
            isChecking={preview.isFetching || (previewBody !== null && !previewIsCurrent)}
            previewError={preview.error}
            blocked={hasCommercialEstimateErrors(errors)}
            errors={errors}
            lineErrors={lineRefusal}
            materialCount={materialList.length}
            partnerTurnkey={partnerTurnkey}
            onFix={(target) => setStep(target)}
          />
        ) : null}
        {!sticky ? dock : null}
      </ScrollView>
      {sticky ? dock : null}

      <EstimatePreviewSheet
        open={previewing}
        onClose={() => setPreviewing(false)}
        draft={withAutoText(draft)}
        preview={previewIsCurrent ? preview.data : undefined}
        vendorName={t("proposal.ratecard.yourEstimate")}
        materialList={materialList}
        partnerTurnkey={partnerTurnkey}
      />

      {sheet?.kind === "rate" ? (
        <RateSheet
          title={sheet.entry.work_item.name}
          unit={sheet.entry.work_item.unit}
          floorPaise={sheet.entry.floor_paise}
          ceilingPaise={sheet.entry.ceiling_paise}
          amountPaise={
            draft.itemLines.find((line) => line.id === catalogueLineId(sheet.entry.work_item.id))
              ?.ratePaise ?? sheet.entry.partner_rate_paise ?? sheet.entry.reference_rate_paise
          }
          onDone={(ratePaise) => {
            const entry = sheet.entry;
            update((current) => {
              const lineId = catalogueLineId(entry.work_item.id);
              const present = current.itemLines.some((line) => line.id === lineId);
              const lines = present ? current.itemLines : setCatalogueQuantity(current.itemLines, entry, 1);
              return {
                ...current,
                itemLines: lines.map((line) => (line.id === lineId ? { ...line, ratePaise } : line)),
              };
            });
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet?.kind === "custom-item-rate" ? (
        <RateSheet
          title={draft.itemLines.find((line) => line.id === sheet.lineId)?.title ?? t("proposal.ratecard.customItem")}
          unit={draft.itemLines.find((line) => line.id === sheet.lineId)?.unit ?? "each"}
          floorPaise={null}
          ceilingPaise={null}
          amountPaise={draft.itemLines.find((line) => line.id === sheet.lineId)?.ratePaise ?? null}
          onDone={(ratePaise) => {
            update((current) => ({
              ...current,
              itemLines: current.itemLines.map((line) =>
                line.id === sheet.lineId ? { ...line, ratePaise } : line,
              ),
            }));
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet?.kind === "labour-rate" ? (
        <RateSheet
          title={draft.labourLines.find((line) => line.id === sheet.lineId)?.role ?? t("proposal.ratecard.role")}
          unit="day"
          floorPaise={draft.labourLines.find((line) => line.id === sheet.lineId)?.floorPaise ?? null}
          ceilingPaise={draft.labourLines.find((line) => line.id === sheet.lineId)?.ceilingPaise ?? null}
          amountPaise={draft.labourLines.find((line) => line.id === sheet.lineId)?.ratePaisePerDay ?? null}
          onDone={(ratePaisePerDay) => {
            update((current) => ({
              ...current,
              labourLines: current.labourLines.map((line) =>
                line.id === sheet.lineId ? { ...line, ratePaisePerDay } : line,
              ),
            }));
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet?.kind === "custom-item" ? (
        <CustomItemSheet
          onAdd={(line) => {
            update((current) => ({ ...current, itemLines: [...current.itemLines, line] }));
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          newId={() => id("custom")}
        />
      ) : null}

      {sheet?.kind === "custom-labour" ? (
        <CustomLabourSheet
          onAdd={(line) => {
            update((current) => ({ ...current, labourLines: [...current.labourLines, line] }));
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
          newId={() => id("role")}
        />
      ) : null}

      {sheet?.kind === "material" ? (
        <MaterialSheet
          onAdd={(row) => {
            update((current) => addMaterial(current, row));
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {sheet?.kind === "charge" ? (
        <RateSheet
          title={t(
            CHARGE_OPTIONS.find((option) => option.value === sheet.code)?.labelKey ??
              "proposal.ratecard.charge",
          )}
          unit=""
          floorPaise={null}
          ceilingPaise={null}
          amountPaise={draft.otherCharges.find((charge) => charge.code === sheet.code)?.amountPaise ?? null}
          allowZero
          onDone={(amountPaise) => {
            const code = sheet.code;
            update((current) => {
              const others = current.otherCharges.filter((charge) => charge.code !== code);
              if (amountPaise === null) return { ...current, otherCharges: others };
              const label = CHARGE_OPTIONS.find((option) => option.value === code)?.label ?? code;
              return {
                ...current,
                otherCharges: [...others, { id: id("charge"), code, label, amountPaise }],
              };
            });
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  );
}

/* --------------------------------------------------------------------------
   Server refusals, beside the line they name
   -------------------------------------------------------------------------- */

/**
 * Which rows a `rate_outside_band` / `custom_title_screened` refusal is about.
 *
 * The envelope's `details` is read first; failing that, the client's own band check picks the
 * catalogue rows that would fail, or every custom row for a screened title. Never nothing: a
 * refusal with no row to sit beside still has to be read, so the last fallback is every line
 * of the relevant kind.
 */
export function describeLineRefusal(
  error: unknown,
  draft: CommercialEstimateDraft,
): LineRefusal | null {
  if (!(error instanceof ApiRequestError)) return null;
  const pointer = refusedLineOf(error);
  if (isRateOutsideBand(error)) {
    const byPointer = draft.itemLines.filter(
      (line, index) =>
        (pointer.workItemId !== null && line.workItemId === pointer.workItemId) ||
        (pointer.index !== null && index === pointer.index),
    );
    const byBand = draft.itemLines.filter((line) => {
      const check = checkBand(line, line.ratePaise);
      return check === "below" || check === "above";
    });
    const rows = byPointer.length > 0 ? byPointer : byBand.length > 0 ? byBand : draft.itemLines.filter((line) => !line.isCustom);
    return { message: error.message, kind: "rate", itemLineIds: rows.map((line) => line.id) };
  }
  if (isCustomTitleScreened(error)) {
    const byPointer = draft.itemLines.filter(
      (line, index) =>
        (pointer.title !== null && line.title.trim() === pointer.title.trim()) ||
        (pointer.index !== null && index === pointer.index),
    );
    const rows = byPointer.length > 0 ? byPointer : draft.itemLines.filter((line) => line.isCustom);
    return { message: error.message, kind: "title", itemLineIds: rows.map((line) => line.id) };
  }
  return null;
}

/* --------------------------------------------------------------------------
   What is still missing on a step
   -------------------------------------------------------------------------- */

/**
 * What is still missing before this step can be left, as the sentences shown beside the
 * disabled button. A `Continue` that refuses without saying why is worse than one that lets a
 * bad estimate through. "Not included" stays optional, and payment always has a template.
 */
function stepBlockers({
  t,
  step,
  draft,
  linesReady,
  materialList,
}: {
  t: ReturnType<typeof useT>;
  step: Step;
  draft: CommercialEstimateDraft;
  linesReady: boolean;
  materialList: readonly MaterialListLineDraft[];
}): readonly string[] {
  if (step === 1) {
    return draft.mode === null ? [t("proposal.ratecard.blocked.mode")] : [];
  }

  if (step === 2) {
    return linesReady ? [] : [t("proposal.ratecard.blocked.lines")];
  }

  if (step === 3) {
    // A row the vendor left at nothing is a row they meant to delete. Sending it publishes a
    // material with no quantity on the Customer's own shopping list.
    const blank = materialList.filter((row) => !(Number(row.quantity) > 0));
    if (blank.length === 0) return [];
    const named = blank
      .slice(0, 2)
      .map((row) => row.title)
      .join(", ");
    return [
      blank.length === 1
        ? t("proposal.ratecard.blocked.quantityOne", { name: named })
        : blank.length > 2
          ? t("proposal.ratecard.blocked.quantityManyOthers", { names: named })
          : t("proposal.ratecard.blocked.quantityMany", { names: named }),
    ];
  }

  if (step === 4) {
    const missing: string[] = [];
    if ((draft.completionDays ?? null) === null) missing.push(t("proposal.ratecard.blocked.duration"));
    if (draft.warrantyTerms.trim() === "") missing.push(t("proposal.ratecard.blocked.guarantee"));
    if (draft.validUntil === null) missing.push(t("proposal.ratecard.blocked.validity"));
    return missing.length === 0 ? [] : missing;
  }

  // Step 5 is Review & send, which has its own gate: `send()` refuses on
  // `hasCommercialEstimateErrors` and a stale preview.
  return [];
}
