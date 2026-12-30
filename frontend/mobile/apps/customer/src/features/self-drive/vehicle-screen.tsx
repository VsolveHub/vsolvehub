// Ported from frontend/apps/customer/features/self-drive/vehicle-screen.tsx
import { ApiRequestError } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { Button, COLOR_TOKENS, ErrorState, PALETTE, PhotoViewer, Skeleton, Text, useSwipe, cn } from "@vsolve/mobile-ui";
import { rentalFor } from "@vsolve/query/driving-licence";
import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  SELF_DRIVE_PATH,
  areaName,
  cancelText,
  hostLine,
  included,
  problemText,
  rateRows,
  timesProblem,
  vehicleSpecs,
  type PublicVehicle,
  type RentalTimes,
} from "@vsolve/query/self-drive";
import { ratingLine } from "@vsolve/query/vehicle-after";
import { updateSearch, usePublicVehicle, useVehicleSearch } from "@vsolve/query/self-drive-api";
import { useSheets } from "@vsolve/query/self-drive-dates";
import { handoverPath } from "@vsolve/query/vehicle-booking";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import {
  Armchair,
  CarFront,
  ChevronRight,
  FileText,
  Images,
  MapPin,
  ShieldCheck,
  Store,
} from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { AreaMap } from "@/features/stays/view/area-map";
import { pickup } from "@/features/pickup-drop";

import { DatesSheet } from "./dates-sheet";
import {
  Heading,
  IconDisk,
  LinkButton,
  Note,
  Nothing,
  Panel,
  Row,
  Rule,
  SelfDriveHeader,
  TimesPeriod,
} from "./kit";
import { Quote, RatingTag, SaveButton } from "./vehicle-card";
import { CancelSheet, HostSheet, Reviews, TermsSheet } from "./vehicle-sheets";

type SheetName = "dates" | "host" | "terms" | "cancel";

function Gallery({ vehicle }: { vehicle: PublicVehicle }) {
  const [at, setAt] = useState(0);
  const [viewing, setViewing] = useState(false);
  const photos = vehicle.photos.flatMap((photo) => {
    const url = resolveImageUrl(photo.url);
    return url ? [{ url, alt: `${vehicle.title}, ${photo.angle.toLowerCase()} photo` }] : [];
  });
  const go = (by: number) => {
    if (photos.length > 1) setAt((now) => (now + by + photos.length) % photos.length);
  };
  const swipe = useSwipe({ onPrevious: () => go(-1), onNext: () => go(1) });
  const photo = photos[at];
  return (
    <View {...swipe.panHandlers}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Photo ${at + 1} of ${photos.length}. Open full screen`}
        disabled={!photo}
        onPress={() => setViewing(true)}
        className="aspect-[1.78] w-full items-center justify-center bg-surface-sunken"
      >
        {photo ? (
          <Image source={{ uri: photo.url }} accessibilityLabel={photo.alt} style={{ width: "100%", height: "100%" }} contentFit="cover" />
        ) : (
          <IconDisk icon={CarFront} />
        )}
      </Pressable>
      <SaveButton id={vehicle.id} title={vehicle.title} />
      {photos.length > 1 ? (
        <View pointerEvents="none" className="absolute bottom-3 right-3 flex-row items-center gap-1.5 rounded-lg bg-navy-900/80 px-2.5 py-1.5">
          <Images size={16} strokeWidth={1.85} color={PALETTE.warm[0]} />
          <Text className="text-xs font-bold text-text-inverse">{`${at + 1} / ${photos.length}`}</Text>
        </View>
      ) : null}
      <PhotoViewer photos={photos} open={viewing} onOpenChange={setViewing} index={at} onIndexChange={setAt} title={vehicle.title} />
    </View>
  );
}

function Rates({ vehicle, times, onDates }: { vehicle: PublicVehicle; times: RentalTimes; onDates: () => void }) {
  return (
    <Panel>
      <TimesPeriod times={times} onPress={onDates} />
      <Rule />
      {rateRows(vehicle).map((row) => (
        <View key={row.label} className="flex-row items-baseline justify-between gap-3">
          <Text className="text-sm text-text-secondary">{row.label}</Text>
          <Text className="shrink text-right text-sm font-bold text-text">{row.value}</Text>
        </View>
      ))}
    </Panel>
  );
}

function Frame({ children, footer, onRefresh, refreshing = false }: { children: ReactNode; footer?: ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-canvas">
      <SelfDriveHeader title="Vehicle details" backTo={SELF_DRIVE_PATH} />
      <ScrollView
        contentContainerClassName="w-full max-w-3xl self-center"
        contentContainerStyle={{ paddingBottom: footer ? 24 : insets.bottom + 24 }}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
      >
        {children}
      </ScrollView>
      {footer ? (
        <View style={{ paddingBottom: Math.max(12, insets.bottom) }} className="border-t border-line bg-surface px-4 pt-2.5">
          <View className="w-full max-w-3xl flex-row items-center gap-3 self-center">{footer}</View>
        </View>
      ) : null}
    </View>
  );
}

/** C16. */
export function SelfDriveVehicleScreen({ vehicleId }: { vehicleId: string }) {
  const router = useRouter();
  const { times, place } = useVehicleSearch();
  const query = usePublicVehicle(getApiClient(), vehicleId, times, place);
  const sheets = useSheets<SheetName>();
  const vehicle = query.data;
  const changeTimes = (next: RentalTimes) => {
    updateSearch({ times: next });
    sheets.close();
  };

  if (!vehicle || (query.error instanceof ApiRequestError && query.error.status === 404)) {
    const gone = query.error instanceof ApiRequestError && query.error.status === 404;
    const passed = query.isError && timesProblem(times) === "passed";
    return (
      <Frame>
        {query.isPending ? (
          <View className="gap-4">
            <Skeleton className="aspect-[1.78] w-full rounded-none" />
            <View className="gap-3.5 px-4">
              <Skeleton className="h-8 w-2/3" />
              <Skeleton className="h-52 w-full rounded-[20px]" />
            </View>
          </View>
        ) : gone ? (
          <Nothing
            icon={CarFront}
            title="This vehicle is no longer listed."
            action={<Button variant="outline" onPress={() => router.replace(SELF_DRIVE_PATH as never)}>Find a vehicle</Button>}
          />
        ) : passed ? (
          <Nothing
            icon={CarFront}
            title="This time has passed. Choose a later time."
            action={<Button variant="outline" onPress={() => sheets.show("dates")}>Change dates</Button>}
          />
        ) : (
          <View className="p-4">
            <ErrorState
              title="Could not load this vehicle"
              message={friendlyErrorMessage(query.error)}
              actionLabel="Try again"
              onAction={() => void query.refetch()}
            />
          </View>
        )}
        <DatesSheet
          key={sheets.opened}
          open={sheets.isOpen("dates")}
          times={times}
          onClose={sheets.close}
          onConfirm={changeTimes}
        />
      </Frame>
    );
  }

  // While new dates are being checked, the page still shows the answer for the old ones.
  const checking = query.isPlaceholderData;
  const problem = timesProblem(times, vehicle);
  const unavailable = problem !== null || (!checking && !vehicle.available);
  const cancel = cancelText(vehicle.terms);
  const year = [`${vehicle.year} model`, vehicle.colour].filter(Boolean).join(" · ");

  return (
    <Frame
      refreshing={query.isRefetching && !checking}
      onRefresh={() => void query.refetch()}
      footer={
        unavailable ? (
          <Button size="lg" className={cn("flex-1", pickup.action)} onPress={() => sheets.show("dates")}>
            Change dates
          </Button>
        ) : (
          <>
            <Quote vehicle={vehicle} days={times.days} deposit="deposit" />
            <Button
              size="lg"
              className={cn("flex-1", pickup.action)}
              loading={checking}
              loadingLabel="Checking these dates"
              onPress={() => router.push(handoverPath(rentalFor(vehicle.id, times)) as never)}
            >
              Book now
            </Button>
          </>
        )
      }
    >
      <Gallery vehicle={vehicle} />
      <View className="gap-3.5 px-4 pt-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1">
            <Text accessibilityRole="header" className="text-2xl font-extrabold text-text">
              {vehicle.title}
            </Text>
            <Text className="mt-0.5 text-sm font-medium text-text-secondary">{vehicleSpecs(vehicle)}</Text>
            <Text className="mt-0.5 text-sm text-text-secondary">{year}</Text>
          </View>
          <RatingTag rating={vehicle.ratings.average} count={vehicle.ratings.count} />
        </View>
        {unavailable ? (
          <Note tone="warning">
            {problem === null || problem === "booked" ? "Unavailable for these dates." : problemText(problem, times)}
          </Note>
        ) : null}
        <Rates vehicle={vehicle} times={times} onDates={() => sheets.show("dates")} />
        <Panel>
          <Heading>Included</Heading>
          <Row icon={vehicle.kind === "CAR" ? Armchair : ShieldCheck} title={included(vehicle)} />
          {vehicle.description ? <Text className="text-sm text-text-secondary">{vehicle.description}</Text> : null}
        </Panel>
        <Panel className="py-3">
          <Row
            icon={Store}
            title={vehicle.host.name}
            detail={
              vehicle.partner_ratings.count > 0
                ? `${ratingLine(vehicle.partner_ratings.average, vehicle.partner_ratings.count)} · ${areaName(vehicle)}`
                : hostLine(vehicle.host)
            }
            end={<ChevronRight size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />}
            onPress={() => sheets.show("host")}
          />
        </Panel>
        {vehicle.reviews.length > 0 ? (
          <Panel>
            <Heading>Reviews</Heading>
            <Text className="text-sm font-semibold text-text">
              {ratingLine(vehicle.ratings.average, vehicle.ratings.count)}
            </Text>
            <Reviews reviews={vehicle.reviews.slice(0, 3)} />
          </Panel>
        ) : null}
        <Panel>
          <Heading>Collection area</Heading>
          {vehicle.area_latitude !== null && vehicle.area_longitude !== null ? (
            <AreaMap
              latitude={String(vehicle.area_latitude)}
              longitude={String(vehicle.area_longitude)}
              title={`Map of the area around ${vehicle.title}`}
            />
          ) : null}
          <Row icon={MapPin} title={areaName(vehicle)} detail="Exact address after payment" />
        </Panel>
        {cancel ? <Note onPress={() => sheets.show("cancel")}>{cancel}</Note> : null}
        <LinkButton label="Rental terms" icon={FileText} onPress={() => sheets.show("terms")} className="self-start px-0" />
      </View>
      <DatesSheet
        key={sheets.opened}
        open={sheets.isOpen("dates")}
        times={times}
        diary={vehicle}
        hostName={vehicle.host.name}
        onClose={sheets.close}
        onConfirm={changeTimes}
      />
      <HostSheet open={sheets.isOpen("host")} vehicle={vehicle} onClose={sheets.close} />
      <CancelSheet open={sheets.isOpen("cancel")} vehicle={vehicle} onClose={sheets.close} />
      <TermsSheet open={sheets.isOpen("terms")} vehicle={vehicle} onClose={sheets.close} />
    </Frame>
  );
}
