// C33: help and emergency. 112 is always first, even while nothing else has loaded.
import { getApiClient } from "@vsolve/mobile-core";
import { Button, ErrorAnchor, ErrorScrollScope, Field, Input, Textarea, useScrollToError } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { bookingPath, periodOf, type VehicleRental } from "@vsolve/query/vehicle-booking";
import { useMyVehicleRental } from "@vsolve/query/vehicle-booking-api";
import {
  CASE_NAMES,
  EMERGENCY_NUMBER,
  REPORT_KINDS,
  openCases,
  type ReportKind,
  type RoadCase,
} from "@vsolve/query/vehicle-road";
import { useMyRoad, useReportForm } from "@vsolve/query/vehicle-road-api";
import { useRouter } from "expo-router";
import { BatteryWarning, CarFront, Headset, KeyRound, MapPin, Phone, ShieldAlert, Wrench, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { Linking, View } from "react-native";

import { getDevicePosition, locateErrorMessage } from "@/features/addresses/locate-device";
import { talkToUsUrl } from "@/lib/support";
import { MainButton } from "@/features/pickup-drop";

import { AddConditionPhotos } from "./condition-photos";
import { Heading, LinkButton, Note, Panel, Row } from "./kit";
import { Frame } from "./licence-screens";
import { PinMap } from "./pin-map";
import { Outcome, VehicleLine } from "./rental-parts";

const ICONS: Record<ReportKind, LucideIcon> = {
  BREAKDOWN: Wrench,
  ACCIDENT: ShieldAlert,
  TYRE_BATTERY: BatteryWarning,
  LOST_KEY: KeyRound,
};

const call = (number: string) => () => void Linking.openURL(`tel:${number}`);

const Emergency = () => (
  <Panel className="border-danger-text bg-danger-surface">
    <Row icon={Phone} title="Emergency" detail={EMERGENCY_NUMBER} onPress={call(EMERGENCY_NUMBER)} />
  </Panel>
);

function ReportedCase({ report }: { report: RoadCase }) {
  return (
    <Panel>
      <Row
        icon={report.kind === "NOT_RETURNED" ? CarFront : ICONS[report.kind]}
        title={`${CASE_NAMES[report.kind]} · #${report.number}`}
        detail={report.partner_helping_at ? "The partner is arranging help." : "Sent. Support will call you."}
      />
    </Panel>
  );
}

function Report({
  id,
  kind,
  rental,
  onSent,
}: {
  id: string;
  kind: ReportKind;
  rental: VehicleRental | undefined;
  onSent: (number: string) => void;
}) {
  const scroll = useScrollToError();
  const report = useReportForm(getApiClient(), id, kind);
  const [locating, setLocating] = useState(false);
  const [locationProblem, setLocationProblem] = useState<string | null>(null);
  const accident = kind === "ACCIDENT";
  const sent = report.done?.cases.find((one) => one.kind === kind && one.status !== "RESOLVED");
  if (sent && report.done) {
    return (
      <>
        <Outcome icon="clock" tone="info" title="Report sent" detail={`Case #${sent.number} · Support will call you.`} />
        {rental ? (
          <Panel>
            <VehicleLine
              title={rental.vehicle.title}
              coverUrl={rental.vehicle.cover_url}
              specs={rental.vehicle}
              period={periodOf(rental)}
            />
          </Panel>
        ) : null}
        <MainButton onPress={() => onSent(sent.number)}>
          Back to rental
        </MainButton>
      </>
    );
  }
  const locate = async () => {
    setLocating(true);
    setLocationProblem(null);
    try {
      const { coords } = await getDevicePosition();
      report.change({ position: { latitude: coords.latitude, longitude: coords.longitude } });
    } catch (error) {
      setLocationProblem(locateErrorMessage(error));
    } finally {
      setLocating(false);
    }
  };
  return (
    <ErrorScrollScope scroll={scroll}>
      <View className="gap-3.5">
        <Heading>{CASE_NAMES[kind]}</Heading>
        {accident ? (
          <>
            <Note tone="warning">{`Make sure everyone is safe. Call ${EMERGENCY_NUMBER} if needed.`}</Note>
            {rental?.partner_phone ? (
              <LinkButton label="Call partner" icon={Phone} onPress={call(rental.partner_phone)} />
            ) : null}
            <Field label="Report number">
              <Input
                value={report.form.reportNumber}
                placeholder="Enter report number"
                maxLength={60}
                onChangeText={(reportNumber) => report.change({ reportNumber })}
              />
            </Field>
          </>
        ) : null}
        <Panel>
          {report.form.position ? <PinMap {...report.form.position} title="Where you are" /> : null}
          <Field label="Where are you?">
            <Input
              value={report.form.place}
              placeholder="Road, area or landmark"
              maxLength={240}
              onChangeText={(place) => report.change({ place })}
            />
          </Field>
          <Button variant="outline" loading={locating} loadingLabel="Finding you" onPress={() => void locate()}>
            {report.form.position ? "Location added" : "Share my location"}
          </Button>
          {locationProblem ? <Note tone="warning" icon={MapPin}>{locationProblem}</Note> : null}
        </Panel>
        <ErrorAnchor>
          <Field
            label="What happened?"
            showOptional={false}
            error={report.missing ? "Describe the problem." : undefined}
          >
            <Textarea
              value={report.form.description}
              placeholder="Describe the problem"
              maxLength={960}
              onChangeText={(description) => report.change({ description })}
            />
          </Field>
        </ErrorAnchor>
        <AddConditionPhotos photos={report.photos} add={report.add} refuse={report.refuse} detail="Show what you see" />
        {report.refused ? <Note tone="danger">{report.refused}</Note> : null}
        <MainButton
          disabled={report.sending}
          loading={report.busy}
          loadingLabel="Sending"
          onPress={() => {
            if (!report.submit()) scroll.showFirstError();
          }}
        >
          Send report
        </MainButton>
      </View>
    </ErrorScrollScope>
  );
}

export function HelpScreen({ id }: { id: string }) {
  const router = useRouter();
  const road = useMyRoad(getApiClient(), id);
  const rental = useMyVehicleRental(getApiClient(), id).data;
  const [kind, setKind] = useState<ReportKind | null>(null);
  const cases = road.data ? openCases(road.data) : [];
  return (
    <Frame title="Help and emergency" backTo={bookingPath(id)}>
      <Emergency />
      {kind ? (
        <>
          <Report id={id} kind={kind} rental={rental} onSent={() => router.dismissTo(bookingPath(id) as never)} />
          <LinkButton label="Choose something else" onPress={() => setKind(null)} />
        </>
      ) : (
        <>
          {cases.map((report) => (
            <ReportedCase key={report.id} report={report} />
          ))}
          {road.isError ? <Note tone="danger">{friendlyErrorMessage(road.error)}</Note> : null}
          <Panel>
            {REPORT_KINDS.map((one) => (
              <Row key={one} icon={ICONS[one]} title={CASE_NAMES[one]} onPress={() => setKind(one)} />
            ))}
          </Panel>
          <Panel>
            <Row
              icon={Headset}
              title="Talk to support"
              detail="Call or chat"
              onPress={() => void Linking.openURL(talkToUsUrl("Hi, I need help with my self-drive rental."))}
            />
          </Panel>
        </>
      )}
    </Frame>
  );
}
