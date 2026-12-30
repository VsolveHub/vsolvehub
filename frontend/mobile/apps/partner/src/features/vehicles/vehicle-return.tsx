// P31 to P35 and P37: one page that shows where the return stands.
import { getApiClient } from "@vsolve/mobile-core";
import {
  ErrorAnchor,
  Field,
  Text,
  cn,
  formatMoney,
  useScrollToError,
  useT,
  useTranslator,
} from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  PARTNER_BOOKINGS_PATH,
  partnerMoment,
  type PartnerRental,
} from "@vsolve/query/partner-vehicle-booking";
import { usePartnerRental } from "@vsolve/query/partner-vehicle-booking-api";
import {
  FUEL_LEVELS,
  fuelKey,
  isElectric,
  kilometres,
  wholeNumber,
  MAX_ODOMETER_KM,
  type ConditionAngle,
} from "@vsolve/query/vehicle-handover";
import {
  chargeAmount,
  chargeKey,
  claimKinds,
  claimPaise,
  claimedPaise,
  reasonKey,
  type ClaimKind,
  type RentalCharge,
  type VehicleReturn,
} from "@vsolve/query/vehicle-return";
import {
  EVIDENCE_SLOTS,
  useClaimsForm,
  useInspectionForm,
  useNotReturned,
  usePartnerReturn,
} from "@vsolve/query/vehicle-return-api";
import { useRouter } from "expo-router";
import { FilePlus2, Images } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Steps } from "@/features/shared-rides/kit";

import { BookedVehicle, CustomerRow } from "./booking-parts";
import { ConfirmSheet } from "./booking-sheets";
import { ComparePhotos, photosByAngle } from "./compare-photos";
import { ConditionPhotoGrid, EvidencePhotos, TakeConditionPhotos } from "./condition-photo-grid";
import { AfterRental, RentalFines } from "./vehicle-after";
import {
  Action,
  AmountLine,
  Note,
  Panel,
  PanelTitle,
  PickBox,
  Small,
  TextAction,
  TextBox,
  Title,
  VehicleFailed,
  VehicleLoading,
  VehicleScreen,
} from "./vehicle-kit";

interface StepProps {
  rental: PartnerRental;
  data: VehicleReturn;
}
type ClaimsForm = ReturnType<typeof useClaimsForm>;
interface ClaimProps extends StepProps {
  claims: ClaimsForm;
}

const chosenKinds = (claims: ClaimsForm) => Object.keys(claims.claims) as ClaimKind[];
const badAmount = (claims: ClaimsForm, kind: ClaimKind) => claimPaise(claims.claims[kind]!) === null;
/** What the server charges by itself: the extra distance and the late hours. */
const ownCharges = (data: VehicleReturn) => data.extra_km * data.extra_km_paise + (data.late_fee_paise || 0);

const minus = (paise: number) => `−${formatMoney(paise)}`;

function Customer({ rental }: { rental: PartnerRental }) {
  const t = useT();
  return (
    <CustomerRow
      rental={rental}
      {...(rental.licence_added ? { detail: t("vehicles.booking.licence") } : {})}
    />
  );
}

// P31 -----------------------------------------------------------------------------------------

function ConditionChip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      onPress={onPress}
      className={cn(
        "min-h-touch items-center justify-center rounded-xl border px-3 py-2",
        on ? "border-navy-700 bg-navy-700" : "border-line bg-surface active:bg-surface-hover",
      )}
    >
      <Text className={cn("text-sm font-bold", on ? "text-text-inverse" : "text-text")}>{label}</Text>
    </Pressable>
  );
}

/** What is wrong with the vehicle, with what each thing costs. */
function ConditionCard({ kinds, claims, tried }: { kinds: readonly ClaimKind[]; claims: ClaimsForm; tried: boolean }) {
  const t = useT();
  const chosen = chosenKinds(claims);
  return (
    <Panel>
      <PanelTitle>{t("vehicles.v3.condition")}</PanelTitle>
      <View className="flex-row flex-wrap gap-[7px]">
        <ConditionChip
          label={t("vehicles.v3.noIssues")}
          on={chosen.length === 0}
          onPress={() => chosen.forEach((kind) => claims.toggle(kind))}
        />
        {kinds.map((kind) => (
          <ConditionChip
            key={kind}
            label={t(chargeKey(kind))}
            on={chosen.includes(kind)}
            onPress={() => claims.toggle(kind)}
          />
        ))}
      </View>
      {chosen.map((kind) => (
        <ErrorAnchor key={kind}>
          <Field
            label={`${t(chargeKey(kind))} · ₹`}
            showOptional={false}
            error={tried && badAmount(claims, kind) ? t("vehicles.return.amountError") : undefined}
          >
            <TextBox
              keyboardType="decimal-pad"
              autoComplete="off"
              maxLength={10}
              value={claims.claims[kind]!.amount}
              onChangeText={(amount) => claims.change(kind, { amount })}
            />
          </Field>
        </ErrorAnchor>
      ))}
    </Panel>
  );
}

const CompareLink = ({ onPress }: { onPress: () => void }) => {
  const t = useT();
  return (
    <TextAction
      icon={Images}
      label={t("vehicles.v3.compare")}
      name={t("vehicles.return.compare")}
      onPress={onPress}
    />
  );
};

function Inspect({ rental, data, claims }: ClaimProps) {
  const t = useT();
  const { locale } = useTranslator();
  const scroll = useScrollToError();
  const electric = isElectric(rental.vehicle);
  const inspection = useInspectionForm(getApiClient(), rental.id, data, electric);
  const missing = useNotReturned(getApiClient(), rental.id);
  const [asking, setAsking] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [tried, setTried] = useState(false);
  const { form, change, problems } = inspection;
  const wrong = (field: (typeof problems)[number]) => problems.includes(field);
  const name = rental.customer_name;
  const { before } = data;
  const angles = data.angles as ConditionAngle[];
  const closing = wholeNumber(form.odometer, MAX_ODOMETER_KM);
  const fuel = wholeNumber(form.fuel, 100);
  const kinds = claimKinds({
    before,
    after: before && fuel !== null ? { ...before, fuel_percent: fuel } : null,
  });

  const mark = () => {
    if (!claims.claims.DAMAGE) claims.toggle("DAMAGE");
    setComparing(false);
  };
  if (comparing) {
    const after: Partial<Record<ConditionAngle, string>> = {};
    for (const angle of angles) {
      const photo = inspection.photos[angle];
      if (photo && photo.step !== "failed" && photo.preview) after[angle] = photo.preview;
    }
    return (
      <ComparePhotos
        rental={rental}
        angles={angles}
        before={photosByAngle(before)}
        after={after}
        takenAt={before?.recorded_at}
        returnedAt={data.returned_at ?? data.return_reported_at}
        onBack={() => setComparing(false)}
        onMark={mark}
      />
    );
  }

  const next = () => {
    setTried(true);
    // A charge for less fuel goes when the level is put right.
    if (claims.claims.FUEL && !kinds.includes("FUEL")) claims.toggle("FUEL");
    const amounts = chosenKinds(claims).filter((kind) => kinds.includes(kind));
    if (amounts.some((kind) => badAmount(claims, kind)) || !inspection.submit()) scroll.showFirstError();
  };
  const odometerError = wrong("odometer")
    ? t("vehicles.handover.odometer.error")
    : wrong("low")
      ? t("vehicles.return.odometerLow")
      : undefined;

  return (
    <VehicleScreen
      title={t("vehicles.return.title")}
      errorScroll={scroll}
      footer={
        <Action
          label={t("vehicles.v3.continue")}
          disabled={inspection.sending}
          busy={inspection.busy}
          onPress={next}
        />
      }
    >
      {data.return_reported_at && data.inspect_by ? (
        <Note tone="warning">
          {t("vehicles.return.reported", { name, when: partnerMoment(data.inspect_by, locale) })}
        </Note>
      ) : null}
      <Panel>
        <BookedVehicle rental={rental} />
        <ErrorAnchor>
          <Field label={t("vehicles.return.odometer")} showOptional={false} error={odometerError}>
            <TextBox
              keyboardType="number-pad"
              autoComplete="off"
              maxLength={9}
              value={form.odometer}
              onChangeText={(odometer) => change({ odometer })}
            />
          </Field>
        </ErrorAnchor>
        {before ? (
          <AmountLine
            label={t("vehicles.return.driven")}
            value={kilometres(Math.max(0, (closing ?? before.odometer_km) - before.odometer_km))}
          />
        ) : null}
        {electric ? (
          <ErrorAnchor>
            <Field
              label={t("vehicles.handover.battery")}
              showOptional={false}
              error={wrong("fuel") ? t("vehicles.handover.battery.error") : undefined}
            >
              <TextBox
                keyboardType="number-pad"
                autoComplete="off"
                maxLength={3}
                value={form.fuel}
                onChangeText={(value) => change({ fuel: value })}
              />
            </Field>
          </ErrorAnchor>
        ) : (
          <Field label={t("vehicles.handover.fuel")} showOptional={false}>
            <PickBox
              value={form.fuel}
              options={FUEL_LEVELS.map((level) => ({ value: String(level), label: t(fuelKey(level)) }))}
              onChange={(event) => change({ fuel: event.target.value })}
            />
          </Field>
        )}
      </Panel>
      <Panel>
        <TakeConditionPhotos
          title={t("vehicles.v3.returnPhotos")}
          end={before ? <CompareLink onPress={() => setComparing(true)} /> : undefined}
          angles={angles}
          photos={inspection.photos}
          missing={wrong("photos")}
          add={inspection.add}
          refuse={inspection.refuse}
        />
      </Panel>
      <ConditionCard kinds={kinds} claims={claims} tried={tried} />
      {inspection.refused ? (
        <Note tone="danger" alert>
          {inspection.refused}
        </Note>
      ) : null}
      {data.return_reported_at ? (
        <TextAction tone="danger" label={t("vehicles.return.notReturned")} onPress={() => setAsking(true)} />
      ) : null}
      <ConfirmSheet
        open={asking}
        busy={missing.isPending}
        problem={missing.isError ? friendlyErrorMessage(missing.error) : null}
        title={t("vehicles.return.notReturnedTitle")}
        action={t("vehicles.return.notReturnedConfirm")}
        keep={t("vehicles.return.back")}
        onClose={() => setAsking(false)}
        onConfirm={() => missing.mutate(undefined, { onSuccess: () => setAsking(false) })}
      >
        <Note tone="warning">{t("vehicles.return.notReturnedBody", { name })}</Note>
      </ConfirmSheet>
    </VehicleScreen>
  );
}

/** The inspection that was saved. Only the charges can still change. */
function Review({ rental, data, claims, onBack }: ClaimProps & { onBack: () => void }) {
  const t = useT();
  const scroll = useScrollToError();
  const [comparing, setComparing] = useState(false);
  const [tried, setTried] = useState(false);
  const { before, after } = data;
  const electric = isElectric(rental.vehicle);
  if (comparing) {
    return (
      <ComparePhotos
        rental={rental}
        angles={data.angles as ConditionAngle[]}
        before={photosByAngle(before)}
        after={photosByAngle(after)}
        takenAt={before?.recorded_at}
        returnedAt={data.returned_at ?? after?.recorded_at}
        onBack={() => setComparing(false)}
        onMark={() => {
          if (!claims.claims.DAMAGE) claims.toggle("DAMAGE");
          setComparing(false);
        }}
      />
    );
  }
  const done = () => {
    setTried(true);
    if (chosenKinds(claims).some((kind) => badAmount(claims, kind))) scroll.showFirstError();
    else onBack();
  };
  return (
    <VehicleScreen
      title={t("vehicles.return.title")}
      errorScroll={scroll}
      onBack={onBack}
      footer={<Action label={t("vehicles.v3.continue")} onPress={done} />}
    >
      <Panel>
        <BookedVehicle rental={rental} />
        {after ? (
          <>
            <AmountLine label={t("vehicles.v3.closingOdometer")} value={kilometres(after.odometer_km)} />
            <AmountLine label={t("vehicles.return.driven")} value={kilometres(data.driven_km ?? 0)} />
            <AmountLine
              label={t(electric ? "vehicles.handover.battery" : "vehicles.handover.fuel")}
              value={electric ? `${after.fuel_percent}%` : t(fuelKey(after.fuel_percent))}
            />
          </>
        ) : null}
      </Panel>
      {after ? (
        <Panel>
          <PanelTitle end={before ? <CompareLink onPress={() => setComparing(true)} /> : undefined}>
            {t("vehicles.v3.returnPhotos")}
          </PanelTitle>
          <ConditionPhotoGrid photos={after.photos} customerName={rental.customer_name} />
        </Panel>
      ) : null}
      <ConditionCard kinds={claimKinds(data)} claims={claims} tried={tried} />
    </VehicleScreen>
  );
}

// P34 -----------------------------------------------------------------------------------------

/** One charge with its reason, amount and proof. The reason moves between the charges. */
function Claim({
  rental,
  data,
  claims,
  kind,
  onKind,
  onBack,
}: ClaimProps & { kind: ClaimKind; onKind: (kind: ClaimKind) => void; onBack: () => void }) {
  const t = useT();
  const scroll = useScrollToError();
  const claim = claims.claims[kind];
  const over = claimedPaise(claims.claims, data) + (data.late_fee_paise || 0) - data.deposit_paise;
  const blank =
    claim !== undefined &&
    claim.amount === "" &&
    claim.note === "" &&
    EVIDENCE_SLOTS.every((slot) => !claims.photos[`${kind}:${slot}`]);
  /** One that was opened and left empty is not a charge. */
  const leave = (then: () => void) => {
    if (blank) claims.toggle(kind);
    then();
  };
  const amountError = claims.problems[kind] === "amount" ? t("vehicles.return.amountError") : undefined;
  return (
    <VehicleScreen
      title={t("vehicles.v3.raiseClaim")}
      errorScroll={scroll}
      onBack={() => leave(onBack)}
      footer={
        <Action
          label={t("vehicles.v3.sendClaim")}
          disabled={claims.sending}
          busy={claims.busy}
          onPress={() => {
            if (claims.submit()) return;
            const first = firstProblem(claims);
            if (first && first !== kind) onKind(first);
            else scroll.showFirstError();
          }}
        />
      }
    >
      <Panel>
        <BookedVehicle rental={rental} />
        <Field label={t("vehicles.v3.reason")} showOptional={false}>
          <PickBox
            value={kind}
            options={claimKinds(data).map((one) => ({ value: one, label: t(chargeKey(one)) }))}
            onChange={(event) => {
              const next = event.target.value as ClaimKind;
              if (next === kind) return;
              leave(() => {
                if (!claims.claims[next]) claims.toggle(next);
                onKind(next);
              });
            }}
          />
        </Field>
        <ErrorAnchor>
          <Field label={t("vehicles.v3.claimAmount")} showOptional={false} error={amountError}>
            <TextBox
              keyboardType="decimal-pad"
              autoComplete="off"
              maxLength={10}
              value={claim?.amount ?? ""}
              onChangeText={(amount) => claims.change(kind, { amount })}
            />
          </Field>
        </ErrorAnchor>
        <Field label={t("vehicles.return.note")} showOptional={false}>
          <TextBox maxLength={480} value={claim?.note ?? ""} onChangeText={(note) => claims.change(kind, { note })} />
        </Field>
      </Panel>
      <Note tone={over > 0 ? "warning" : "info"}>
        {t(over > 0 ? "vehicles.v3.claimAbove" : "vehicles.v3.claimWithin", { amount: formatMoney(Math.abs(over)) })}
      </Note>
      <Panel>
        <EvidencePhotos
          key={kind}
          slots={EVIDENCE_SLOTS.map((slot) => `${kind}:${slot}` as const)}
          photos={claims.photos}
          add={claims.add}
          refuse={claims.refuse}
        />
      </Panel>
      {claims.problems[kind] === "photo" ? (
        <ErrorAnchor>
          <Note tone="danger" alert>
            {t("vehicles.return.proofError")}
          </Note>
        </ErrorAnchor>
      ) : null}
      <Note>{t("vehicles.v3.canDispute")}</Note>
      {claims.refused ? (
        <Note tone="danger" alert>
          {claims.refused}
        </Note>
      ) : null}
      {claim && !blank ? (
        <TextAction
          tone="danger"
          label={t("vehicles.v3.removeCharge")}
          onPress={() => {
            claims.toggle(kind);
            onBack();
          }}
        />
      ) : null}
    </VehicleScreen>
  );
}

// P33 -----------------------------------------------------------------------------------------

/** The first charge that cannot be sent yet: no amount, or damage without a photo. */
function firstProblem(claims: ClaimsForm): ClaimKind | undefined {
  return chosenKinds(claims).find(
    (kind) =>
      badAmount(claims, kind) ||
      (kind === "DAMAGE" && EVIDENCE_SLOTS.every((slot) => !claims.sent[`${kind}:${slot}`])),
  );
}

function Settle({ rental, data, claims }: ClaimProps) {
  const t = useT();
  const { locale } = useTranslator();
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState<"review" | ClaimKind | null>(null);
  const back = () => setOpen(null);
  if (open === "review") return <Review rental={rental} data={data} claims={claims} onBack={back} />;
  if (open) {
    return <Claim rental={rental} data={data} claims={claims} kind={open} onKind={setOpen} onBack={back} />;
  }

  const chosen = chosenKinds(claims);
  const name = rental.customer_name;
  const extra = data.extra_km * data.extra_km_paise;
  const late = data.late_fee_paise || 0;
  const over = claimedPaise(claims.claims, data) + late - data.deposit_paise;
  const nothing = chosen.length === 0 && ownCharges(data) === 0;
  const send = () => {
    if (!claims.submit()) setOpen(firstProblem(claims) ?? null);
  };

  return (
    <VehicleScreen
      title={t("vehicles.return.settleTitle")}
      footer={
        <Action
          label={t(nothing ? "vehicles.return.refundFull" : "vehicles.return.send")}
          disabled={claims.sending}
          busy={claims.busy}
          onPress={nothing ? () => setConfirming(true) : send}
        />
      }
    >
      <Panel>
        <Customer rental={rental} />
        <BookedVehicle rental={rental} />
      </Panel>
      <Panel>
        <AmountLine label={t("vehicles.booking.deposit")} value={formatMoney(data.deposit_paise)} />
        {extra > 0 ? (
          <AmountLine label={t("vehicles.return.extraKm", { km: data.extra_km })} value={minus(extra)} />
        ) : null}
        {late > 0 ? <AmountLine label={t("vehicles.return.charge.LATE_FEE")} value={minus(late)} /> : null}
        {chosen.map((kind) => (
          <AmountLine
            key={kind}
            label={t(chargeKey(kind))}
            value={minus(claimPaise(claims.claims[kind]!) ?? 0)}
          />
        ))}
        <AmountLine
          strong
          ruled
          label={over > 0 ? t("vehicles.return.balanceDue") : t("vehicles.return.refund", { name })}
          value={formatMoney(Math.abs(over))}
        />
      </Panel>
      {data.inspect_by ? (
        <Note tone="warning">
          {t("vehicles.return.decideBy", { when: partnerMoment(data.inspect_by, locale) })}
        </Note>
      ) : null}
      {nothing ? null : <Note>{t("vehicles.return.canDispute", { name })}</Note>}
      {claims.refused ? (
        <Note tone="danger" alert>
          {claims.refused}
        </Note>
      ) : null}
      {chosen[0] ? (
        <TextAction
          icon={FilePlus2}
          label={t("vehicles.v3.addEvidence")}
          onPress={() => setOpen(chosen[0] ?? null)}
        />
      ) : (
        <TextAction label={t("vehicles.v3.reviewInspection")} onPress={() => setOpen("review")} />
      )}
      <ConfirmSheet
        danger={false}
        open={confirming}
        busy={claims.busy}
        problem={null}
        title={t("vehicles.return.refundTitle")}
        action={t("vehicles.return.refundFull")}
        keep={t("vehicles.return.back")}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          send();
        }}
      >
        <Note tone="warning">
          {t("vehicles.return.refundBody", { name, amount: formatMoney(data.deposit_paise) })}
        </Note>
      </ConfirmSheet>
    </VehicleScreen>
  );
}

// P35 -----------------------------------------------------------------------------------------

const PROGRESS = ["sent", "reply", "review", "decision"] as const;
/** How many of the four steps are behind us. */
const PASSED: Partial<Record<VehicleReturn["step"], number>> = { REPLY: 1, REVIEW: 2 };

const hasMore = (charge: RentalCharge) =>
  Boolean(charge.note || charge.dispute_reason || charge.decision_note || charge.evidence.length);

/** What was said about one charge, and its proof. */
function ChargeCard({ charge, name }: { charge: RentalCharge; name: string }) {
  const t = useT();
  return (
    <Panel>
      <AmountLine label={t(chargeKey(charge.kind))} value={formatMoney(charge.amount_paise)} />
      {charge.status === "DECIDED" ? (
        <AmountLine label={t("vehicles.return.approved")} value={formatMoney(chargeAmount(charge))} />
      ) : null}
      {charge.note ? <Small>{charge.note}</Small> : null}
      {charge.dispute_reason ? (
        <Small>{t("vehicles.return.reason", { reason: t(reasonKey(charge.dispute_reason)) })}</Small>
      ) : null}
      {charge.dispute_note ? (
        <Small>{t("vehicles.return.theirNote", { name, note: charge.dispute_note })}</Small>
      ) : null}
      {charge.decision_note ? (
        <Small>{t("vehicles.return.decision", { note: charge.decision_note })}</Small>
      ) : null}
      {charge.evidence.length > 0 ? <ConditionPhotoGrid photos={charge.evidence} customerName={name} /> : null}
    </Panel>
  );
}

function StatusNote({ rental, data, approved }: StepProps & { approved: number }) {
  const t = useT();
  const { locale } = useTranslator();
  const name = rental.customer_name;
  switch (data.step) {
    case "REPLY":
      return (
        <Note>
          {[
            t("vehicles.v3.waitingReply", { name }),
            data.reply_by ? t("vehicles.return.replyBy", { name, when: partnerMoment(data.reply_by, locale) }) : "",
          ]
            .filter(Boolean)
            .join(" ")}
        </Note>
      );
    case "REVIEW":
      return <Note>{t("vehicles.return.review")}</Note>;
    case "BALANCE":
      return (
        <Note tone="warning">
          {t("vehicles.return.balanceWaiting", { name, amount: formatMoney(data.balance_paise) })}
        </Note>
      );
    default:
      return (
        <Note tone="success">
          {t(data.refund_paise > 0 ? "vehicles.v3.claimDecided" : "vehicles.v3.claimApproved", {
            name,
            amount: formatMoney(approved),
          })}
        </Note>
      );
  }
}

function Status({ rental, data, onSettlement }: StepProps & { onSettlement: () => void }) {
  const t = useT();
  const router = useRouter();
  const passed = PASSED[data.step];
  const approved = data.charges.reduce((sum, charge) => sum + chargeAmount(charge), 0);
  const asked = data.charges.reduce((sum, charge) => sum + charge.amount_paise, 0);
  const settled = data.step === "SETTLED";
  return (
    <VehicleScreen
      title={t("vehicles.return.statusTitle")}
      footer={
        settled ? (
          <Action label={t("vehicles.v3.viewSettlement")} onPress={onSettlement} />
        ) : (
          <Action
            label={t("vehicles.v3.viewBookings")}
            onPress={() => router.replace(`${PARTNER_BOOKINGS_PATH}?tab=returned` as never)}
          />
        )
      }
    >
      <Title detail={data.charges.map((charge) => t(chargeKey(charge.kind))).join(" · ")}>
        {`#${rental.reference}`}
      </Title>
      <Panel>
        <AmountLine label={t("vehicles.v3.requested")} value={formatMoney(asked)} />
        <AmountLine
          strong
          ruled
          label={t("vehicles.return.approved")}
          value={passed === undefined ? formatMoney(approved) : t("vehicles.v3.pending")}
        />
      </Panel>
      <Panel>
        <Steps
          steps={PROGRESS.map((step) => ({ title: t(`vehicles.return.progress.${step}`) }))}
          done={passed ?? PROGRESS.length}
        />
      </Panel>
      <StatusNote rental={rental} data={data} approved={approved} />
      {data.charges.filter(hasMore).map((charge) => (
        <ChargeCard key={charge.id} charge={charge} name={rental.customer_name} />
      ))}
      {settled ? null : <RentalFines bookingId={rental.id} />}
    </VehicleScreen>
  );
}

// P37 -----------------------------------------------------------------------------------------

function Completed({ rental, data }: StepProps) {
  const t = useT();
  const router = useRouter();
  const recovered = data.deposit_used_paise + (data.balance_paid_at ? data.balance_paise : 0);
  return (
    <VehicleScreen
      title={t("vehicles.after.done.title")}
      footer={<Action label={t("vehicles.v3.done")} onPress={() => router.replace("/home" as never)} />}
    >
      <AfterRental
        bookingId={rental.id}
        vehicle={<BookedVehicle rental={rental} />}
        lines={
          recovered > 0 ? (
            <AmountLine label={t("vehicles.return.recovered")} value={formatMoney(recovered)} />
          ) : null
        }
      />
    </VehicleScreen>
  );
}

// The page ------------------------------------------------------------------------------------

function Returning({ rental, data }: StepProps) {
  // Kept here, so what was marked during the inspection is there in the settlement.
  const claims = useClaimsForm(getApiClient(), rental.id);
  const [settlement, setSettlement] = useState(false);
  if (data.step === "RETURN") return <Inspect rental={rental} data={data} claims={claims} />;
  if (data.step === "INSPECTION") return <Settle rental={rental} data={data} claims={claims} />;
  const decided = data.charges.some((charge) => charge.status === "DECIDED");
  if (data.step === "SETTLED" && (settlement || !decided)) return <Completed rental={rental} data={data} />;
  return <Status rental={rental} data={data} onSettlement={() => setSettlement(true)} />;
}

export function VehicleReturnView({ rental }: { rental: PartnerRental }) {
  const query = usePartnerReturn(getApiClient(), rental.id);
  if (!query.data) return <NotReady error={query.error} onRetry={() => void query.refetch()} />;
  return <Returning rental={rental} data={query.data} />;
}

function NotReady({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const t = useT();
  const title = t("vehicles.return.title");
  return error ? (
    <VehicleFailed title={title} heading={t("vehicles.return.loadFailed")} error={error} onRetry={onRetry} />
  ) : (
    <VehicleLoading title={title} label={t("vehicles.return.loading")} />
  );
}

export function VehicleReturnPage({ bookingId }: { bookingId: string }) {
  const query = usePartnerRental(getApiClient(), bookingId);
  if (!query.data) return <NotReady error={query.error} onRetry={() => void query.refetch()} />;
  return <VehicleReturnView rental={query.data} />;
}
