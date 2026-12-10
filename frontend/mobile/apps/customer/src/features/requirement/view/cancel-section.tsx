// Ported from frontend/apps/customer/features/requirement/view/cancel-section.tsx
import {
  CUSTOMER_CANCEL_COPY,
  customerCancellationNotice,
  describeError,
  type CancellationSubject,
} from "@vsolve/query/native";
import { Button, ConfirmAction, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import { useCancelRequirement, useLiveCancellation } from "../cancellation-queries";

/**
 * "Cancel request" / "Cancel project", or, once one is sent and still open, where it stands.
 *
 * Nothing here says "cancelled": when Django cancels at once the screen re-reads and shows the
 * closed record itself.
 */
export function CancelSection({
  requirementId,
  subject,
}: {
  readonly requirementId: string;
  readonly subject: CancellationSubject;
}) {
  const live = useLiveCancellation(requirementId);
  const cancel = useCancelRequirement(requirementId);
  const [open, setOpen] = useState(false);
  const copy = CUSTOMER_CANCEL_COPY[subject];

  if (live.isPending) return null;

  if (live.data) {
    return (
      <View
        accessibilityRole="summary"
        className="mt-6 rounded-card border border-warning-line bg-warning-surface p-4"
      >
        <Text className="text-sm font-semibold leading-6 text-warning-text">
          {customerCancellationNotice(live.data, subject)}
        </Text>
      </View>
    );
  }

  return (
    <View className="mt-6">
      <Button
        variant="outline"
        onPress={() => {
          cancel.reset();
          setOpen(true);
        }}
      >
        {copy.action}
      </Button>
      <ConfirmAction
        open={open}
        onOpenChange={setOpen}
        title={copy.title}
        consequence={copy.consequence}
        confirmLabel={copy.confirm}
        cancelLabel="Go back"
        destructive
        pending={cancel.isPending}
        onConfirm={() => cancel.mutate(undefined, { onSuccess: () => setOpen(false) })}
      >
        {cancel.isError ? (
          <Text accessibilityRole="alert" className="text-sm font-semibold text-danger-text">
            {describeError(cancel.error, "mutation").message}
          </Text>
        ) : null}
      </ConfirmAction>
    </View>
  );
}
