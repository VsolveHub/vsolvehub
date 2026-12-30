// Ported from frontend/apps/customer/features/self-drive/handover-screen.tsx
import { ApiRequestError } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { Button, COLOR_TOKENS, ErrorState, Field, Input, Skeleton, Text } from "@vsolve/mobile-ui";
import { licencePath, timesOf, type LicenceRental } from "@vsolve/query/driving-licence";
import { useLicenceStatus } from "@vsolve/query/driving-licence-api";
import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  SELF_DRIVE_PATH,
  areaName,
  hoursLabel,
  moment,
  returnDay,
  vehiclePath,
  type PublicVehicle,
} from "@vsolve/query/self-drive";
import { usePublicVehicle, useVehicleSearch } from "@vsolve/query/self-drive-api";
import {
  DELIVERY_FREE_NOW,
  bookingPath,
  checkoutPath,
  deliveryProblem,
} from "@vsolve/query/vehicle-booking";
import { useDeliveryRequest } from "@vsolve/query/vehicle-booking-api";
import { useRouter } from "expo-router";
import { CarFront, MapPin, Pencil, Store, Truck, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { useCustomerProfile } from "@/features/account/queries";
import { formatAddressLine, preferredAddressId, useAddresses } from "@/features/addresses/queries";
import { AddressSheet } from "@/features/checkout/view/address-sheet";
import {
  deliveryAddressFrom,
  deliveryProblem as addressProblem,
  extractPhoneDigits,
} from "@/features/rentals/view/delivery-helpers";
import { AreaMap } from "@/features/stays/view/area-map";
import { MainButton, OptionCard } from "@/features/pickup-drop";

import { Note, Nothing, Panel, Row } from "./kit";
import { Frame } from "./licence-screens";
import { openNewBooking } from "./navigation";
import { VehicleLine } from "./rental-parts";

type Way = "collect" | "delivery";

function WayChoice({
  icon: Icon,
  title,
  lines,
  chosen,
  onChoose,
}: {
  icon: LucideIcon;
  title: string;
  lines: readonly string[];
  chosen: boolean;
  onChoose: () => void;
}) {
  return (
    <OptionCard icon={Icon} title={title} lines={lines} chosen={chosen} onPress={onChoose} />
  );
}

function Choice({ rental, vehicle }: { rental: LicenceRental; vehicle: PublicVehicle }) {
  const router = useRouter();
  const times = timesOf(rental);
  const [way, setWay] = useState<Way>("collect");
  const licence = useLicenceStatus(getApiClient(), rental);
  const noDelivery = deliveryProblem(vehicle, times);

  const addressesQuery = useAddresses();
  const profile = useCustomerProfile();
  const addresses = addressesQuery.data ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  // Null: not typed yet, so the account's own number is offered.
  const [typedPhone, setTypedPhone] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const addressId = preferredAddressId(addresses, picked);
  const address = addresses.find((item) => item.id === addressId) ?? null;
  const phone = typedPhone ?? extractPhoneDigits(profile.data?.phone_number);
  const request = useDeliveryRequest(getApiClient(), rental, (id) => openNewBooking(router, bookingPath(id)));
  const refused = problem ?? request.refused;

  const proceed = () => {
    if (way === "collect") {
      // Paying needs a licence. Without one, that page comes first and leads back here.
      const next = licence.data?.state === "ADDED" ? checkoutPath(rental) : licencePath(rental);
      router.push(next as never);
      return;
    }
    const wrong = addressProblem(address, phone);
    setProblem(wrong);
    if (!wrong && address) request.send({ address: deliveryAddressFrom(address, phone), note });
  };

  return (
    <Frame
      title="Collection or delivery"
      backTo={vehiclePath(vehicle.id)}
      footer={
        <MainButton
          loading={request.sending || (way === "collect" && licence.isLoading)}
          loadingLabel={request.sending ? "Sending your request" : "Checking your licence"}
          onPress={proceed}
        >
          Continue
        </MainButton>
      }
    >
      <Text accessibilityRole="header" className="text-2xl font-extrabold text-text">
        How will you get it?
      </Text>
      <Panel>
        <VehicleLine
          title={vehicle.title}
          coverUrl={vehicle.photos[0]?.url ?? ""}
          specs={vehicle}
          period={`${moment(times.day, times.time)} – ${moment(returnDay(times), times.time)}`}
        />
      </Panel>
      <View accessibilityRole="radiogroup" className="gap-3">
        <WayChoice
          icon={Store}
          title="Collect it yourself"
          lines={[
            [areaName(vehicle), vehicle.distance_km === null ? "" : `${vehicle.distance_km.toFixed(1)} km away`]
              .filter(Boolean)
              .join(" · "),
            hoursLabel(vehicle, times.day),
          ]}
          chosen={way === "collect"}
          onChoose={() => setWay("collect")}
        />
        {noDelivery ? (
          <Note tone="warning">{noDelivery}</Note>
        ) : (
          <WayChoice
            icon={Truck}
            title="Get it delivered"
            lines={["Request a price from the partner"]}
            chosen={way === "delivery"}
            onChoose={() => setWay("delivery")}
          />
        )}
      </View>
      {way === "delivery" ? (
        <>
          <Panel>
            <Row
              icon={MapPin}
              title="Delivery address"
              detail={
                address
                  ? formatAddressLine(address)
                  : addressesQuery.isPending
                    ? "Loading your addresses…"
                    : "Add where to deliver"
              }
              end={<Pencil size={18} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />}
              onPress={() => setPicking(true)}
            />
            <Field label="Phone number" showOptional={false}>
              <Input
                keyboardType="phone-pad"
                autoComplete="tel"
                placeholder="10-digit mobile number"
                maxLength={15}
                value={phone}
                onChangeText={setTypedPhone}
              />
            </Field>
            <Field label="Note for partner">
              <Input placeholder="Gate, floor or landmark" maxLength={480} value={note} onChangeText={setNote} />
            </Field>
          </Panel>
          {refused ? <Note tone="danger">{refused}</Note> : null}
          <Note>{DELIVERY_FREE_NOW}</Note>
        </>
      ) : vehicle.area_latitude !== null && vehicle.area_longitude !== null ? (
        <AreaMap
          latitude={String(vehicle.area_latitude)}
          longitude={String(vehicle.area_longitude)}
          title={`Map of the area around ${vehicle.title}`}
        />
      ) : null}
      <AddressSheet
        open={picking}
        onOpenChange={setPicking}
        selectedAddressId={addressId}
        onSelect={(id) => {
          setPicked(id);
          setProblem(null);
        }}
      />
    </Frame>
  );
}

/** C19. */
export function HandoverScreen({ rental }: { rental: LicenceRental | null }) {
  if (rental) return <Handover rental={rental} />;
  return (
    <Frame title="Collection or delivery" backTo={SELF_DRIVE_PATH}>
      <FindVehicle title="Choose a vehicle first." />
    </Frame>
  );
}

export function FindVehicle({ title, label = "Find a vehicle" }: { title: string; label?: string }) {
  const router = useRouter();
  return (
    <Nothing
      icon={CarFront}
      title={title}
      action={<Button variant="outline" onPress={() => router.replace(SELF_DRIVE_PATH as never)}>{label}</Button>}
    />
  );
}

function Handover({ rental }: { rental: LicenceRental }) {
  const { place } = useVehicleSearch();
  const query = usePublicVehicle(getApiClient(), rental.vehicleId, timesOf(rental), place);
  const vehicle = query.data;
  const gone = query.error instanceof ApiRequestError && query.error.status === 404;
  if (vehicle && vehicle.available && !gone) return <Choice rental={rental} vehicle={vehicle} />;
  return (
    <Frame title="Collection or delivery" backTo={vehiclePath(rental.vehicleId)}>
      {gone ? (
        <FindVehicle title="This vehicle is no longer listed." />
      ) : vehicle ? (
        <FindVehicle title="Unavailable for these dates." label="Find another vehicle" />
      ) : query.isError ? (
        <ErrorState
          title="Could not load this vehicle"
          message={friendlyErrorMessage(query.error)}
          actionLabel="Try again"
          onAction={() => void query.refetch()}
        />
      ) : (
        <>
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-28 w-full rounded-[20px]" />
          <Skeleton className="h-24 w-full rounded-[20px]" />
        </>
      )}
    </Frame>
  );
}
