// C40 to C42: fines after the rental, the rating and the receipt.
import { request } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { Button, ErrorAnchor, ErrorScrollScope, ErrorState, Field, Logo, Select, Skeleton, Text, Textarea, cn, useScrollToError } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { rupees } from "@vsolve/query/self-drive";
import {
  FINE_NAMES,
  FINE_REASONS,
  REVIEW_TAGS,
  TAG_NAMES,
  fineStanding,
  finesPath,
  ratePath,
  receiptPath,
  type FineReason,
  type MyAfter,
  type RentalFine,
  type ReviewTag,
} from "@vsolve/query/vehicle-after";
import { useDisputeFine, useMyAfter, usePayFine, useRateRental, useReceipt } from "@vsolve/query/vehicle-after-api";
import { BOOKINGS_PATH, bookingPath, momentOf, periodOf } from "@vsolve/query/vehicle-booking";
import { useMyVehicleRental } from "@vsolve/query/vehicle-booking-api";
import { REASON_NAMES, signedRupees } from "@vsolve/query/vehicle-return";
import { useMutation } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { ReceiptText, Star, TriangleAlert } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { StarPicker, MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";
import { sharePdf } from "@/lib/pdf-document";

import { AddConditionPhotos, ConditionPhotos } from "./condition-photos";
import { LinkButton, Note, Panel, Row, Rule } from "./kit";
import { Frame } from "./licence-screens";
import { useOpenPayment } from "./open-payment";
import { FactRow, Outcome, VehicleLine } from "./rental-parts";

function Loading() {
  return (
    <>
      <Skeleton className="h-32 w-full rounded-[20px]" />
      <Skeleton className="h-40 w-full rounded-[20px]" />
    </>
  );
}

/** Which rental this page is about. Left out until it has loaded. */
function BookedVehicle({ id }: { id: string }) {
  const rental = useMyVehicleRental(getApiClient(), id).data;
  if (!rental) return null;
  return (
    <Panel>
      <VehicleLine
        title={rental.vehicle.title}
        coverUrl={rental.vehicle.cover_url}
        specs={rental.vehicle}
        period={periodOf(rental)}
      />
    </Panel>
  );
}

const waitingFines = (fines: readonly RentalFine[]) => fines.filter((fine) => fine.due_paise > 0);

/** On the return page once it is over: fines to answer, the receipt and the rating. */
export function AfterLinks({ id }: { id: string }) {
  const router = useRouter();
  const after = useMyAfter(getApiClient(), id).data;
  if (!after || (!after.completed && after.fines.length === 0)) return null;
  const due = waitingFines(after.fines);
  const go = (path: string) => () => router.push(path as never);
  return (
    <Panel className="py-2">
      {after.fines.length > 0 ? (
        <Row
          icon={TriangleAlert}
          title="Charges after return"
          detail={due.length > 0 ? `${due.length} to pay or dispute` : "View details"}
          onPress={go(finesPath(id))}
        />
      ) : null}
      {after.completed ? (
        <>
          <Row icon={ReceiptText} title="Receipt" detail="Download or share" onPress={go(receiptPath(id))} />
          <Row
            icon={Star}
            title={after.can_review ? "Rate rental" : "You rated this rental"}
            detail={after.review ? `${after.review.vehicle_score} of 5 for the vehicle` : "Vehicle and partner"}
            disabled={!after.can_review}
            onPress={go(ratePath(id))}
          />
        </>
      ) : null}
    </Panel>
  );
}

// C40 -----------------------------------------------------------------------------------------

function DisputeForm({ id, fine, onDone }: { id: string; fine: RentalFine; onDone: () => void }) {
  const scroll = useScrollToError();
  const { photos, sending, add, refuse, dispute } = useDisputeFine(getApiClient(), id, fine.id);
  const [reason, setReason] = useState<FineReason>(FINE_REASONS[1]!);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const missing = tried && note.trim() === "";
  const send = () => {
    setTried(true);
    if (note.trim() === "") scroll.showFirstError();
    else dispute.mutate({ reason, note }, { onSuccess: onDone });
  };
  return (
    <ErrorScrollScope scroll={scroll}>
      <View className="gap-3.5 pb-3">
        <Text className="text-sm text-text-secondary">{`${FINE_NAMES[fine.kind]} · ${rupees(fine.amount_paise)}`}</Text>
        <Field label="Reason" showOptional={false}>
          <Select
            value={reason}
            options={FINE_REASONS.map((value) => ({ value, label: REASON_NAMES[value]! }))}
            onChange={(event) => setReason(event.target.value as FineReason)}
          />
        </Field>
        <ErrorAnchor>
          <Field label="Your note" showOptional={false} error={missing ? "Explain what happened." : undefined}>
            <Textarea value={note} placeholder="Explain what happened" maxLength={480} onChangeText={setNote} />
          </Field>
        </ErrorAnchor>
        <AddConditionPhotos photos={photos} add={add} refuse={refuse} detail="Proof that supports you" />
        <Note>V Solve Hub checks both records.</Note>
        {dispute.isError ? <Note tone="danger">{friendlyErrorMessage(dispute.error)}</Note> : null}
        <MainButton disabled={sending} loading={dispute.isPending} loadingLabel="Sending" onPress={send}>
          Send dispute
        </MainButton>
      </View>
    </ErrorScrollScope>
  );
}

function Fine({ id, fine }: { id: string; fine: RentalFine }) {
  const openPayment = useOpenPayment();
  const pay = usePayFine(getApiClient(), id, openPayment);
  const [disputing, setDisputing] = useState(false);
  const name = FINE_NAMES[fine.kind];
  return (
    <Panel>
      <View className="flex-row items-baseline justify-between gap-3">
        <Text className="min-w-0 flex-1 text-base font-bold text-text">{name}</Text>
        <Text className="text-lg font-extrabold tabular-nums text-text">{rupees(fine.amount_paise)}</Text>
      </View>
      <Text className="text-sm text-text-secondary">{`${momentOf(fine.occurred_at)} · ${fine.place}`}</Text>
      {fine.photos.length > 0 ? (
        <ConditionPhotos
          photos={fine.photos}
          nameOf={(photo) => (photo.taken_by === "CUSTOMER" ? "Your photo" : "Notice")}
        />
      ) : null}
      <Rule />
      <FactRow label="Status" value={fineStanding(fine)} />
      {fine.approved_paise !== null && fine.approved_paise !== fine.amount_paise ? (
        <FactRow label="Approved" value={rupees(fine.approved_paise)} />
      ) : null}
      {fine.dispute_note ? <FactRow label="Your note" value={fine.dispute_note} /> : null}
      {fine.decision_note ? <FactRow label="Decision" value={fine.decision_note} /> : null}
      {pay.data === "paid" && fine.due_paise > 0 ? <Note>Checking your payment. This takes a moment.</Note> : null}
      {pay.isError ? <Note tone="danger">{friendlyErrorMessage(pay.error)}</Note> : null}
      {fine.due_paise > 0 ? (
        <View className="flex-row gap-2">
          {fine.status === "WAITING" ? (
            <Button
              variant="outline"
              className="flex-1"
              disabled={pay.isPending}
              accessibilityLabel={`Dispute ${name}`}
              onPress={() => setDisputing(true)}
            >
              Dispute
            </Button>
          ) : null}
          <Button className="flex-1" loading={pay.isPending} loadingLabel="Opening payment" onPress={() => pay.mutate(fine.id)}>
            {`Pay ${rupees(fine.due_paise)}`}
          </Button>
        </View>
      ) : null}
      <Sheet open={disputing} onOpenChange={setDisputing} title="Dispute charge">
        {disputing ? <DisputeForm id={id} fine={fine} onDone={() => setDisputing(false)} /> : null}
      </Sheet>
    </Panel>
  );
}

export function FinesScreen({ id }: { id: string }) {
  const query = useMyAfter(getApiClient(), id);
  return (
    <Frame title="Charge after return" backTo={bookingPath(id)}>
      {query.data ? (
        query.data.fines.length > 0 ? (
          <>
            <BookedVehicle id={id} />
            {query.data.fines.map((fine) => (
              <Fine key={fine.id} id={id} fine={fine} />
            ))}
          </>
        ) : (
          <Outcome icon="check" tone="good" title="Nothing to pay" detail="No charges were added after your rental." />
        )
      ) : query.isError ? (
        <ErrorState
          title="Could not load the charges"
          message={friendlyErrorMessage(query.error)}
          actionLabel="Try again"
          onAction={() => void query.refetch()}
        />
      ) : (
        <Loading />
      )}
    </Frame>
  );
}

// C41 -----------------------------------------------------------------------------------------

function Stars({ label, score, onScore }: { label: string; score: number; onScore: (score: number) => void }) {
  return (
    <View className="gap-1">
      <Text className="text-center text-base font-bold text-text">{label}</Text>
      <StarPicker label={label} stars={score} describe={(value) => `${value} stars for ${label}`} onChange={onScore} />
    </View>
  );
}

function RateForm({ id }: { id: string }) {
  const router = useRouter();
  const send = useRateRental(getApiClient(), id);
  const [vehicle, setVehicle] = useState(0);
  const [partner, setPartner] = useState(0);
  const [tags, setTags] = useState<ReviewTag[]>([]);
  const [comment, setComment] = useState("");
  // Sent: thank them here, and leave for their past rentals when they say so.
  if (send.isSuccess) {
    return (
      <Frame
        title="Rating received"
        backTo={bookingPath(id)}
        footer={
          <MainButton onPress={() => router.dismissTo(`${BOOKINGS_PATH}?tab=past` as never)}>
            Done
          </MainButton>
        }
      >
        <Outcome icon="check" tone="good" title="Thank you" detail="Your feedback has been shared." />
      </Frame>
    );
  }
  return (
    <Frame
      title="Rate your rental"
      backTo={bookingPath(id)}
      footer={
        <MainButton
          disabled={!vehicle || !partner}
          loading={send.isPending}
          loadingLabel="Sending"
          onPress={() => send.mutate({ vehicle, partner, tags, comment })}
        >
          Submit
        </MainButton>
      }
    >
      <BookedVehicle id={id} />
      <Panel>
        <Stars label="Vehicle" score={vehicle} onScore={setVehicle} />
        <Stars label="Partner" score={partner} onScore={setPartner} />
        <View className="flex-row flex-wrap gap-2">
          {REVIEW_TAGS.map((tag) => {
            const on = tags.includes(tag);
            return (
              <Pressable
                key={tag}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() => setTags(on ? tags.filter((each) => each !== tag) : [...tags, tag])}
                className={cn(
                  "min-h-touch justify-center rounded-full border px-3.5",
                  on ? "border-navy-700 bg-navy-700" : "border-line bg-surface",
                )}
              >
                <Text className={cn("text-sm font-semibold", on ? "text-text-inverse" : "text-text")}>
                  {TAG_NAMES[tag]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Field label="Comment">
          <Textarea value={comment} placeholder="Share your experience" maxLength={480} onChangeText={setComment} />
        </Field>
      </Panel>
      {send.isError ? <Note tone="danger">{friendlyErrorMessage(send.error)}</Note> : null}
      <LinkButton label="Not now" onPress={() => router.dismissTo(bookingPath(id) as never)} />
    </Frame>
  );
}

export function RateScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useMyAfter(getApiClient(), id);
  const after: MyAfter | undefined = query.data;
  if (after?.can_review) return <RateForm id={id} />;
  return (
    <Frame
      title="Rate your rental"
      backTo={bookingPath(id)}
      footer={
        after ? (
          <MainButton onPress={() => router.dismissTo(BOOKINGS_PATH as never)}>
            Done
          </MainButton>
        ) : undefined
      }
    >
      {after ? (
        after.review ? (
          <Outcome icon="check" tone="good" title="Thank you" detail="Your feedback has been shared." />
        ) : (
          <Outcome icon="clock" tone="info" title="Not open yet" detail="You can rate this rental once it is complete." />
        )
      ) : query.isError ? (
        <Note tone="danger">{friendlyErrorMessage(query.error)}</Note>
      ) : (
        <Loading />
      )}
    </Frame>
  );
}

// C42 -----------------------------------------------------------------------------------------

export function ReceiptScreen({ id }: { id: string }) {
  const query = useReceipt(getApiClient(), id);
  const receipt = query.data;
  const rental = useMyVehicleRental(getApiClient(), id).data;
  const cover = resolveImageUrl(rental?.vehicle.cover_url ?? "");
  const download = useMutation({
    mutationFn: async (reference: string) => {
      const bytes = await request(() =>
        getApiClient().GET("/api/v1/me/rentals/vehicles/{booking_id}/receipt/pdf", {
          params: { path: { booking_id: id } },
          parseAs: "arrayBuffer",
        }),
      );
      await sharePdf(bytes as ArrayBuffer, `rental-receipt-${reference}.pdf`, "Rental receipt");
    },
  });
  return (
    <Frame
      title="Receipt"
      backTo={bookingPath(id)}
      footer={
        receipt ? (
          <MainButton
            loading={download.isPending}
            loadingLabel="Preparing"
            onPress={() => download.mutate(receipt.reference)}
          >
            Download or share PDF
          </MainButton>
        ) : undefined
      }
    >
      {receipt ? (
        <Panel>
          <Logo />
          <Rule />
          <Text accessibilityRole="header" className="text-xl font-extrabold text-text">
            Rental receipt
          </Text>
          <Text className="text-sm text-text-secondary">{`${receipt.reference} · ${momentOf(receipt.issued_at)}`}</Text>
          <Rule />
          {cover ? (
            <Image
              source={{ uri: cover }}
              accessible={false}
              contentFit="cover"
              style={{ width: "100%", aspectRatio: 2, borderRadius: 14 }}
            />
          ) : null}
          <Text className="text-base font-bold text-text">{receipt.vehicle_title}</Text>
          <Text className="text-sm text-text-secondary">{`${receipt.registration_number} · ${receipt.partner_name}`}</Text>
          <Text className="text-sm text-text-secondary">{`${momentOf(receipt.starts_at)} to ${momentOf(receipt.ends_at)}`}</Text>
          <Rule />
          {receipt.lines.map((line) => (
            <FactRow key={line.title} label={line.title} value={signedRupees(line.amount_paise)} />
          ))}
          <FactRow label="Total paid" value={rupees(receipt.paid_paise)} />
          <Rule />
          {receipt.charges.map((line) => (
            <FactRow key={line.title} label={`${line.title} (from deposit)`} value={rupees(line.amount_paise)} />
          ))}
          <FactRow label="Deposit returned" value={rupees(receipt.deposit_returned_paise)} />
          <FactRow label="Final cost" value={rupees(receipt.final_cost_paise)} />
          {receipt.due_paise > 0 ? <FactRow label="Still to pay" value={rupees(receipt.due_paise)} /> : null}
        </Panel>
      ) : query.isError ? (
        <ErrorState
          title="Could not load the receipt"
          message={friendlyErrorMessage(query.error)}
          actionLabel="Try again"
          onAction={() => void query.refetch()}
        />
      ) : (
        <Loading />
      )}
      {download.isError ? <Note tone="danger">{friendlyErrorMessage(download.error)}</Note> : null}
    </Frame>
  );
}
