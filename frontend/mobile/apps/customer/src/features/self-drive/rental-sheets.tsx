// Ported from frontend/apps/customer/features/self-drive/rental-sheets.tsx
import { Button, Text } from "@vsolve/mobile-ui";
import { rupees } from "@vsolve/query/self-drive";
import { CANCEL_REASONS, NOTHING_TAKEN, REFUND_TIME, type VehicleRental } from "@vsolve/query/vehicle-booking";
import { useState } from "react";
import { View } from "react-native";

import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { Chips, Heading, Note, Panel } from "./kit";

const REASONS = CANCEL_REASONS.map((reason) => ({ value: reason, label: reason }));

/** C28. The page behind it shows how the refund goes once it is cancelled. */
export function CancelSheet({
  open,
  rental,
  title,
  busy,
  problem,
  onClose,
  onCancel,
}: {
  open: boolean;
  rental: VehicleRental;
  /** "Cancel booking" or "Cancel request". */
  title: string;
  busy: boolean;
  problem: string | null;
  onClose: () => void;
  onCancel: (reason: string) => void;
}) {
  const [reason, setReason] = useState<string>(CANCEL_REASONS[0]);
  const paid = rental.paid_paise;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && !busy && onClose()}
      title={title}
      footer={
        <View className="gap-2">
          <MainButton destructive
            loading={busy}
            loadingLabel="Cancelling"
            onPress={() => onCancel(reason)}
          >
            {title}
          </MainButton>
          <Button size="lg" block variant="ghost" disabled={busy} onPress={onClose}>
            {title === "Cancel request" ? "Keep request" : "Keep booking"}
          </Button>
        </View>
      }
    >
      <View className="gap-4 pb-3">
        <Heading>Why are you cancelling?</Heading>
        <Chips label="Why are you cancelling?" options={REASONS} chosen={reason} onChoose={setReason} />
        {paid > 0 ? (
          <>
            <Panel>
              <View className="flex-row items-baseline justify-between gap-3">
                <Text className="text-base font-bold text-text">Full refund</Text>
                <Text className="text-lg font-extrabold tabular-nums text-text">{rupees(paid)}</Text>
              </View>
            </Panel>
            <Note>{REFUND_TIME}</Note>
          </>
        ) : (
          <Note>{NOTHING_TAKEN}</Note>
        )}
        {problem ? <Note tone="danger">{problem}</Note> : null}
      </View>
    </Sheet>
  );
}
