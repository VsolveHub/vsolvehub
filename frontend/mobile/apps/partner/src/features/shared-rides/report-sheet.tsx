// Telling us about a passenger, from the safety centre and the finished trip.
import { COLOR_TOKENS, FluidTextInput, Select, Sheet, cn, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { reportPassenger, type Passenger } from "./api";
import { Action, CheckRow, Entry, INPUT, Note, PICK, Result } from "./kit";

const KINDS = [
  { value: "MISSED_PICKUP", label: "owner.v3.missedPickup" },
  { value: "SAFETY", label: "owner.v3.unsafe" },
  { value: "PAYMENT", label: "owner.v3.paymentIssue" },
  { value: "OTHER", label: "owner.text.147" },
] as const;

/** Open while `people` holds someone; with several, the owner says who it is about. */
export function ReportSheet({ people, onClose }: { people: readonly Passenger[] | null; onClose: () => void }) {
  const t = useT();
  const [picked, setPicked] = useState<string | null>(null);
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("MISSED_PICKUP");
  const [details, setDetails] = useState("");
  const [block, setBlock] = useState(false);
  const who = picked ?? (people?.length === 1 ? people[0]!.id : null);
  const send = useMutation({
    mutationFn: (bookingId: string) => reportPassenger(bookingId, { kind, details: details.trim(), block }),
  });
  const close = () => {
    send.reset();
    setPicked(null);
    setDetails("");
    setBlock(false);
    onClose();
  };
  return (
    <Sheet
      open={people !== null}
      onOpenChange={(open) => !open && close()}
      title={t(send.isSuccess ? "owner.v3.reportReceived" : "owner.v3.reportTitle")}
      footer={
        send.isSuccess || people?.length === 0 ? (
          <Action label={t(send.isSuccess ? "owner.v3.done" : "owner.v3.close")} onPress={close} />
        ) : (
          <Action
            label={t("owner.v3.submitReport")}
            disabled={!who || !details.trim()}
            busy={send.isPending}
            onPress={() => who && send.mutate(who)}
          />
        )
      }
    >
      <View className="gap-3 pb-3">
        {send.isSuccess ? (
          <Result
            icon={CheckCircle2}
            title={t("owner.report.review")}
            detail={block ? t("owner.report.blocked") : t("owner.report.reference", { code: send.data.code })}
          />
        ) : people?.length === 0 ? (
          <Note>{t("owner.report.nobody")}</Note>
        ) : (
          <>
            {send.isError ? <Note tone="danger">{describeError(send.error, "mutation").message}</Note> : null}
            {(people?.length ?? 0) > 1 ? (
              <Entry label={t("owner.v3.whichPassenger")}>
                <Select
                  {...PICK}
                  value={who ?? ""}
                  placeholder={t("owner.v3.choosePassenger")}
                  options={people!.map((each) => ({ value: each.id, label: each.person.name }))}
                  onChange={(event) => setPicked(event.target.value)}
                />
              </Entry>
            ) : null}
            <Entry label={t("owner.v3.whatHappened")}>
              <Select
                {...PICK}
                value={kind}
                options={KINDS.map((option) => ({ value: option.value, label: t(option.label) }))}
                onChange={(event) => setKind(event.target.value as typeof kind)}
              />
            </Entry>
            <Entry label={t("owner.v3.details")}>
              <FluidTextInput
                value={details}
                onChangeText={setDetails}
                maxLength={1000}
                multiline
                placeholder={t("owner.v3.tellMore")}
                placeholderTextColor={COLOR_TOKENS.textMuted}
                className={cn(INPUT, "py-3")}
              />
            </Entry>
            <CheckRow label={t("owner.v3.block")} on={block} onChange={setBlock} />
          </>
        )}
      </View>
    </Sheet>
  );
}
