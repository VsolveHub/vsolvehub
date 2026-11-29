// Ported from frontend/apps/customer/features/project/view/handover-panel.tsx
import { isStageDisputed, isStageTransitionNotAllowed } from "@vsolve/query/native";
import { Badge, Button, ConfirmAction, ErrorState, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { AccessRefusal } from "@/features/access/view/access-refusal";
import type { DeliverableView, HandoverView } from "../adapters";
import { useAcceptHandover } from "../queries";

export interface HandoverPanelProps {
  engagementId: string;
  handover: HandoverView;
  /** "project" — the noun this agreement uses. */
  engagementNoun: string;
  onDone: () => void;
}

export function HandoverPanel({
  engagementId,
  handover,
  engagementNoun,
  onDone,
}: HandoverPanelProps) {
  const accept = useAcceptHandover();
  const [confirming, setConfirming] = useState(false);

  if (handover.phase === "none") return null;

  return (
    <View className="mt-8">
      <View className="flex-row flex-wrap items-start justify-between gap-2">
        <Text className="text-lg font-semibold text-text">
          What the professional handed over
        </Text>
        {handover.phase === "accepted" ? (
          <Badge tone="success">You accepted this</Badge>
        ) : (
          <Badge tone="warning">Waiting for you</Badge>
        )}
      </View>

      {handover.submittedAt !== null ? (
        <Text className="mt-1 text-sm text-text-secondary">Delivered {handover.submittedAt}.</Text>
      ) : null}

      {handover.note !== null ? (
        <Text className="mt-2 text-sm leading-6 text-text">
          {handover.note}
        </Text>
      ) : null}

      {handover.deliverables.length === 0 ? (
        <Text className="mt-3 text-sm leading-6 text-text-secondary">
          This {engagementNoun} is marked as handed over, but we cannot see what
          was delivered. Do not accept it until you have — contact support with
          this {engagementNoun} and we will find out what happened.
        </Text>
      ) : (
        <View className="mt-3 gap-2">
          {handover.deliverables.map((deliverable) => (
            <DeliverableRow key={deliverable.deliverableId} deliverable={deliverable} />
          ))}
        </View>
      )}

      {handover.phase === "accepted" ? (
        <Text className="mt-3 text-sm leading-6 text-text-secondary">
          You accepted these{handover.acceptedAt === null ? "" : ` on ${handover.acceptedAt}`}. They
          stay on this {engagementNoun} for both of you.
        </Text>
      ) : (
        <>
          <Text className="mt-3 text-sm leading-6 text-text">
            Check what is here before you accept it. This {engagementNoun}{" "}
            <Text className="font-semibold text-text">cannot be closed until you do</Text>, which is
            deliberate — it is what keeps the delivery on this platform rather than in a private
            message. If something is missing or wrong, do not accept it: raise a problem on the
            stage it belongs to, which stops that stage&apos;s money while we look.
          </Text>

          {handover.deliverables.length > 0 ? (
            <View className="mt-3">
              <Button onPress={() => setConfirming(true)} disabled={accept.isPending}>
                Accept what was delivered
              </Button>
            </View>
          ) : null}

          <ConfirmAction
            open={confirming}
            onOpenChange={setConfirming}
            title="Accept these deliverables?"
            consequence={`This records that you accepted what is listed here, on this ${engagementNoun}, today. If this was the only thing outstanding it also closes the ${engagementNoun} — so do not accept it if anything is still to come.`}
            confirmLabel="Yes, I accept these"
            pending={accept.isPending}
            onConfirm={() =>
              accept.mutate(engagementId, {
                onSuccess: () => {
                  setConfirming(false);
                  onDone();
                },
              })
            }
          />
        </>
      )}

      <AcceptanceRefusal
        error={accept.error}
        engagementNoun={engagementNoun}
        onRefresh={onDone}
      />
    </View>
  );
}

function AcceptanceRefusal({
  error,
  engagementNoun,
  onRefresh,
}: {
  error: unknown;
  engagementNoun: string;
  onRefresh: () => void;
}) {
  if (error === null || error === undefined) return null;

  if (isStageDisputed(error)) {
    return (
      <View className="mt-3">
        <ErrorState
          title="A problem you raised is still open"
          message={`A stage on this ${engagementNoun} has a problem open on it, so nothing can be closed while we look at it. Your acceptance was not recorded — come back once that is settled.`}
          severity="warning"
          inline
        />
      </View>
    );
  }

  if (isStageTransitionNotAllowed(error)) {
    return (
      <View className="mt-3">
        <ErrorState
          title="Something on this project is still open"
          message={`Either there is nothing to accept, or a stage is still outstanding and this ${engagementNoun} cannot close around it. We have re-read it — what you see now is what is actually there.`}
          severity="warning"
          actionLabel="Refresh"
          onAction={onRefresh}
          inline
        />
      </View>
    );
  }

  return (
    <View className="mt-3">
      <AccessRefusal error={error} attempting="accept what was delivered" />
    </View>
  );
}

function DeliverableRow({ deliverable }: { deliverable: DeliverableView }) {
  return (
    <View className="rounded-card border border-line bg-surface p-3">
      <View className="flex-row flex-wrap items-baseline justify-between gap-2">
        <Text className="font-medium text-text">{deliverable.title}</Text>
        {deliverable.submittedAt !== null ? (
          <Text className="text-xs text-text-muted">{deliverable.submittedAt}</Text>
        ) : null}
      </View>

      {deliverable.milestoneLabel !== null ? (
        <Text className="mt-0.5 text-sm text-text-secondary">For {deliverable.milestoneLabel}</Text>
      ) : null}

      {deliverable.kind === "LINK" ? (
        <LinkDeliverable deliverable={deliverable} />
      ) : deliverable.kind === "FILE" ? (
        <FileDeliverable deliverable={deliverable} />
      ) : (
        // Fail closed: a third kind is not rendered as the nearest-looking one.
        <Text className="mt-2 text-sm leading-6 text-text-secondary">
          This app does not recognise what kind of delivery this is, so it is not going to guess.
          Contact support before accepting it.
        </Text>
      )}
    </View>
  );
}

/** A recorded location, not a hosted file — said out loud, because opening it leaves Vsolve. */
function LinkDeliverable({ deliverable }: { deliverable: DeliverableView }) {
  const link = deliverable.link;
  if (link === null) {
    return (
      <Text className="mt-2 text-sm leading-6 text-text-secondary">
        This was delivered as a link, and the address on it is not one we will
        open for you. Ask the professional to send it again.
      </Text>
    );
  }

  return (
    <View className="mt-2">
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(link)}>
        <Text className="text-sm font-medium text-brand underline">{link}</Text>
      </Pressable>
      <Text className="mt-1 text-sm leading-6 text-text-secondary">
        This opens somewhere outside Vsolve. We recorded the address the
        professional gave, and we do not hold the files themselves — so save
        anything you need before you accept.
      </Text>
    </View>
  );
}

/** A file on the stage evidence rail, in the evidence viewer's words, plus the missing-record case. */
function FileDeliverable({ deliverable }: { deliverable: DeliverableView }) {
  if (deliverable.fileRecordMissing) {
    return (
      <Text className="mt-2 text-sm leading-6 text-text-secondary">
        We cannot find the record for this file on your project, so we cannot
        tell you anything about it. Do not accept it on the strength of its name
        — contact support.
      </Text>
    );
  }

  const file = deliverable.file;
  if (file === null) return null;

  if (file.scanStatus === "PENDING") {
    return (
      <Text accessibilityLiveRegion="polite" className="mt-2 text-sm leading-6 text-text-secondary">
        We are still checking this file is safe. It is not ready to look at yet.
      </Text>
    );
  }

  if (file.scanStatus === "INFECTED" || file.scanStatus === "FAILED") {
    return (
      <Text className="mt-2 text-sm leading-6 text-danger-text">
        {`We could not accept this file${file.failureReason !== null ? `: ${file.failureReason}` : "."} Ask the professional to send it again, and do not accept the delivery until they have.`}
      </Text>
    );
  }

  if (!file.isReadable) {
    return (
      <Text className="mt-2 text-sm leading-6 text-text-secondary">
        We cannot tell whether this file is safe to open, so we are not offering it.
      </Text>
    );
  }

  return (
    <Text className="mt-2 text-sm leading-6 text-text-secondary">
      Checked and accepted, and held by Vsolve. Opening files from this screen is
      not available yet — ask the professional to send it to you as well, or
      contact support and we will. Do not accept a delivery you have not seen.
    </Text>
  );
}
