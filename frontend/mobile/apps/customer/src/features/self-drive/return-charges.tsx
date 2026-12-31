import { getApiClient } from "@vsolve/mobile-core";
import { Button, ErrorAnchor, ErrorScrollScope, Field, Select, Text, Textarea, useScrollToError } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { rupees } from "@vsolve/query/self-drive";
import { ANGLE_NAMES } from "@vsolve/query/vehicle-handover";
import {
  CHARGE_NAMES,
  DISPUTE_REASONS,
  REASON_NAMES,
  chargeAmount,
  chargeStanding,
  depositRows,
  signedRupees,
  type DisputeReason,
  type RentalCharge,
  type VehicleReturn,
} from "@vsolve/query/vehicle-return";
import { useChargeReply } from "@vsolve/query/vehicle-return-api";
import { useState } from "react";
import { View } from "react-native";

import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { AddConditionPhotos, ConditionPhotos } from "./condition-photos";
import { Note, Panel, Rule } from "./kit";
import { FactRow } from "./rental-parts";

/** The charges of a return: what was asked, the proof, and the answer to each. */

function DisputeForm({
  rentalId,
  charge,
  onDone,
}: {
  rentalId: string;
  charge: RentalCharge;
  onDone: () => void;
}) {
  const scroll = useScrollToError();
  const { photos, sending, add, refuse, reply } = useChargeReply(getApiClient(), rentalId, charge.id);
  const [reason, setReason] = useState<DisputeReason>(DISPUTE_REASONS[0]!);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const missing = tried && note.trim() === "";
  const send = () => {
    setTried(true);
    if (note.trim() === "") scroll.showFirstError();
    else reply.mutate({ accept: false, reason, note }, { onSuccess: onDone });
  };
  return (
    <ErrorScrollScope scroll={scroll}>
      <View className="gap-3.5 pb-3">
        <Text className="text-sm text-text-secondary">
          {`${CHARGE_NAMES[charge.kind]} · ${rupees(charge.amount_paise)}`}
        </Text>
        <Field label="Reason" showOptional={false}>
          <Select
            value={reason}
            options={DISPUTE_REASONS.map((value) => ({ value, label: REASON_NAMES[value]! }))}
            onChange={(event) => setReason(event.target.value as DisputeReason)}
          />
        </Field>
        <ErrorAnchor>
          <Field
            label="Your note"
            showOptional={false}
            error={missing ? "Explain what happened." : undefined}
          >
            <Textarea value={note} placeholder="Explain what happened" maxLength={480} onChangeText={setNote} />
          </Field>
        </ErrorAnchor>
        <AddConditionPhotos photos={photos} add={add} refuse={refuse} detail="Proof that supports you" />
        <Note>V Solve Hub checks both records.</Note>
        {reply.isError ? <Note tone="danger">{friendlyErrorMessage(reply.error)}</Note> : null}
        <MainButton disabled={sending} loading={reply.isPending} loadingLabel="Sending" onPress={send}>
          Send dispute
        </MainButton>
      </View>
    </ErrorScrollScope>
  );
}

function Charge({ rentalId, charge, answerable }: { rentalId: string; charge: RentalCharge; answerable: boolean }) {
  const { reply } = useChargeReply(getApiClient(), rentalId, charge.id);
  const [disputing, setDisputing] = useState(false);
  const name = CHARGE_NAMES[charge.kind];
  return (
    <Panel>
      <View className="flex-row items-baseline justify-between gap-3">
        <Text className="min-w-0 flex-1 text-base font-bold text-text">{name}</Text>
        <Text className="text-lg font-extrabold tabular-nums text-text">{rupees(chargeAmount(charge))}</Text>
      </View>
      {charge.note ? <Text className="text-sm text-text-secondary">{charge.note}</Text> : null}
      {charge.evidence.length > 0 ? (
        <ConditionPhotos
          photos={charge.evidence}
          nameOf={(photo) => (photo.taken_by === "CUSTOMER" ? "Your photo" : "Partner’s photo")}
        />
      ) : null}
      {charge.status !== "WAITING" ? (
        <>
          <Rule />
          <FactRow label="Status" value={chargeStanding(charge)} />
          {charge.status === "DECIDED" && charge.approved_paise !== charge.amount_paise ? (
            <FactRow label="Asked" value={rupees(charge.amount_paise)} />
          ) : null}
          {charge.dispute_note ? <FactRow label="Your note" value={charge.dispute_note} /> : null}
          {charge.decision_note ? <FactRow label="Decision" value={charge.decision_note} /> : null}
        </>
      ) : answerable ? (
        <View className="flex-row gap-2">
          <Button
            variant="outline"
            className="flex-1"
            disabled={reply.isPending}
            accessibilityLabel={`Dispute ${name}`}
            onPress={() => setDisputing(true)}
          >
            Dispute
          </Button>
          <Button
            className="flex-1"
            loading={reply.isPending}
            loadingLabel="Accepting"
            accessibilityLabel={`Accept ${name}`}
            onPress={() => reply.mutate({ accept: true })}
          >
            Accept
          </Button>
        </View>
      ) : null}
      {reply.isError ? <Note tone="danger">{friendlyErrorMessage(reply.error)}</Note> : null}
      <Sheet open={disputing} onOpenChange={setDisputing} title="Dispute charge">
        {disputing ? <DisputeForm rentalId={rentalId} charge={charge} onDone={() => setDisputing(false)} /> : null}
      </Sheet>
    </Panel>
  );
}

type Photo = NonNullable<VehicleReturn["before"]>["photos"][number];

/** Each view of the vehicle as it left, beside the same view as it came back. */
function BeforeAndAfter({ before, after }: { before: readonly Photo[]; after: readonly Photo[] }) {
  const pairs = before.flatMap((photo) => {
    const later = after.find((each) => each.angle === photo.angle);
    return later ? [photo, later] : [photo];
  });
  const taken = new Set(before.map((photo) => photo.id));
  return (
    <Panel>
      <Text className="text-base font-bold text-text">Before and after</Text>
      <ConditionPhotos
        columns={2}
        photos={pairs}
        nameOf={(photo) => `${ANGLE_NAMES[photo.angle]} · ${taken.has(photo.id) ? "Before" : "After"}`}
      />
    </Panel>
  );
}

export function Charges({ rentalId, data }: { rentalId: string; data: VehicleReturn }) {
  const money = depositRows(data);
  return (
    <>
      {data.charges.map((charge) => (
        <Charge key={charge.id} rentalId={rentalId} charge={charge} answerable={data.step === "REPLY"} />
      ))}
      {data.before && data.after ? <BeforeAndAfter before={data.before.photos} after={data.after.photos} /> : null}
      <Panel>
        {money.rows.map((row) => (
          <FactRow key={row.label} label={row.label} value={signedRupees(row.paise)} />
        ))}
        <Rule />
        <FactRow label={money.total.label} value={rupees(money.total.paise)} />
      </Panel>
    </>
  );
}
