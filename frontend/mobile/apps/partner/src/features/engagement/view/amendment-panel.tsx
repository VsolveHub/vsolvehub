// Ported from frontend/apps/partner/features/engagement/view/amendment-panel.tsx
import {
  MAXIMUM_AMENDMENT_LINES,
  MAXIMUM_EXTENSION_DAYS,
  acceptsAmendments,
  amendmentDeltaPaise,
  amendmentShapeFor,
  describeError,
  liveAmendment,
  orderedStages,
  validateAmendmentDraft,
  type AmendmentDraft,
  type AmendmentDraftLine,
  type AmendmentProblemField,
  type AmendmentShape,
} from "@vsolve/query/native";
import { Button, ErrorState, Field, Input, Select, Sheet, Text, Textarea, formatMoney, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import { stageTitle, type StageWording } from "../model/engagement-copy";
import type { Engagement } from "../queries";
import { usePartnerEngagementAmendments, useProposeAmendment } from "../queries";
import { AmendmentHistory } from "./amendment-history";
import { AmendmentProposeFailure } from "./amendment-propose-failure";

/**
 * Change requests. Two pricing rules on one screen, as on the website: a time extension is
 * server-priced (days only, no money field), a change order is vendor-priced per line.
 * The partner only proposes; the customer decides, so there is no accept or decline here.
 */
export interface AmendmentPanelProps {
  readonly engagement: Engagement;
  readonly wording: StageWording;
}

export function AmendmentPanel({ engagement, wording }: AmendmentPanelProps) {
  const t = useT();
  const shape = amendmentShapeFor(engagement);
  const query = usePartnerEngagementAmendments(engagement.id);

  if (shape === null) {
    return (
      <View className="rounded-card border border-line bg-surface p-4">
        <Text accessibilityRole="header" className="mb-1 text-base font-semibold text-text">
          {t("work.amendmentPanel.title")}
        </Text>
        <Text className="text-sm leading-6 text-text-secondary">
          {t("work.amendmentPanel.unknownShape.message", { parent: wording.parent })}
        </Text>
      </View>
    );
  }

  if (query.isPending) return null;

  if (query.isError) {
    const presentation = describeError(query.error, "read");
    return (
      <View className="rounded-card border border-line bg-surface p-4">
        <Text accessibilityRole="header" className="mb-1 text-base font-semibold text-text">
          {t("work.amendmentPanel.title")}
        </Text>
        <ErrorState
          title={t("work.amendmentPanel.readError.title")}
          message={`${presentation.message} ${t("work.amendmentPanel.readError.messageSuffix")}`}
          severity={presentation.severity}
          actionLabel={t("common.tryAgain")}
          onAction={() => void query.refetch()}
          reference={presentation.reference}
        />
      </View>
    );
  }

  const amendments = query.data.amendments;
  const open = liveAmendment(amendments);

  return (
    <View className="gap-4 rounded-card border border-line bg-surface p-4">
      <View className="gap-1">
        <Text accessibilityRole="header" className="text-base font-semibold text-text">
          {shape.kind === "TIME_EXTENSION"
            ? t("work.amendmentPanel.header.title.timeExtension")
            : t("work.amendmentPanel.header.title.changeOrder")}
        </Text>
        <Text className="text-sm leading-6 text-text-secondary">
          {shape.pricing === "server_from_frozen_rate"
            ? t("work.amendmentPanel.header.description.serverPriced")
            : t("work.amendmentPanel.header.description.vendorPriced")}
        </Text>
      </View>

      <AmendmentHistory amendments={amendments} wording={wording} />

      {open ? (
        <Text className="text-sm leading-6 text-text-secondary">
          {t("work.amendmentPanel.alreadyOpen", { parent: wording.parent })}
        </Text>
      ) : acceptsAmendments(engagement) ? (
        <AmendmentComposer engagement={engagement} shape={shape} wording={wording} />
      ) : (
        <Text className="text-sm leading-6 text-text-secondary">
          {t("work.amendmentPanel.notAcceptingChanges", { parent: wording.parent })}
        </Text>
      )}
    </View>
  );
}

const EMPTY_LINE: AmendmentDraftLine = { title: "", quantity: 1, amountPaise: null };

function AmendmentComposer({
  engagement,
  shape,
  wording,
}: {
  readonly engagement: Engagement;
  readonly shape: AmendmentShape;
  readonly wording: StageWording;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [stageId, setStageId] = useState("");
  const [lines, setLines] = useState<AmendmentDraftLine[]>([EMPTY_LINE]);
  const [showProblems, setShowProblems] = useState(false);

  const propose = useProposeAmendment(engagement.id);

  const draft: AmendmentDraft = { reason, stageId: stageId === "" ? null : stageId, lines };
  const problems = validateAmendmentDraft({ engagement, draft, shape });
  const problemFor = (field: AmendmentProblemField) =>
    showProblems ? problems.find((problem) => problem.field === field)?.message : undefined;

  const vendorPriced = shape.pricing === "vendor_per_line";
  const delta = amendmentDeltaPaise(draft);
  const openLabel =
    shape.kind === "TIME_EXTENSION"
      ? t("work.amendmentPanel.openButton.timeExtension")
      : t("work.amendmentPanel.openButton.changeOrder");

  const patchLine = (index: number, patch: Partial<AmendmentDraftLine>) =>
    setLines((rows) => rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));

  function close() {
    propose.reset();
    setOpen(false);
  }

  function onPropose() {
    setShowProblems(true);
    if (problems.length > 0) return;
    propose.mutate(
      { draft, shape },
      {
        onSuccess: () => {
          setOpen(false);
          setReason("");
          setStageId("");
          setLines([EMPTY_LINE]);
          setShowProblems(false);
        },
      },
    );
  }

  return (
    <>
      <Button variant="outline" onPress={() => setOpen(true)}>
        {openLabel}
      </Button>
      <Sheet
        open={open}
        onOpenChange={(next) => (next ? setOpen(true) : close())}
        title={openLabel}
        footer={
          <View className="gap-2">
            <Button onPress={onPropose} loading={propose.isPending} loadingLabel={t("work.amendmentPanel.form.submitLoading")}>
              {t("work.amendmentPanel.form.submit")}
            </Button>
            <Button variant="ghost" onPress={close}>
              {t("common.cancel")}
            </Button>
          </View>
        }
      >
        <View className="gap-3">
          <Field
            label={t("work.amendmentPanel.form.reason.label")}
            description={t("work.amendmentPanel.form.reason.description")}
            required
            error={problemFor("reason")}
          >
            <Textarea rows={3} value={reason} onChangeText={setReason} />
          </Field>

          <Field
            label={t("work.amendmentPanel.form.stage.label", { one: wording.one })}
            description={
              vendorPriced
                ? t("work.amendmentPanel.form.stage.description.vendorPriced", { one: wording.one })
                : t("work.amendmentPanel.form.stage.description.serverPriced", { one: wording.one })
            }
            error={problemFor("stage")}
          >
            <Select
              value={stageId}
              onChange={(event) => setStageId(event.target.value)}
              placeholder={t("work.amendmentPanel.form.stage.placeholder", { one: wording.one })}
              options={orderedStages(engagement).map((stage) => ({
                value: stage.id,
                label: `${stageTitle(stage, wording, t)} · ${formatMoney(stage.amount_paise)}`,
              }))}
            />
          </Field>

          <View className="gap-3">
            <Text className="text-sm font-semibold text-text">
              {vendorPriced
                ? t("work.amendmentPanel.form.linesLegend.vendorPriced")
                : t("work.amendmentPanel.form.linesLegend.serverPriced")}
            </Text>

            {lines.map((line, index) => (
              <View key={index} className="gap-2 rounded-control bg-surface-sunken p-3">
                <Field
                  label={
                    vendorPriced
                      ? t("work.amendmentPanel.form.lineTitle.vendorPriced")
                      : t("work.amendmentPanel.form.lineTitle.serverPriced")
                  }
                  required
                >
                  <Input value={line.title} onChangeText={(title) => patchLine(index, { title })} />
                </Field>

                <Field
                  label={
                    vendorPriced
                      ? t("work.amendmentPanel.form.lineQuantity.vendorPriced")
                      : t("work.amendmentPanel.form.lineQuantity.serverPriced")
                  }
                  required
                >
                  <Input
                    keyboardType="number-pad"
                    value={String(line.quantity)}
                    onChangeText={(text) => patchLine(index, { quantity: Number(text.replace(/\D/g, "")) || 0 })}
                  />
                </Field>

                {vendorPriced ? (
                  <Field
                    label={t("work.amendmentPanel.form.lineAmount.label")}
                    description={t("work.amendmentPanel.form.lineAmount.description")}
                    required
                  >
                    <Input
                      keyboardType="numbers-and-punctuation"
                      value={line.amountPaise === null ? "" : String(line.amountPaise / 100)}
                      onChangeText={(text) => {
                        const raw = text.trim();
                        const rupees = raw === "" || raw === "-" ? null : Number(raw);
                        patchLine(index, {
                          amountPaise: rupees === null || Number.isNaN(rupees) ? null : Math.round(rupees * 100),
                        });
                      }}
                    />
                  </Field>
                ) : null}

                {lines.length > 1 ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => setLines((rows) => rows.filter((_row, position) => position !== index))}
                  >
                    {t("work.amendmentPanel.form.removeLine")}
                  </Button>
                ) : null}
              </View>
            ))}

            {(["lines", "quantity", "amount"] as const).map((field) =>
              problemFor(field) ? (
                <Text key={field} accessibilityRole="alert" className="text-sm text-danger-text">
                  {problemFor(field)}
                </Text>
              ) : null,
            )}

            {lines.length >= MAXIMUM_AMENDMENT_LINES ? null : (
              <Button variant="ghost" size="sm" onPress={() => setLines((rows) => [...rows, EMPTY_LINE])}>
                {t("work.amendmentPanel.form.addLine")}
              </Button>
            )}
          </View>

          {vendorPriced ? (
            <Text className="text-sm leading-6 text-text-secondary">
              {t("work.amendmentPanel.preview.vendorPriced.prefix")}{" "}
              <Text className="font-semibold">
                {delta > 0 ? "+" : delta < 0 ? "\u2212" : ""}
                {formatMoney(Math.abs(delta))}
              </Text>
              {t("work.amendmentPanel.preview.vendorPriced.suffix")}
            </Text>
          ) : (
            <Text className="text-sm leading-6 text-text-secondary">
              {t("work.amendmentPanel.preview.serverPriced", { max: MAXIMUM_EXTENSION_DAYS })}
            </Text>
          )}

          {propose.isError ? <AmendmentProposeFailure error={propose.error} wording={wording} /> : null}
        </View>
      </Sheet>
    </>
  );
}
