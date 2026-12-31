// C31: more days on a vehicle that is out.
import { getApiClient } from "@vsolve/mobile-core";
import { COLOR_TOKENS, ErrorState, Skeleton, Text } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { rupees } from "@vsolve/query/self-drive";
import { bookingPath, momentOf, type VehicleRental } from "@vsolve/query/vehicle-booking";
import { useMyVehicleRental } from "@vsolve/query/vehicle-booking-api";
import { MAX_EXTRA_DAYS, extensionLine, isOpenExtension, type VehicleRoad } from "@vsolve/query/vehicle-road";
import { useExtensionQuote, useMyRoad, usePayExtension, useRequestExtension } from "@vsolve/query/vehicle-road-api";
import { useRouter } from "expo-router";
import { Minus, Plus, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { MainButton } from "@/features/pickup-drop";

import { Note, Panel, Rule } from "./kit";
import { Frame } from "./licence-screens";
import { useOpenPayment } from "./open-payment";
import { FactRow, PriceList, VehicleLine } from "./rental-parts";

function Step({ icon: Icon, label, disabled, onPress }: { icon: LucideIcon; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={disabled ? "size-11 items-center justify-center rounded-full border border-line opacity-40" : "size-11 items-center justify-center rounded-full border border-line-strong active:opacity-70"}
    >
      <Icon size={18} strokeWidth={2} color={COLOR_TOKENS.textLink} />
    </Pressable>
  );
}

function Body({
  rental,
  road,
  checking,
  onCheck,
}: {
  rental: VehicleRental;
  road: VehicleRoad;
  checking: boolean;
  onCheck: () => void;
}) {
  const router = useRouter();
  const openPayment = useOpenPayment();
  const [days, setDays] = useState(1);
  const extension = road.extension;
  const open = isOpenExtension(extension);
  const quote = useExtensionQuote(getApiClient(), rental.id, days, road.can_extend && !open);
  const ask = useRequestExtension(getApiClient(), rental.id);
  const pay = usePayExtension(getApiClient(), rental.id, openPayment);
  const shown = open ? extension : quote.data;
  // The percent this very price was worked out at.
  const feePercent = shown && shown.rent_paise > 0 ? Math.round((shown.fee_paise / shown.rent_paise) * 100) : 0;
  const line = extensionLine(extension);
  const problem = ask.error ?? pay.error;
  const back = () => router.dismissTo(bookingPath(rental.id) as never);

  let footer = (
    <MainButton
      disabled={!quote.data}
      loading={ask.isPending}
      loadingLabel="Sending"
      onPress={() => ask.mutate(days)}
    >
      Request extension
    </MainButton>
  );
  if (extension?.status === "APPROVED") {
    footer = (
      <MainButton loading={pay.isPending} loadingLabel="Opening payment" onPress={() => pay.mutate()}>
        {`Pay ${rupees(extension.total_paise)}`}
      </MainButton>
    );
  } else if (extension?.status === "REQUESTED" && road.can_extend) {
    footer = (
      <MainButton loading={checking} loadingLabel="Checking" onPress={onCheck}>
        Check request
      </MainButton>
    );
  } else if (!road.can_extend) {
    footer = (
      <MainButton onPress={back}>
        Back to rental
      </MainButton>
    );
  }

  return (
    <Frame title="Extend rental" backTo={bookingPath(rental.id)} footer={footer}>
      <Panel>
        <VehicleLine title={rental.vehicle.title} coverUrl={rental.vehicle.cover_url} specs={rental.vehicle} />
        <Rule />
        <FactRow label="Return by" value={momentOf(road.ends_at)} />
      </Panel>
      {line ? (
        <Note tone={extension?.status === "DECLINED" || extension?.status === "EXPIRED" ? "warning" : "info"}>
          {line}
        </Note>
      ) : null}
      {!road.can_extend ? <Note>This vehicle has been returned, so it can’t be extended.</Note> : null}
      {road.can_extend && !open ? (
        <Panel>
          <View className="flex-row items-center justify-between gap-3">
            <Text className="min-w-0 flex-1 text-base font-bold text-text">Extra days</Text>
            <Step icon={Minus} label="Remove day" disabled={days <= 1} onPress={() => setDays(days - 1)} />
            <Text className="min-w-8 text-center text-xl font-extrabold tabular-nums text-text">{days}</Text>
            <Step icon={Plus} label="Add day" disabled={days >= MAX_EXTRA_DAYS} onPress={() => setDays(days + 1)} />
          </View>
        </Panel>
      ) : null}
      {shown ? (
        <Panel>
          <FactRow label="New return" value={momentOf(shown.ends_at)} />
          <Rule />
          <PriceList
            rows={[
              { label: `Extra rent · ${shown.days} ${shown.days === 1 ? "day" : "days"}`, paise: shown.rent_paise },
              { label: feePercent ? `Platform fee · ${feePercent}%` : "Platform fee", paise: shown.fee_paise },
            ]}
            total={{ label: "Total", paise: shown.total_paise }}
          />
        </Panel>
      ) : null}
      {!open && quote.isError ? <Note tone="warning">{friendlyErrorMessage(quote.error)}</Note> : null}
      {pay.data === "paid" ? <Note>Checking your payment. This takes a moment.</Note> : null}
      {problem ? <Note tone="danger">{friendlyErrorMessage(problem)}</Note> : null}
    </Frame>
  );
}

export function ExtendScreen({ id }: { id: string }) {
  const rental = useMyVehicleRental(getApiClient(), id);
  const road = useMyRoad(getApiClient(), id);
  if (rental.data && road.data) {
    return (
      <Body rental={rental.data} road={road.data} checking={road.isRefetching} onCheck={() => void road.refetch()} />
    );
  }
  const error = rental.error ?? road.error;
  return (
    <Frame title="Extend rental" backTo={bookingPath(id)}>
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
