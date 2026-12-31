// Ported from frontend/apps/customer/features/self-drive/licence-screens.tsx
import { ApiRequestError } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import { Button, COLOR_TOKENS, PALETTE, ErrorAnchor, ErrorScrollScope, ErrorState, Field, Input, Skeleton, Text, cn, useScrollToError, type ErrorScroll } from "@vsolve/mobile-ui";
import {
  BRING_LICENCE,
  LICENCE_HOLDER,
  LICENCE_KIND,
  LICENCE_PRIVACY,
  LICENCE_SIDES,
  changeLicencePath,
  licencePath,
  licenceResult,
  licenceStatusPath,
  photoProblem,
  rentalOf,
  timesOf,
  type LicenceRental,
  type LicenceResult,
  type LicenceSide,
  type LicenceStatus,
} from "@vsolve/query/driving-licence";
import {
  useLicenceForm,
  useLicenceStatus,
  type LicencePhotoState,
} from "@vsolve/query/driving-licence-api";
import { friendlyErrorMessage } from "@vsolve/query/native";
import {
  SELF_DRIVE_PATH,
  daysLabel,
  moment,
  returnDay,
  vehiclePath,
  vehicleSpecs,
} from "@vsolve/query/self-drive";
import { checkoutPath } from "@vsolve/query/vehicle-booking";
import { isoFromTyped, typedDate } from "@vsolve/query/vehicle-listing";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import {
  CalendarDays,
  CarFront,
  CircleAlert,
  CircleCheck,
  CreditCard,
  IdCard,
  LockKeyhole,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { IconDisk, Note, Nothing, Panel, Row, Rule, SelfDriveHeader } from "./kit";
import { PhotoPermissionError, phonePhoto, pickPhoto, type PhotoSource } from "./licence-photo";

export function Frame({
  title,
  backTo,
  footer,
  errorScroll,
  refreshing = false,
  onRefresh,
  children,
}: {
  title: string;
  backTo: string;
  footer?: ReactNode;
  errorScroll?: ErrorScroll;
  /** Pull down to ask the server again, on a page whose facts change by themselves. */
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-canvas">
      <SelfDriveHeader title={title} backTo={backTo} />
      <ScrollView
        ref={errorScroll?.scrollRef}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
        contentContainerClassName="w-full max-w-3xl gap-4 self-center px-4 pt-5"
        contentContainerStyle={{ paddingBottom: footer ? 24 : insets.bottom + 24 }}
      >
        {children}
      </ScrollView>
      {footer ? (
        <View style={{ paddingBottom: Math.max(12, insets.bottom) }} className="border-t border-line bg-surface px-4 pt-2.5">
          <View className="w-full max-w-3xl self-center">{footer}</View>
        </View>
      ) : null}
    </View>
  );
}

const Loading = ({ title }: { title: string }) => (
  <Frame title={title} backTo={SELF_DRIVE_PATH}>
    <Skeleton className="h-8 w-2/3" />
    <Skeleton className="h-28 w-full rounded-[20px]" />
    <Skeleton className="h-52 w-full rounded-[20px]" />
  </Frame>
);

function FindVehicle({ title }: { title: string }) {
  const router = useRouter();
  return (
    <Nothing
      icon={CarFront}
      title={title}
      action={<Button variant="outline" onPress={() => router.replace(SELF_DRIVE_PATH as never)}>Find a vehicle</Button>}
    />
  );
}

function Failed({ title, error, onRetry }: { title: string; error: unknown; onRetry: () => void }) {
  const gone = error instanceof ApiRequestError && error.status === 404;
  return (
    <Frame title={title} backTo={SELF_DRIVE_PATH}>
      {gone ? (
        <FindVehicle title="This vehicle is no longer listed." />
      ) : (
        <ErrorState
          title="Could not load your licence"
          message={friendlyErrorMessage(error)}
          actionLabel="Try again"
          onAction={onRetry}
        />
      )}
    </Frame>
  );
}

const SIDE_ICONS: Record<LicenceSide, LucideIcon> = { FRONT: IdCard, BACK: CreditCard };

function PhotoTile({
  side,
  photo,
  problem,
  onPress,
}: {
  side: (typeof LICENCE_SIDES)[number];
  photo: LicencePhotoState;
  problem?: string;
  onPress: () => void;
}) {
  const Icon = SIDE_ICONS[side.value];
  const busy = photo.step === "sending";
  const failure = photo.step === "failed" ? photo.message : problem;
  const name = side.label.toLowerCase();
  return (
    <View className="min-w-0 flex-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={photo.step === "sent" ? `Change the ${name} photo` : `Add the ${name} photo`}
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={onPress}
        className={cn(
          "min-h-32 items-center justify-center gap-2 rounded-[16px] border border-dashed p-3 active:opacity-80",
          failure ? "border-danger-text bg-danger-surface" : "border-navy-300 bg-navy-50",
        )}
      >
        {photo.step === "sent" || busy ? (
          <Image
            source={{ uri: photo.preview }}
            accessible={false}
            contentFit="cover"
            style={{ width: "100%", height: 64, borderRadius: 10 }}
          />
        ) : (
          <Icon size={32} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
        )}
        <View accessibilityLiveRegion="polite" className="items-center">
          <Text className="text-base font-bold text-text">{side.label}</Text>
          <Text className="text-center text-sm text-text-secondary">
            {busy ? `Uploading ${photo.percent}%` : photo.step === "sent" ? "Photo added" : side.hint}
          </Text>
        </View>
      </Pressable>
      {failure ? (
        <ErrorAnchor>
          <Text accessibilityRole="alert" className="mt-1.5 text-sm text-danger-text">
            {failure}
          </Text>
        </ErrorAnchor>
      ) : null}
    </View>
  );
}

const SOURCES: readonly { source: PhotoSource; label: string }[] = [
  { source: "camera", label: "Take a photo" },
  { source: "library", label: "Choose from gallery" },
];

function DateField({
  label,
  error,
  onChange,
}: {
  label: string;
  error?: string;
  onChange: (iso: string | null) => void;
}) {
  const [typed, setTyped] = useState("");
  const wrong = typed.length === 10 && isoFromTyped(typed) === null;
  return (
    <Field label={label} showOptional={false} error={wrong ? "Enter a real date, like 31/05/2032." : error}>
      <Input
        keyboardType="number-pad"
        placeholder="DD/MM/YYYY"
        maxLength={10}
        value={typed}
        onChangeText={(text) => {
          const next = typedDate(text);
          setTyped(next);
          onChange(isoFromTyped(next));
        }}
      />
    </Field>
  );
}

function LicenceForm({ rental, status }: { rental: LicenceRental; status: LicenceStatus }) {
  const router = useRouter();
  const errorScroll = useScrollToError();
  const form = useLicenceForm(getApiClient(), rental, () => router.replace(licenceStatusPath() as never));
  const [choosing, setChoosing] = useState<LicenceSide | null>(null);

  const choose = async (source: PhotoSource) => {
    const side = choosing;
    setChoosing(null);
    if (!side) return;
    try {
      const photo = await pickPhoto(source);
      if (!photo) return;
      const problem = photoProblem(photo);
      if (problem) form.refusePhoto(side, problem);
      else await form.addPhoto(side, phonePhoto(photo), photo.uri);
    } catch (error) {
      form.refusePhoto(
        side,
        error instanceof PhotoPermissionError
          ? "Allow the camera and photos in your phone settings."
          : "The photo could not be opened. Choose another one.",
      );
    }
  };
  const { refused } = form;
  const { showFirstError } = errorScroll;
  const message = refused ?? status.message;
  useEffect(() => {
    // The answer is at the top, and the button is at the bottom.
    if (refused) showFirstError();
  }, [refused, showFirstError]);
  return (
    <Frame
      title="Driving licence"
      backTo={vehiclePath(rental.vehicleId)}
      errorScroll={errorScroll}
      footer={
        <MainButton
          disabled={form.sending}
          loading={form.submitting}
          loadingLabel="Saving your licence"
          onPress={() => {
            if (!form.submit()) errorScroll.showFirstError();
          }}
        >
          Save licence
        </MainButton>
      }
    >
      <ErrorScrollScope scroll={errorScroll}>
        <View>
          <Text accessibilityRole="header" className="text-2xl font-extrabold text-text">
            Add your driving licence
          </Text>
          {status.needed_class ? (
            <Text className="mt-1 text-sm text-text-secondary">{LICENCE_KIND[status.needed_class]}</Text>
          ) : null}
        </View>
        {message ? (
          <ErrorAnchor>
            <Note tone="danger">{message}</Note>
          </ErrorAnchor>
        ) : null}
        <View className="flex-row items-start gap-3">
          {LICENCE_SIDES.map((side) => (
            <PhotoTile
              key={side.value}
              side={side}
              photo={form.photos[side.value]}
              problem={form.problem(side.value)}
              onPress={() => setChoosing(side.value)}
            />
          ))}
        </View>
        <Panel>
          <Field label="Licence number" showOptional={false} error={form.problem("number")}>
            <Input
              value={form.details.number}
              placeholder="Enter number"
              autoComplete="off"
              autoCorrect={false}
              autoCapitalize="characters"
              maxLength={30}
              onChangeText={(number) => form.change({ number })}
            />
          </Field>
          <DateField
            label="Expiry date"
            error={form.problem("expiresOn")}
            onChange={(expiresOn) => form.change({ expiresOn })}
          />
          <DateField
            label="Date of birth"
            error={form.problem("dateOfBirth")}
            onChange={(dateOfBirth) => form.change({ dateOfBirth })}
          />
        </Panel>
        <Note icon={LockKeyhole}>{LICENCE_PRIVACY}</Note>
      </ErrorScrollScope>
      <Sheet
        open={choosing !== null}
        onOpenChange={(open) => {
          if (!open) setChoosing(null);
        }}
        title={choosing === "BACK" ? "Back of your licence" : "Front of your licence"}
      >
        <View className="gap-2.5 pb-2">
          {SOURCES.map(({ source, label }) => (
            <Button key={source} variant="outline" size="lg" onPress={() => void choose(source)}>
              {label}
            </Button>
          ))}
        </View>
      </Sheet>
    </Frame>
  );
}

/** C20. Somebody whose licence is already added is taken to C21, unless they came to change it. */
export function LicenceUploadScreen({
  rental,
  changing = false,
}: {
  rental: LicenceRental | null;
  changing?: boolean;
}) {
  if (rental) return <LicenceUpload rental={rental} changing={changing} />;
  return (
    <Frame title="Driving licence" backTo={SELF_DRIVE_PATH}>
      <FindVehicle title="Choose a vehicle first." />
    </Frame>
  );
}

function LicenceUpload({ rental, changing }: { rental: LicenceRental; changing: boolean }) {
  const router = useRouter();
  const query = useLicenceStatus(getApiClient(), rental);
  const settled = query.data?.state === "ADDED" && !changing;
  const statusPath = licenceStatusPath(rental);
  useEffect(() => {
    if (settled) router.replace(statusPath as never);
  }, [settled, statusPath, router]);
  if (query.data && !settled) return <LicenceForm rental={rental} status={query.data} />;
  if (query.isError) {
    return <Failed title="Driving licence" error={query.error} onRetry={() => void query.refetch()} />;
  }
  return <Loading title="Driving licence" />;
}

const RESULT_LOOK: Record<LicenceResult["tone"], { icon: LucideIcon; disk: string; color: string }> = {
  good: { icon: CircleCheck, disk: "border-[7px] border-success-surface bg-success-text", color: PALETTE.warm[0] },
  bad: { icon: CircleAlert, disk: "bg-danger-surface", color: COLOR_TOKENS.dangerText },
};

function Trip({ status, rental }: { status: LicenceStatus; rental: LicenceRental }) {
  const { vehicle } = status;
  const times = timesOf(rental);
  if (!vehicle) return null;
  const cover = resolveImageUrl(vehicle.cover_url);
  return (
    <Panel>
      <View className="flex-row items-center gap-3">
        {cover ? (
          <Image
            source={{ uri: cover }}
            accessible={false}
            contentFit="cover"
            style={{ width: 96, height: 64, borderRadius: 12 }}
          />
        ) : (
          <IconDisk icon={CarFront} />
        )}
        <View className="min-w-0 flex-1">
          <Text className="text-lg font-bold text-text">{vehicle.title}</Text>
          <Text className="text-sm text-text-secondary">{vehicleSpecs(vehicle)}</Text>
        </View>
      </View>
      <Rule />
      <Row
        icon={CalendarDays}
        title={`${moment(times.day, times.time)} – ${moment(returnDay(times), times.time)}`}
        detail={daysLabel(times.days)}
      />
    </Panel>
  );
}

/** C21. */
export function LicenceStatusScreen({ rental: asked }: { rental: LicenceRental | null }) {
  const router = useRouter();
  const query = useLicenceStatus(getApiClient(), asked);
  const status = query.data;
  if (!status) {
    return query.isError ? (
      <Failed title="Driving licence" error={query.error} onRetry={() => void query.refetch()} />
    ) : (
      <Loading title="Driving licence" />
    );
  }
  if (status.state === "MISSING" && !status.vehicle) {
    return (
      <Frame title="Driving licence" backTo={SELF_DRIVE_PATH}>
        <FindVehicle title="You haven’t added a driving licence." />
      </Frame>
    );
  }

  const rental = rentalOf(status);
  const result = licenceResult(status);
  const { icon: Icon, disk, color } = RESULT_LOOK[result.tone];
  const added = status.state === "ADDED";
  const next = rental ? (added ? checkoutPath(rental) : licencePath(rental)) : SELF_DRIVE_PATH;
  return (
    <Frame
      title="Driving licence"
      backTo={rental ? vehiclePath(rental.vehicleId) : SELF_DRIVE_PATH}
      footer={
        <MainButton onPress={() => router.push(next as never)}>{result.action}</MainButton>
      }
    >
      <View accessibilityLiveRegion="polite" className="items-center gap-4 pt-1">
        <View className={cn("size-20 items-center justify-center rounded-full", disk)}>
          <Icon size={32} strokeWidth={1.85} color={color} />
        </View>
        <View>
          <Text accessibilityRole="header" className="text-center text-2xl font-extrabold text-text">
            {result.title}
          </Text>
          {result.detail ? (
            <Text className="mt-1 text-center text-base text-text-secondary">{result.detail}</Text>
          ) : null}
        </View>
      </View>
      {rental ? <Trip status={status} rental={rental} /> : null}
      {added ? <Note icon={IdCard}>{BRING_LICENCE}</Note> : null}
      <Note icon={ShieldCheck}>{LICENCE_HOLDER}</Note>
      {added && rental ? (
        <Button variant="ghost" onPress={() => router.push(changeLicencePath(rental) as never)}>
          Change licence
        </Button>
      ) : null}
    </Frame>
  );
}
