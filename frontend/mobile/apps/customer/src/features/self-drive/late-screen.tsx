// C32: running late.
import { getApiClient } from "@vsolve/mobile-core";
import { ErrorState, Skeleton } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { rupees } from "@vsolve/query/self-drive";
import { bookingPath, momentOf, type VehicleRental } from "@vsolve/query/vehicle-booking";
import { useMyVehicleRental } from "@vsolve/query/vehicle-booking-api";
import { returnPath } from "@vsolve/query/vehicle-return";
import { lateText, type VehicleRoad } from "@vsolve/query/vehicle-road";
import { useMyRoad } from "@vsolve/query/vehicle-road-api";
import { useRouter } from "expo-router";
import { Linking } from "react-native";

import { MainButton } from "@/features/pickup-drop";

import { LinkButton, Note, Panel, Rule } from "./kit";
import { Frame } from "./licence-screens";
import { FactRow, Outcome, VehicleLine } from "./rental-parts";

function Body({ rental, road }: { rental: VehicleRental; road: VehicleRoad }) {
  const router = useRouter();
  const { late } = road;
  const free = late.hours === 0;
  const graceText = lateText(late.grace_minutes);
  return (
    <Frame
      title="Late return"
      backTo={bookingPath(rental.id)}
      footer={
        <>
          <MainButton onPress={() => router.push(returnPath(rental.id) as never)}>
            I’m on my way
          </MainButton>
          <LinkButton label="Call partner" onPress={() => void Linking.openURL(`tel:${rental.partner_phone}`)} />
        </>
      }
    >
      <Outcome
        icon="clock"
        tone={free ? "warn" : "bad"}
        title={free ? "Within your grace period" : `You’re ${lateText(late.minutes)} late`}
        detail={free ? `No charge for the first ${graceText}.` : `Your ${graceText} grace period has ended.`}
      />
      <Panel>
        <FactRow label="Return time" value={momentOf(road.ends_at)} />
        <FactRow
          label={free ? "Grace period" : `${late.hours} × ${rupees(late.per_hour_paise)}`}
          value={free ? graceText : rupees(late.fee_paise)}
        />
        <Rule />
        <FactRow label="Charge so far" value={rupees(late.fee_paise)} />
      </Panel>
      {road.next_customer_waiting ? (
        <Note tone="warning">Another customer is waiting for this vehicle.</Note>
      ) : null}
      <Panel>
        <VehicleLine title={rental.vehicle.title} coverUrl={rental.vehicle.cover_url} specs={rental.vehicle} />
      </Panel>
    </Frame>
  );
}

export function LateScreen({ id }: { id: string }) {
  const rental = useMyVehicleRental(getApiClient(), id);
  const road = useMyRoad(getApiClient(), id);
  if (rental.data && road.data) return <Body rental={rental.data} road={road.data} />;
  const error = rental.error ?? road.error;
  return (
    <Frame title="Late return" backTo={bookingPath(id)}>
      {error ? (
        <ErrorState
          title="Could not load your rental"
          message={friendlyErrorMessage(error)}
          actionLabel="Try again"
          onAction={() => {
            void rental.refetch();
            void road.refetch();
          }}
        />
      ) : (
        <Skeleton className="h-40 w-full rounded-[20px]" />
      )}
    </Frame>
  );
}
