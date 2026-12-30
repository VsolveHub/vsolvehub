// Ported from frontend/apps/customer/features/self-drive/rentals-screen.tsx
import { getApiClient } from "@vsolve/mobile-core";
import { Button, COLOR_TOKENS, ErrorState, Skeleton, Text } from "@vsolve/mobile-ui";
import { friendlyErrorMessage, useServerCountdown } from "@vsolve/query/native";
import { SELF_DRIVE_PATH } from "@vsolve/query/self-drive";
import {
  NO_RENTALS,
  RENTAL_TABS,
  bookingPath,
  cancelLabel,
  keepTogether,
  listLine,
  periodOf,
  rentalView,
  type RentalTab,
  type VehicleRental,
} from "@vsolve/query/vehicle-booking";
import { useMyVehicleRentals, useRentalActions } from "@vsolve/query/vehicle-booking-api";
import { useSheets } from "@vsolve/query/self-drive-dates";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { CalendarDays, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { MainButton } from "@/features/pickup-drop";

import { Chips, LinkButton, Nothing, Row, Rule } from "./kit";
import { Frame } from "./licence-screens";
import { useOpenPayment } from "./open-payment";
import { RENTAL_ICONS, Tag } from "./rental-parts";
import { CancelSheet } from "./rental-sheets";

/** One rental on the list: its picture, where it stands, and what there is to do about it. */
function RentalCard({ rental }: { rental: VehicleRental }) {
  const router = useRouter();
  const view = rentalView(rental);
  const line = listLine(rental);
  const left = useServerCountdown(rental.pay_by);
  const held = view.stage === "pay" && left && !left.isExpired ? `Held for you for ${left.display}` : line.detail;
  const sheets = useSheets<"cancel">();
  const { cancel } = useRentalActions(getApiClient(), rental, useOpenPayment(), () => undefined);
  const open = () => router.push(bookingPath(rental.id) as never);
  // What is waiting on the customer, or on the partner, gets a button of its own.
  const waiting = line.action === "Pay now" || line.action === "Review price" || line.action === "View request";
  const cover = resolveImageUrl(rental.vehicle.cover_url);
  const cancelName = cancelLabel(view.stage);
  return (
    <View className="gap-3 rounded-[20px] border border-line bg-surface p-4">
      <Pressable accessibilityRole="button" onPress={open} className="gap-3 active:opacity-80">
        <View className="flex-row items-center justify-between gap-3">
          <Tag tone={view.tone} label={view.tag} />
          <Text className="text-xs font-medium text-text-secondary">{`#${rental.reference}`}</Text>
        </View>
        {cover ? (
          <Image
            source={{ uri: cover }}
            accessible={false}
            contentFit="cover"
            style={{ width: "100%", aspectRatio: 2, borderRadius: 14 }}
          />
        ) : null}
        <View>
          <Text className="text-lg font-bold text-text">{rental.vehicle.title}</Text>
          <Text className="mt-0.5 text-sm font-medium text-text-secondary">{keepTogether(periodOf(rental))}</Text>
        </View>
        <Rule />
        <Row icon={RENTAL_ICONS[view.icon]} title={line.title} detail={held} />
        {waiting ? null : (
          <View className="flex-row items-center gap-0.5 self-end">
            <Text className="text-sm font-bold text-text-link">{line.action}</Text>
            <ChevronRight size={16} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
          </View>
        )}
      </Pressable>
      {waiting ? (
        <>
          <Button block onPress={open}>
            {line.action}
          </Button>
          {rental.can_cancel ? <LinkButton label={cancelName} danger onPress={() => sheets.show("cancel")} /> : null}
          <CancelSheet
            key={sheets.opened}
            open={sheets.isOpen("cancel")}
            rental={rental}
            title={cancelName}
            busy={cancel.isPending}
            problem={cancel.isError ? friendlyErrorMessage(cancel.error) : null}
            onClose={sheets.close}
            onCancel={(reason) => cancel.mutate(reason, { onSuccess: sheets.close })}
          />
        </>
      ) : null}
    </View>
  );
}

/** C27. */
export function RentalsScreen({ initialTab }: { initialTab: RentalTab }) {
  const router = useRouter();
  const [tab, setTab] = useState(initialTab);
  const query = useMyVehicleRentals(getApiClient(), tab);
  const rentals = query.data?.pages.flatMap((page) => page.results) ?? [];
  return (
    <Frame
      title="My rentals"
      backTo={SELF_DRIVE_PATH}
      // With nothing listed, the empty state has this button.
      footer={
        rentals.length > 0 ? (
          <MainButton onPress={() => router.push(SELF_DRIVE_PATH as never)}>
            Find a vehicle
          </MainButton>
        ) : undefined
      }
    >
      <Chips label="Show" options={RENTAL_TABS} chosen={tab} equal onChoose={setTab} />
      {query.isPending ? (
        <>
          <Skeleton className="h-52 w-full rounded-[20px]" />
          <Skeleton className="h-52 w-full rounded-[20px]" />
        </>
      ) : query.isError && rentals.length === 0 ? (
        <ErrorState
          title="Could not load your rentals"
          message={friendlyErrorMessage(query.error)}
          actionLabel="Try again"
          onAction={() => void query.refetch()}
        />
      ) : rentals.length === 0 ? (
        <Nothing
          icon={CalendarDays}
          title={NO_RENTALS[tab]}
          action={<Button variant="outline" onPress={() => router.push(SELF_DRIVE_PATH as never)}>Find a vehicle</Button>}
        />
      ) : (
        rentals.map((rental) => <RentalCard key={rental.id} rental={rental} />)
      )}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          loading={query.isFetchingNextPage}
          loadingLabel="Loading"
          onPress={() => void query.fetchNextPage()}
        >
          Show more
        </Button>
      ) : null}
    </Frame>
  );
}
