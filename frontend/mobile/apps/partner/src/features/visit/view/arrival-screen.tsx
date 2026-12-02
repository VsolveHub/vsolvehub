// Ported from frontend/apps/partner/features/visit/view/arrival-screen.tsx
import { codeAttemptsRemaining, isWrongJobCode } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import { Button, Card, ErrorState, Spinner, Text, cn, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { planVisitOf, readEnquiryRecord } from "@/features/enquiry/model/wire";
import { CodeBoxes, wrongCodeMessage } from "@/features/work-stack/view/code-boxes";
import { isEnquiryForbidden, usePartnerEnquiry } from "@/features/enquiry/queries";
import { visitPermissionsFor } from "@/features/visit/model/visit-state";
import { useConfirmVisitArrivalWithCode } from "@/features/visit/queries";

export function ArrivalScreen({ invitationId }: { invitationId: string }) {
  const t = useT();
  const enquiry = usePartnerEnquiry(invitationId);
  const back = `/work/enquiries/${invitationId}`;
  if (enquiry.isPending) {
    return (
      <View className="flex-1 flex-row items-center justify-center gap-2 bg-canvas">
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("visit.arrival.loading")}</Text>
      </View>
    );
  }
  if (enquiry.isError || enquiry.data === undefined) {
    const forbidden = isEnquiryForbidden(enquiry.error);
    return (
      <ErrorState
        title={forbidden ? "This visit is not yours" : "We could not load this visit"}
        message={forbidden ? "Vsolve has no visit with this reference on your account." : "Check your connection and try again."}
        actionLabel={forbidden ? undefined : "Try again"}
        onAction={forbidden ? undefined : () => void enquiry.refetch()}
      />
    );
  }
  return <ArrivalEntry invitationId={invitationId} back={back} detail={enquiry.data} />;
}

function ArrivalEntry({
  invitationId,
  back,
  detail,
}: {
  invitationId: string;
  back: string;
  detail: NonNullable<ReturnType<typeof usePartnerEnquiry>["data"]>;
}) {
  const t = useT();
  const router = useRouter();
  const record = readEnquiryRecord(detail);
  const visit = planVisitOf(record.siteVisits);
  const permissions = visitPermissionsFor(visit);
  const arrival = useConfirmVisitArrivalWithCode(invitationId);
  const [code, setCode] = useState("");
  const wrongCode = isWrongJobCode(arrival.error);

  if (visit === null || !permissions.canConfirmArrival) {
    return (
      <ErrorState
        title={t("visit.arrival.notWaiting.title")}
        message={visit === null ? "There is no booked visit on this enquiry." : "It has either already started, or it is not one Vsolve can start yet."}
        actionLabel={t("proposal.tap.composer.backToEnquiry")}
        onAction={() => router.replace(back as never)}
      />
    );
  }

  // From the server (contract 1.124.0), never guessed here.
  const codeLength = visit.arrival_code_length;
  const siteVisitId = visit.id;

  function submit(digits: string) {
    if (digits.length !== codeLength || arrival.isPending) return;
    arrival.mutate(
      { siteVisitId, code: digits },
      {
        onSuccess: () => router.replace(back as never),
        // Cleared so the next try is four deliberate taps; see `CodeBoxes`.
        onError: (error) => {
          if (isWrongJobCode(error)) setCode("");
        },
      },
    );
  }

  return (
    <View className="flex-1 gap-4 bg-canvas px-4 py-6">
      <Card className="gap-4 p-5">
        <Text className="text-xl font-extrabold text-text">
          {t("screens.ask")}{" "}{record.customerName ?? "the customer"} {t("screens.forTheirArrivalCode")}
        </Text>
        <Text className="text-sm text-text-secondary">{t("visit.arrival.codeDescription")}</Text>
        <CodeBoxes
          length={codeLength}
          value={code}
          onChange={(next) => {
            setCode(next);
            if (arrival.isError) arrival.reset();
          }}
          onComplete={submit}
          error={wrongCode}
          disabled={arrival.isPending}
          label={t("visit.arrivalCode.label")}
        />
        <Text
          accessibilityLiveRegion="polite"
          className={cn("text-center text-sm", arrival.error ? "font-semibold text-danger-text" : "text-text-muted")}
        >
          {wrongCode
            ? wrongCodeMessage(t, codeAttemptsRemaining(arrival.error))
            : arrival.error
              ? describeError(arrival.error, "mutation").message
              : t("work.jobCode.hint")}
        </Text>
        <Button
          disabled={code.length !== codeLength}
          loading={arrival.isPending}
          loadingLabel={t("visit.arrivalCode.starting")}
          onPress={() => submit(code)}
        >
          {t("visit.arrivalCode.start")}
        </Button>
      </Card>
      <Button variant="ghost" onPress={() => router.push(back as never)}>
        {t("visit.arrival.notThereYet")}
      </Button>
    </View>
  );
}
