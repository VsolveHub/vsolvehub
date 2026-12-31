import { getApiClient } from "@vsolve/mobile-core";
import { ErrorState, Skeleton, Text, useT, useTranslator } from "@vsolve/mobile-ui";
import { shortDay } from "@vsolve/query/day-calendar";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { useHandoverLicence } from "@vsolve/query/vehicle-handover-api";
import { Image } from "expo-image";
import { IdCard, UserRound } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { IconDisk, Note, Panel, PanelTitle, Small, StateTag, TextAction, VehicleSheet } from "./vehicle-kit";

/** The customer's licence. Its photo opens large, to hold against the original. */
export function LicencePanel({ bookingId }: { bookingId: string }) {
  const t = useT();
  const { locale } = useTranslator();
  const { data: licence, error, refetch } = useHandoverLicence(getApiClient(), bookingId);
  const [large, setLarge] = useState(false);
  if (!licence) {
    return error ? (
      <ErrorState
        title={t("vehicles.handover.licenceFailed")}
        message={friendlyErrorMessage(error, t("vehicles.nothingChanged"))}
        actionLabel={t("vehicles.retry")}
        onAction={() => void refetch()}
      />
    ) : (
      <Skeleton className="h-28 w-full rounded-[14px]" />
    );
  }
  const day = (iso: string) => `${shortDay(iso, locale)} ${iso.slice(0, 4)}`;
  return (
    <>
      <View className="flex-row items-center gap-3.5 rounded-[14px] bg-info-surface p-4">
        {licence.photo_url ? (
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel={t("vehicles.handover.licence.photo")}
            onPress={() => setLarge(true)}
            className="active:opacity-70"
          >
            <Image
              source={{ uri: licence.photo_url ?? undefined }}
              cachePolicy="none"
              contentFit="cover"
              style={{ width: 75, height: 75, borderRadius: 12 }}
            />
          </Pressable>
        ) : (
          <IconDisk icon={UserRound} />
        )}
        <View className="min-w-0 flex-1 items-start">
          <StateTag tone="info" icon={IdCard} label={t("vehicles.handover.licence.added")} />
          <Text className="my-[7px] text-lg font-extrabold leading-6 tracking-[-0.6px] text-text">{licence.name}</Text>
          <Small>{`${licence.number} · ${licence.licence_class}`}</Small>
          <Small>{t("vehicles.handover.licence.validUntil", { date: day(licence.expires_on) })}</Small>
          <Small>{t("vehicles.handover.licence.born", { date: day(licence.date_of_birth) })}</Small>
        </View>
      </View>
      {licence.photo_url ? null : <Note tone="warning">{t("vehicles.handover.licence.noPhoto")}</Note>}
      <VehicleSheet open={large} title={t("vehicles.handover.licence.photo")} onClose={() => setLarge(false)}>
        <Image
          source={{ uri: licence.photo_url ?? undefined }}
          accessibilityLabel={t("vehicles.handover.licence.photo")}
          cachePolicy="none"
          contentFit="contain"
          style={{ width: "100%", aspectRatio: 1.6, borderRadius: 14 }}
        />
      </VehicleSheet>
    </>
  );
}

/** On a paid booking, before the handover. Each look is recorded, so it loads only when asked. */
export function CustomerLicence({ bookingId }: { bookingId: string }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  return (
    <Panel>
      <PanelTitle>{t("vehicles.booking.licence.title")}</PanelTitle>
      {shown ? (
        <>
          <LicencePanel bookingId={bookingId} />
          <Small>{t("vehicles.booking.licence.wrong")}</Small>
        </>
      ) : (
        <>
          <Small>{t("vehicles.booking.licence.hint")}</Small>
          <TextAction
            icon={IdCard}
            label={t("vehicles.booking.licence.view")}
            onPress={() => setShown(true)}
          />
        </>
      )}
    </Panel>
  );
}
