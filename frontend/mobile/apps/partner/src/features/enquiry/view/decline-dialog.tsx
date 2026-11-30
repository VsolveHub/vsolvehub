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
        <Field label={t("enquiry.declineDialog.reasonLabel")} required error={missing ? "Pick a reason so we stop sending you work that does not fit." : undefined}>
          <Select
            placeholder={t("enquiry.declineDialog.reasonPlaceholder")}
            value={reasonCode}
            options={DECLINE_REASONS.map((reason) => ({ value: reason.code, label: reason.label }))}
            onChange={(event) => {
              setReasonCode(event.target.value);
              setTouched(true);
            }}
            disabled={pending}
          />
        </Field>
        {chosen ? <Text className="text-sm leading-6 text-text-secondary">{chosen.consequence}</Text> : null}
        {error ? <Text accessibilityRole="alert" className="text-sm leading-6 text-danger-text">{error}</Text> : null}
      </View>
    </Dialog>
  );
}
