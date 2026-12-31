import { getApiClient } from "@vsolve/mobile-core";
import {
  ErrorAnchor,
  Field,
  useScrollToError,
  useT,
  useToast,
  useTranslator,
} from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  partnerBookingPath,
  partnerMoment,
  type PartnerRental,
} from "@vsolve/query/partner-vehicle-booking";
import { usePartnerRental } from "@vsolve/query/partner-vehicle-booking-api";
import {
  CODE_LENGTH,
  FUEL_LEVELS,
  LICENCE_CHECKS,
  blockedKey,
  fuelKey,
  handoverOpensAt,
  handoverPage,
  isElectric,
  itemKey,
  type HandoverItem,
  type LicenceCheck,
  type PartnerHandover,
} from "@vsolve/query/vehicle-handover";
import {
  useConditionForm,
  useHandoverCode,
  useLicenceCheck,
  usePartnerHandover,
  useTimeLeft,
} from "@vsolve/query/vehicle-handover-api";
import { useRouter } from "expo-router";
import { CircleAlert, CircleCheck, Clock3 } from "lucide-react-native";
import { useState, type ReactNode } from "react";

import { openSupportCall } from "@/features/support/contact";

import { ActiveVehicle } from "./active-vehicle";
import { BookedVehicle, CustomerRow, TripCard } from "./booking-parts";
import { ConfirmSheet } from "./booking-sheets";
import { ConditionPhotoGrid, TakeConditionPhotos } from "./condition-photo-grid";
import { LicencePanel } from "./licence-panel";
import {
  Action,
  CheckRow,
  CodeBoxes,
  Note,
  Panel,
  PanelTitle,
  PickBox,
  Result,
  TextAction,
  TextBox,
  Title,
  VehicleFailed,
  VehicleLoading,
  VehicleScreen,
} from "./vehicle-kit";

interface StepProps {
  rental: PartnerRental;
  handover: PartnerHandover;
}

const Refused = ({ error }: { error: unknown }) =>
  error ? (
    <Note tone="danger" alert>
      {friendlyErrorMessage(error)}
    </Note>
  ) : null;

/** The customer, and whether they added a licence. */
function Customer({ rental }: { rental: PartnerRental }) {
  const t = useT();
  return (
    <CustomerRow
      rental={rental}
      {...(rental.licence_added ? { detail: t("vehicles.booking.licence") } : {})}
    />
  );
}

// P25 -----------------------------------------------------------------------------------------

function LicenceStep({ rental }: { rental: PartnerRental }) {
  const t = useT();
  const scroll = useScrollToError();
  const check = useLicenceCheck(getApiClient(), rental.id);
  const [seen, setSeen] = useState<readonly LicenceCheck[]>([]);
  const [tried, setTried] = useState(false);
  const [reporting, setReporting] = useState(false);
  const all = seen.length === LICENCE_CHECKS.length;

  const confirm = () => {
    setTried(true);
    if (all) check.mutate(true);
    else scroll.showFirstError();
  };

  return (
    <VehicleScreen
      title={t("vehicles.booking.startHandover")}
      step={1}
      errorScroll={scroll}
      footer={
        <>
          <TextAction
            label={t("vehicles.handover.licence.problem")}
            disabled={check.isPending}
            onPress={() => setReporting(true)}
          />
          <Action
            label={t("vehicles.handover.licence.matches")}
            busy={check.isPending && !reporting}
            onPress={confirm}
          />
        </>
      }
    >
      <Title>{t("vehicles.handover.start.title")}</Title>
      <Panel>
        <Customer rental={rental} />
        <LicencePanel bookingId={rental.id} />
      </Panel>
      <Panel>
        {LICENCE_CHECKS.map((item) => (
          <CheckRow
            key={item}
            label={t(`vehicles.handover.licence.${item}`)}
            on={seen.includes(item)}
            onChange={(on) => setSeen((now) => (on ? [...now, item] : now.filter((one) => one !== item)))}
          />
        ))}
      </Panel>
      {tried && !all ? (
        <ErrorAnchor>
          <Note tone="danger" alert>
            {t("vehicles.handover.licence.checkAll")}
          </Note>
        </ErrorAnchor>
      ) : null}
      {reporting ? null : <Refused error={check.error} />}
      <ConfirmSheet
        open={reporting}
        busy={check.isPending}
        problem={check.isError ? friendlyErrorMessage(check.error) : null}
        title={t("vehicles.handover.licence.problemTitle")}
        action={t("vehicles.handover.licence.report")}
        keep={t("vehicles.handover.licence.back")}
        onClose={() => setReporting(false)}
        onConfirm={() => check.mutate(false)}
      >
        <Note tone="warning">{t("vehicles.handover.licence.problemBody")}</Note>
      </ConfirmSheet>
    </VehicleScreen>
  );
}

// P26 -----------------------------------------------------------------------------------------

function RecordStep({ rental, handover }: StepProps) {
  const t = useT();
  const scroll = useScrollToError();
  const { vehicle } = rental;
  const record = useConditionForm(getApiClient(), rental.id, handover, vehicle);
  const { form, change, problems } = record;
  const wrong = (field: (typeof problems)[number]) => problems.includes(field);
  const toggle = (item: HandoverItem, on: boolean) =>
    change({ items: on ? [...form.items, item] : form.items.filter((one) => one !== item) });
  const difference = handover.condition?.difference;

  return (
    <VehicleScreen
      title={t("vehicles.handover.record.title")}
      step={2}
      errorScroll={scroll}
      footer={
        <Action
          label={t("vehicles.handover.send")}
          disabled={record.sending}
          busy={record.busy}
          onPress={() => {
            if (!record.submit()) scroll.showFirstError();
          }}
        />
      }
    >
      {difference ? (
        <Note tone="warning" title={t("vehicles.handover.different")}>
          {difference}
        </Note>
      ) : null}
      <Panel>
        <BookedVehicle rental={rental} />
        <ErrorAnchor>
          <Field
            label={t("vehicles.handover.odometer")}
            showOptional={false}
            error={wrong("odometer") ? t("vehicles.handover.odometer.error") : undefined}
          >
            <TextBox
              keyboardType="number-pad"
              autoComplete="off"
              maxLength={9}
              value={form.odometer}
              onChangeText={(odometer) => change({ odometer })}
            />
          </Field>
        </ErrorAnchor>
        {isElectric(vehicle) ? (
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
                onChangeText={(fuel) => change({ fuel })}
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
          angles={handover.angles}
          photos={record.photos}
          missing={wrong("photos")}
          add={record.add}
          refuse={record.refuse}
        />
        <Field label={t("vehicles.handover.marks")} showOptional={false}>
          <TextBox maxLength={480} value={form.marks} onChangeText={(marks) => change({ marks })} />
        </Field>
      </Panel>
      <Panel>
        <PanelTitle>{t("vehicles.handover.items")}</PanelTitle>
        {handover.items.map((item) => (
          <CheckRow
            key={item}
            label={t(itemKey(item))}
            on={form.items.includes(item)}
            onChange={(on) => toggle(item, on)}
          />
        ))}
      </Panel>
      {record.refused ? (
        <Note tone="danger" alert>
          {record.refused}
        </Note>
      ) : null}
    </VehicleScreen>
  );
}

function AnswerStep({
  rental,
  handover,
  different,
  action,
}: StepProps & { different: boolean; action: ReactNode }) {
  const t = useT();
  const { condition } = handover;
  const name = rental.customer_name;
  return (
    <VehicleScreen title={t("vehicles.handover.condition")} step={3} footer={action}>
      <Result
        icon={different ? CircleAlert : Clock3}
        tone={different ? "warn" : "info"}
        title={t(different ? "vehicles.handover.different" : "vehicles.handover.waiting", { name })}
        detail={
          different
            ? condition?.difference || t("vehicles.handover.differentBody")
            : t("vehicles.handover.waitingBody")
        }
      />
      <Panel>
        <Customer rental={rental} />
        {condition ? <ConditionPhotoGrid photos={condition.photos} customerName={name} /> : null}
      </Panel>
    </VehicleScreen>
  );
}

function CodeStep({ rental }: { rental: PartnerRental }) {
  const t = useT();
  const { locale } = useTranslator();
  // The checks can be done early, but the rental starts at the time it is paid from.
  const early = useTimeLeft(rental.starts_at) > 0;
  const router = useRouter();
  const scroll = useScrollToError();
  const enter = useHandoverCode(getApiClient(), rental.id);
  const [code, setCode] = useState("");
  const [short, setShort] = useState(false);
  const name = rental.customer_name;

  const send = () => {
    if (early) return;
    if (code.length !== CODE_LENGTH) {
      setShort(true);
      scroll.showFirstError();
      return;
    }
    enter.mutate(code, { onSuccess: () => router.replace(partnerBookingPath(rental.id) as never) });
  };
  const problem = short
    ? t("vehicles.handover.code.short")
    : enter.wrong
      ? t("vehicles.handover.code.wrong", { name })
      : null;

  return (
    <VehicleScreen
      title={t("vehicles.handover.code")}
      step={3}
      errorScroll={scroll}
      footer={
        <Action
          label={t("vehicles.handover.finish")}
          busy={enter.isPending}
          disabled={early}
          onPress={send}
        />
      }
    >
      <Panel>
        <Customer rental={rental} />
        <BookedVehicle rental={rental} />
      </Panel>
      <Result
        icon={CircleCheck}
        title={t("vehicles.handover.confirmed")}
        detail={t("vehicles.handover.askCode", { name })}
      />
      {early ? (
        <Note>{t("vehicles.handover.code.from", { when: partnerMoment(rental.starts_at, locale) })}</Note>
      ) : null}
      <CodeBoxes
        length={CODE_LENGTH}
        invalid={problem !== null}
        accessibilityLabel={t("vehicles.handover.code")}
        value={code}
        onChangeText={(text) => {
          setCode(text.replace(/\D/g, ""));
          setShort(false);
          if (enter.isError) enter.reset();
        }}
        onSubmitEditing={send}
      />
      {problem ? (
        <ErrorAnchor>
          <Note tone="danger" alert>
            {problem}
          </Note>
        </ErrorAnchor>
      ) : null}
      {enter.wrong ? null : <Refused error={enter.error} />}
    </VehicleScreen>
  );
}

// The page ------------------------------------------------------------------------------------

function Handover({ rental }: { rental: PartnerRental }) {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const { notify } = useToast();
  const query = usePartnerHandover(getApiClient(), rental.id);
  // The record being updated. A newer one closes the form by itself.
  const [updating, setUpdating] = useState<string | null>(null);
  const { data: handover } = query;
  if (!handover) return <NotReady error={query.error} onRetry={() => void query.refetch()} />;

  const name = rental.customer_name;
  const page = handoverPage(handover);
  const support = <Action label={t("vehicles.handover.support")} onPress={openSupportCall} />;
  switch (page) {
    case "done":
      return <ActiveVehicle rental={rental} />;
    case "licence":
      return <LicenceStep rental={rental} />;
    case "condition":
      return <RecordStep rental={rental} handover={handover} />;
    case "code":
      return <CodeStep rental={rental} />;
    case "different":
      return updating === handover.condition?.id ? (
        <RecordStep rental={rental} handover={handover} />
      ) : (
        <AnswerStep
          rental={rental}
          handover={handover}
          different
          action={
            <Action
              label={t("vehicles.handover.update")}
              onPress={() => setUpdating(handover.condition?.id ?? null)}
            />
          }
        />
      );
    case "waiting":
      return (
        <AnswerStep
          rental={rental}
          handover={handover}
          different={false}
          action={
            <Action
              label={t("vehicles.handover.check")}
              onPress={() =>
                void query.refetch().then(({ data }) => {
                  if (data?.step === "WAITING") notify(t("vehicles.handover.stillWaiting", { name }), "info");
                })
              }
            />
          }
        />
      );
    case "mismatch":
      return (
        <VehicleScreen title={t("vehicles.booking.startHandover")} step={1} footer={support}>
          <Title>{t("vehicles.handover.start.title")}</Title>
          <Panel>
            <Customer rental={rental} />
            <LicencePanel bookingId={rental.id} />
          </Panel>
          <Note tone="warning">{t("vehicles.handover.mismatch")}</Note>
        </VehicleScreen>
      );
    case "early":
    case "blocked": {
      const early = page === "early";
      const back = () => router.replace(partnerBookingPath(rental.id) as never);
      return (
        <VehicleScreen
          title={t("vehicles.booking.activity.handover")}
          footer={
            early ? (
              <Action label={t("vehicles.booking.view")} onPress={back} />
            ) : (
              <>
                <TextAction label={t("vehicles.booking.view")} onPress={back} />
                {support}
              </>
            )
          }
        >
          <Result
            icon={early ? Clock3 : CircleAlert}
            tone="warn"
            title={t(early ? "vehicles.handover.early" : "vehicles.handover.blocked")}
            detail={
              early
                ? t("vehicles.handover.earlyBody", { when: partnerMoment(handoverOpensAt(rental.starts_at), locale) })
                : t(blockedKey(handover.blocked))
            }
          />
          <TripCard rental={rental} />
        </VehicleScreen>
      );
    }
  }
}

function NotReady({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const t = useT();
  const title = t("vehicles.booking.activity.handover");
  return error ? (
    <VehicleFailed title={title} heading={t("vehicles.handover.loadFailed")} error={error} onRetry={onRetry} />
  ) : (
    <VehicleLoading title={title} label={t("vehicles.handover.loading")} />
  );
}

/** P25 and P26: one page that shows the step the server is on. */
export function VehicleHandover({ bookingId }: { bookingId: string }) {
  const query = usePartnerRental(getApiClient(), bookingId);
  if (!query.data) return <NotReady error={query.error} onRetry={() => void query.refetch()} />;
  return <Handover rental={query.data} />;
}
