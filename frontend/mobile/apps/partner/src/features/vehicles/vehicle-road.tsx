// P28 to P30: more days, running late and roadside help.
import { getApiClient } from "@vsolve/mobile-core";
import { formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { partnerBookingPath, partnerMoment, type PartnerRental } from "@vsolve/query/partner-vehicle-booking";
import { usePartnerRental } from "@vsolve/query/partner-vehicle-booking-api";
import { caseKey, type RentalExtension, type RoadCase, type VehicleRoad } from "@vsolve/query/vehicle-road";
import {
  useAnswerExtension,
  useHelping,
  usePartnerRoad,
  useReportOverdue,
} from "@vsolve/query/vehicle-road-api";
import { useRouter } from "expo-router";
import { CircleCheck, MapPin, Phone, TimerOff, Wrench } from "lucide-react-native";
import { useState } from "react";
import { Linking } from "react-native";

import { openSupportCall } from "@/features/support/contact";

import { BookedVehicle, CustomerRow, callCustomer } from "./booking-parts";
import { ConditionPhotoGrid } from "./condition-photo-grid";
import { PlaceMap } from "./place-map";
import {
  Action,
  AmountLine,
  EmptyList,
  InfoRow,
  Note,
  Outline,
  Panel,
  PanelTitle,
  Result,
  Rule,
  Small,
  TextAction,
  Title,
  VehicleFailed,
  VehicleLoading,
  VehicleScreen,
  VehicleSheet,
} from "./vehicle-kit";

/** P28: the request, and the answer to it. */
export function ExtensionRequest({
  rental,
  extension,
  open,
  onClose,
}: {
  rental: PartnerRental;
  extension: RentalExtension;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const { locale } = useTranslator();
  const answer = useAnswerExtension(getApiClient(), rental.id, extension.id);
  const send = (approve: boolean) => () => answer.mutate(approve, { onSuccess: onClose });
  return (
    <VehicleSheet
      open={open}
      title={t("vehicles.road.extension.title")}
      onClose={() => {
        if (!answer.isPending) onClose();
      }}
      footer={
        <>
          <TextAction
            label={t("vehicles.road.extension.decline")}
            disabled={answer.isPending}
            onPress={send(false)}
          />
          <Action label={t("vehicles.road.extension.approve")} busy={answer.isPending} onPress={send(true)} />
        </>
      }
    >
      <CustomerRow
        rental={rental}
        {...(rental.licence_added ? { detail: t("vehicles.booking.licence") } : {})}
      />
      <BookedVehicle rental={rental} />
      <Panel>
        <AmountLine
          label={t("vehicles.road.extension.days")}
          value={t("vehicles.v3.days", { count: extension.days })}
        />
        <AmountLine label={t("vehicles.road.extension.newReturn")} value={partnerMoment(extension.ends_at, locale)} />
        <AmountLine
          strong
          ruled
          label={t("vehicles.road.extension.earn")}
          value={t("vehicles.v3.more", { amount: formatMoney(extension.rent_paise) })}
        />
      </Panel>
      <Note tone="success">{t("vehicles.road.extension.free")}</Note>
      <Small>{t("vehicles.road.extension.answerBy", { when: partnerMoment(extension.expires_at, locale) })}</Small>
      {answer.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(answer.error)}
        </Note>
      ) : null}
    </VehicleSheet>
  );
}

interface PageProps {
  rental: PartnerRental;
  road: VehicleRoad;
}

/** P29. */
function Late({ rental, road }: PageProps) {
  const t = useT();
  const { locale } = useTranslator();
  const report = useReportOverdue(getApiClient(), rental.id);
  const { late } = road;
  const [hours, minutes] = [Math.floor(late.minutes / 60), late.minutes % 60];
  const alerted = road.cases.find((one) => one.kind === "NOT_RETURNED" && one.status !== "RESOLVED");
  const heading =
    late.minutes <= 0
      ? t("vehicles.road.late.onTime")
      : minutes === 0
        ? t("vehicles.v3.hoursLate", { count: hours })
        : t("vehicles.road.late.heading", { hours, minutes });
  return (
    <VehicleScreen
      title={t("vehicles.road.late.title")}
      footer={
        <>
          {alerted || late.hours === 0 ? null : (
            <TextAction
              label={t("vehicles.road.late.report")}
              disabled={report.isPending}
              onPress={() => report.mutate()}
            />
          )}
          <Action icon={Phone} label={t("vehicles.road.late.call")} onPress={callCustomer(rental)} />
        </>
      }
    >
      <Result
        icon={late.minutes > 0 ? TimerOff : CircleCheck}
        tone={late.minutes > 0 ? "bad" : "info"}
        title={heading}
        detail={t("vehicles.road.late.due", { when: partnerMoment(road.ends_at, locale) })}
      />
      <Panel>
        <CustomerRow
          rental={rental}
          {...(rental.licence_added ? { detail: t("vehicles.booking.licence") } : {})}
        />
        <Rule />
        <BookedVehicle rental={rental} />
        {late.hours > 0 ? (
          <>
            <Rule />
            <AmountLine
              label={t("vehicles.road.late.fee", { hours: late.hours, rate: formatMoney(late.per_hour_paise) })}
              value={formatMoney(late.fee_paise)}
            />
          </>
        ) : null}
      </Panel>
      {late.minutes > 0 && late.hours === 0 ? <Note>{t("vehicles.road.late.free")}</Note> : null}
      {road.next_booking_at ? (
        <Note tone="warning">
          {t("vehicles.road.late.next", { when: partnerMoment(road.next_booking_at, locale) })}
        </Note>
      ) : null}
      {alerted ? <Note tone="success">{t("vehicles.road.late.alerted", { number: alerted.number })}</Note> : null}
      {report.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(report.error)}
        </Note>
      ) : null}
    </VehicleScreen>
  );
}

const mapsUrl = (report: RoadCase) =>
  report.latitude && report.longitude
    ? `https://www.google.com/maps/search/?api=1&query=${report.latitude},${report.longitude}`
    : null;

/** P30: one report at a time, the open one first. */
function Help({ rental, road }: PageProps) {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const helping = useHelping(getApiClient(), rental.id);
  const [picked, setPicked] = useState<string | null>(null);
  const report =
    road.cases.find((one) => one.id === picked) ??
    road.cases.find((one) => one.status !== "RESOLVED") ??
    road.cases[0];
  const title = t("vehicles.road.help.title");
  if (!report) {
    return (
      <VehicleScreen
        title={title}
        footer={<Action icon={Phone} label={t("vehicles.road.late.call")} onPress={callCustomer(rental)} />}
      >
        <EmptyList icon={Wrench} title={t("vehicles.road.help.none")}>
          <Outline label={t("vehicles.handover.support")} onPress={openSupportCall} />
        </EmptyList>
      </VehicleScreen>
    );
  }
  const name = rental.customer_name;
  const maps = mapsUrl(report);
  const open = report.status !== "RESOLVED";
  const waiting = open && !report.partner_helping_at && report.kind !== "NOT_RETURNED";
  const others = road.cases.filter((one) => one.id !== report.id);
  return (
    <VehicleScreen
      title={title}
      footer={
        waiting ? (
          <Action
            label={t("vehicles.road.help.arrange")}
            busy={helping.isPending}
            onPress={() => helping.mutate(report.id)}
          />
        ) : (
          <Action
            label={t("vehicles.v3.done")}
            onPress={() => router.replace(partnerBookingPath(rental.id) as never)}
          />
        )
      }
    >
      <Title
        detail={t("vehicles.v3.case", { number: report.number, when: partnerMoment(report.created_at, locale) })}
      >
        {t(caseKey(report.kind))}
      </Title>
      {open ? null : <Note tone="success">{t("vehicles.v3.resolved", { name })}</Note>}
      {open && report.partner_helping_at ? (
        <Note tone="success">{t("vehicles.road.help.arranging", { name })}</Note>
      ) : null}
      <Panel>
        <CustomerRow rental={rental} detail={`#${rental.reference}`} />
        {report.place || maps ? (
          <>
            <PlaceMap name={report.place} latitude={report.latitude} longitude={report.longitude} />
            <InfoRow
              icon={MapPin}
              title={report.place || t("vehicles.road.help.map")}
              detail={report.description}
              {...(maps ? { onPress: () => void Linking.openURL(maps) } : {})}
            />
          </>
        ) : (
          <InfoRow icon={Wrench} title={t(caseKey(report.kind))} detail={report.description} />
        )}
        {report.report_number ? (
          <Small>{t("vehicles.road.help.reportNumber", { number: report.report_number })}</Small>
        ) : null}
      </Panel>
      {report.photos.length > 0 ? (
        <Panel>
          <PanelTitle>{t("vehicles.v3.customerPhotos")}</PanelTitle>
          <ConditionPhotoGrid wide photos={report.photos} customerName={name} />
        </Panel>
      ) : null}
      <TextAction icon={Phone} label={t("vehicles.road.late.call")} onPress={callCustomer(rental)} />
      {helping.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(helping.error)}
        </Note>
      ) : null}
      {others.length > 0 ? (
        <Panel>
          {others.map((one) => (
            <InfoRow
              key={one.id}
              icon={Wrench}
              title={t(caseKey(one.kind))}
              detail={t("vehicles.v3.case", { number: one.number, when: partnerMoment(one.created_at, locale) })}
              onPress={() => setPicked(one.id)}
            />
          ))}
        </Panel>
      ) : null}
    </VehicleScreen>
  );
}

function Page({ bookingId, help }: { bookingId: string; help: boolean }) {
  const t = useT();
  const rental = usePartnerRental(getApiClient(), bookingId);
  const road = usePartnerRoad(getApiClient(), bookingId);
  if (rental.data && road.data) {
    return help ? <Help rental={rental.data} road={road.data} /> : <Late rental={rental.data} road={road.data} />;
  }
  const title = t(help ? "vehicles.road.help.title" : "vehicles.road.late.title");
  const error = rental.error ?? road.error;
  return error ? (
    <VehicleFailed
      title={title}
      heading={t("vehicles.booking.loadOneFailed")}
      error={error}
      onRetry={() => {
        void rental.refetch();
        void road.refetch();
      }}
    />
  ) : (
    <VehicleLoading title={title} label={t("vehicles.booking.loading")} />
  );
}

export const VehicleLatePage = ({ bookingId }: { bookingId: string }) => <Page bookingId={bookingId} help={false} />;
export const VehicleHelpPage = ({ bookingId }: { bookingId: string }) => <Page bookingId={bookingId} help />;
