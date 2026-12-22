// Ported from frontend/apps/partner/features/enquiry/view/decline-dialog.tsx
import { Button, Dialog, Field, Select, Text, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import {
  DECLINE_REASONS,
  asDeclineReasonCode,
  findDeclineReason,
  type DeclineReasonCode,
} from "../model/decline-reasons";

// The reason wording lives in the catalog (same keys as the website); the model keeps the codes.
const REASON_KEYS: Record<DeclineReasonCode, { readonly label: string; readonly consequence: string }> = {
  NO_CAPACITY: { label: "enquiry.declineReason.noCapacity.label", consequence: "enquiry.declineReason.noCapacity.consequence" },
  TOO_FAR: { label: "enquiry.declineReason.tooFar.label", consequence: "enquiry.declineReason.tooFar.consequence" },
  OUT_OF_SCOPE: { label: "enquiry.declineReason.outOfScope.label", consequence: "enquiry.declineReason.outOfScope.consequence" },
  UNCLEAR_SCOPE: { label: "enquiry.declineReason.unclearScope.label", consequence: "enquiry.declineReason.unclearScope.consequence" },
  BUDGET_TOO_LOW: { label: "enquiry.declineReason.budgetTooLow.label", consequence: "enquiry.declineReason.budgetTooLow.consequence" },
  OTHER: { label: "enquiry.declineReason.other.label", consequence: "enquiry.declineReason.other.consequence" },
};

export interface DeclineDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onDecline: (reasonCode: DeclineReasonCode) => void;
  readonly pending: boolean;
  readonly error?: string | null;
}

export function DeclineDialog({ open, onOpenChange, onDecline, pending, error }: DeclineDialogProps) {
  const t = useT();
  const [reasonCode, setReasonCode] = useState("");
  const [touched, setTouched] = useState(false);
  const chosen = findDeclineReason(reasonCode);
  const chosenKeys = chosen === null ? null : REASON_KEYS[chosen.code];
  const missing = touched && reasonCode === "";

  const submit = () => {
    setTouched(true);
    const code = asDeclineReasonCode(reasonCode);
    if (code === null) return;
    onDecline(code);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("enquiry.declineDialog.title")}
      description={t("enquiry.declineDialog.description")}
      dismissable
      footer={
        <>
          <Button variant="ghost" onPress={() => onOpenChange(false)} disabled={pending}>{t("enquiry.declineDialog.keep")}</Button>
          <Button variant="danger" onPress={submit} loading={pending} loadingLabel={t("proposal.status.declining")} disabled={pending}>{t("notifications.liveBooking.decline")}</Button>
        </>
      }
    >
      <View className="flex-col gap-3">
        <Field label={t("enquiry.declineDialog.reasonLabel")} required error={missing ? t("enquiry.declineDialog.reasonMissing") : undefined}>
          <Select
            placeholder={t("enquiry.declineDialog.reasonPlaceholder")}
            value={reasonCode}
            options={DECLINE_REASONS.map((reason) => ({ value: reason.code, label: t(REASON_KEYS[reason.code].label) }))}
            onChange={(event) => {
              setReasonCode(event.target.value);
              setTouched(true);
            }}
            disabled={pending}
          />
        </Field>
        {chosenKeys ? <Text className="text-sm leading-6 text-text-secondary">{t(chosenKeys.consequence)}</Text> : null}
        {error ? <Text accessibilityRole="alert" className="text-sm leading-6 text-danger-text">{error}</Text> : null}
      </View>
    </Dialog>
  );
}
