import { friendlyErrorMessage } from "@vsolve/query/native";
import { PARTNER_REVIEWS_PATH } from "@vsolve/query/vehicle-after";
import { usePartnerReviews } from "@vsolve/query/vehicle-after-api";
import {
  VEHICLES_PATH,
  canSubmit,
  includedLine,
  nextPage,
  vehicleLine,
  vehiclePath,
  type Vehicle,
} from "@vsolve/query/vehicle-listing";
import { useVehicleChanges } from "@vsolve/query/vehicle-listing-api";
import { getApiClient } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import {
  Armchair,
  CalendarX,
  Clock3,
  FileText,
  Fuel,
  IdCard,
  Images,
  MapPin,
  Pencil,
  ReceiptText,
  Route,
  ShieldCheck,
  Store,
  Wallet,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { PlaceMap } from "./place-map";
import { usePartnerNames } from "./use-vehicle-host";
import {
  Action,
  AmountLine,
  InfoRow,
  Note,
  Panel,
  PanelTitle,
  StateTag,
  TextAction,
  Title,
  VehicleScreen,
  VehicleSheet,
} from "./vehicle-kit";

function Gallery({ vehicle }: { vehicle: Vehicle }) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const total = vehicle.photos.length;
  const photo = vehicle.photos[index] ?? vehicle.photos[0];
  if (!photo) return <View className="-mx-4 -mt-4 bg-surface-sunken" style={{ aspectRatio: 1.62 }} />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${vehicle.title}, ${t(`vehicles.angle.${photo.angle}`)}. ${t("vehicles.preview.photo", { index: index + 1, total })}`}
      accessibilityHint={t("vehicles.preview.nextPhoto")}
      onPress={() => setIndex((index + 1) % total)}
      className="-mx-4 -mt-4 overflow-hidden bg-surface-sunken"
      style={{ aspectRatio: 1.62 }}
    >
      <Image source={{ uri: photo.url }} style={StyleSheet.absoluteFill} contentFit="cover" />
      <View className="absolute bottom-3 right-4 flex-row items-center gap-1.5 rounded-lg bg-navy-900/75 px-[9px] py-[5px]">
        <Images size={17} strokeWidth={1.85} color={COLOR_TOKENS.textInverse} />
        <Text className="text-xs font-bold text-text-inverse">{`${index + 1} / ${total}`}</Text>
      </View>
    </Pressable>
  );
}

/** What the customer agrees to, in the partner's own numbers. */
function TermsSheet({ vehicle, onClose }: { vehicle: Vehicle; onClose: () => void }) {
  const t = useT();
  const rows = [
    {
      icon: Route,
      title: t("vehicles.preview.distance"),
      detail:
        vehicle.km_limit_per_day === null
          ? t("vehicles.price.unlimited")
          : t("vehicles.v3.terms.distance", {
              km: vehicle.km_limit_per_day,
              amount: formatMoney(vehicle.extra_km_paise),
            }),
    },
    { icon: Fuel, title: t("vehicles.preview.fuel"), detail: t("vehicles.v3.terms.fuel") },
    {
      icon: Clock3,
      title: t("vehicles.after.home.LATE"),
      detail: t("vehicles.v3.terms.late", { amount: formatMoney(vehicle.late_fee_per_hour_paise) }),
    },
    { icon: CalendarX, title: t("vehicles.v3.terms.cancelTitle"), detail: t("vehicles.v3.fullRefund") },
    {
      icon: Wallet,
      title: t("vehicles.v3.terms.depositTitle"),
      detail: t("vehicles.v3.terms.deposit", { amount: formatMoney(vehicle.deposit_paise) }),
    },
    { icon: IdCard, title: t("vehicles.v3.terms.driverTitle"), detail: t("vehicles.v3.terms.driver") },
    { icon: ShieldCheck, title: t("vehicles.paper.name.INSURANCE"), detail: t("vehicles.v3.terms.insurance") },
    { icon: ReceiptText, title: t("vehicles.after.done.fines"), detail: t("vehicles.v3.terms.fines") },
  ];
  return (
    <VehicleSheet open title={t("vehicles.v3.rentalTerms")} onClose={onClose}>
      {rows.map((row) => (
        <InfoRow key={row.title} {...row} />
      ))}
    </VehicleSheet>
  );
}

/** The partner as a customer sees them, with the rating their rentals have earned. */
function PartnerCard({ area }: { area: string }) {
  const t = useT();
  const router = useRouter();
  const { shop } = usePartnerNames();
  const score = usePartnerReviews(getApiClient(), "").data?.partner;
  if (!shop) return null;
  const rating =
    score?.count && score.average !== null
      ? [
          score.average.toFixed(1),
          t(score.count === 1 ? "vehicles.after.reviews.one" : "vehicles.after.reviews.count", { count: score.count }),
        ]
      : [t("vehicles.preview.new")];
  return (
    <Panel>
      <InfoRow
        icon={Store}
        title={shop}
        detail={[...rating, area].filter(Boolean).join(" · ")}
        onPress={() => router.push(PARTNER_REVIEWS_PATH as never)}
      />
    </Panel>
  );
}

/** P16. What a customer will see, and the button that sends it to Operations. */
export function VehiclePreview({ vehicle }: { vehicle: Vehicle }) {
  const t = useT();
  const router = useRouter();
  const { act } = useVehicleChanges(getApiClient(), vehicle.id);
  const [terms, setTerms] = useState(false);
  const sending = vehicle.state === "DRAFT" || vehicle.state === "CHANGES_NEEDED";
  const area = [vehicle.pickup_area, vehicle.pickup_city].filter(Boolean).join(", ");
  const edit = (page: "details" | "price", name: string) =>
    sending ? (
      <TextAction
        icon={Pencil}
        label={t("vehicles.preview.edit")}
        name={t(name)}
        onPress={() => router.push(vehiclePath(vehicle.id, page) as never)}
      />
    ) : null;

  return (
    <VehicleScreen
      title={t("vehicles.page.preview")}
      footer={
        !sending ? (
          <Action label={t("vehicles.status.mine")} onPress={() => router.replace(VEHICLES_PATH as never)} />
        ) : canSubmit(vehicle) ? (
          <Action
            label={t("vehicles.preview.submit")}
            busy={act.isPending}
            onPress={() =>
              act.mutate("submit", {
                // Back from "in review" never opens the preview that was already sent.
                onSuccess: () => router.replace(vehiclePath(vehicle.id, "status") as never),
              })
            }
          />
        ) : (
          <Action
            label={t("vehicles.preview.finish")}
            onPress={() => router.push(vehiclePath(vehicle.id, nextPage(vehicle)) as never)}
          />
        )
      }
    >
      <Gallery vehicle={vehicle} />
      <View className="flex-row items-center justify-between gap-3">
        <View className="min-w-0 flex-1">
          <Title detail={vehicleLine(vehicle, t)}>{vehicle.title}</Title>
        </View>
        <StateTag tone="info" label={t("vehicles.preview.new")} />
      </View>
      {edit("details", "vehicles.preview.editDetails")}

      <Panel>
        <PanelTitle end={edit("price", "vehicles.preview.editPrice")}>{t("vehicles.preview.rate")}</PanelTitle>
        <AmountLine label={t("vehicles.preview.dailyRent")} value={formatMoney(vehicle.daily_rate_paise)} />
        <AmountLine label={t("vehicles.preview.deposit")} value={formatMoney(vehicle.deposit_paise)} />
        <AmountLine
          label={t("vehicles.preview.distance")}
          value={
            vehicle.km_limit_per_day === null
              ? t("vehicles.price.unlimited")
              : t("vehicles.preview.kmPerDay", { km: vehicle.km_limit_per_day })
          }
        />
        {vehicle.km_limit_per_day === null ? null : (
          <AmountLine
            label={t("vehicles.preview.extra")}
            value={t("vehicles.preview.perKm", { amount: formatMoney(vehicle.extra_km_paise) })}
          />
        )}
        <AmountLine label={t("vehicles.preview.fuel")} value={t("vehicles.preview.fuelRule")} />
      </Panel>

      <Panel>
        <PanelTitle>{t("vehicles.preview.included")}</PanelTitle>
        <InfoRow icon={vehicle.kind === "CAR" ? Armchair : ShieldCheck} title={includedLine(vehicle, t)} />
      </Panel>

      <PartnerCard area={vehicle.pickup_area} />

      <Panel>
        <PanelTitle>{t("vehicles.preview.collection")}</PanelTitle>
        <PlaceMap
          name={vehicle.pickup_area || vehicle.pickup_city}
          latitude={vehicle.pickup_latitude}
          longitude={vehicle.pickup_longitude}
        />
        <InfoRow icon={MapPin} title={area} detail={t("vehicles.preview.exactLater")} />
        {edit("price", "vehicles.preview.editPickup")}
      </Panel>

      <Note>{t("vehicles.v3.fullRefund")}</Note>
      <TextAction icon={FileText} label={t("vehicles.v3.rentalTerms")} onPress={() => setTerms(true)} />
      {terms ? <TermsSheet vehicle={vehicle} onClose={() => setTerms(false)} /> : null}

      {sending && !canSubmit(vehicle) ? <Note tone="warning">{t("vehicles.preview.notReady")}</Note> : null}
      {act.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(act.error)}
        </Note>
      ) : null}
    </VehicleScreen>
  );
}
