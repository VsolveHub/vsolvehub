// P32: each side of the vehicle, before and after.
import { COLOR_TOKENS, Text, useT, useTranslator } from "@vsolve/mobile-ui";
import { partnerMoment, type PartnerRental } from "@vsolve/query/partner-vehicle-booking";
import type { ConditionAngle, ConditionRecord } from "@vsolve/query/vehicle-handover";
import { Image } from "expo-image";
import { Camera, ChevronLeft, ChevronRight, ZoomIn } from "lucide-react-native";
import { useState } from "react";
import { PanResponder, Pressable, StyleSheet, View } from "react-native";

import { BookedVehicle } from "./booking-parts";
import {
  Action,
  AmountLine,
  Between,
  Note,
  Panel,
  RoundButton,
  Rule,
  TextAction,
  Title,
  VehicleScreen,
  VehicleSheet,
} from "./vehicle-kit";

/** How far a finger moves sideways before it is a swipe. */
const SWIPE = 40;

type AnglePhotos = Partial<Record<ConditionAngle, string>>;

/** The partner's own photos of a record, by side. */
export function photosByAngle(record: ConditionRecord | null): AnglePhotos {
  const photos: AnglePhotos = {};
  for (const photo of record?.photos ?? []) {
    if (photo.taken_by !== "CUSTOMER" && photo.url) photos[photo.angle] = photo.url;
  }
  return photos;
}

function Side({ label, url, onZoom }: { label: string; url: string | undefined; onZoom: (url: string) => void }) {
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={label}
      disabled={!url}
      onPress={() => (url ? onZoom(url) : undefined)}
      className="flex-1 gap-1.5 active:opacity-70"
    >
      <View className="aspect-[1.35] w-full items-center justify-center overflow-hidden rounded-[14px] bg-info-surface">
        {url ? (
          <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <Camera size={24} strokeWidth={1.85} color={COLOR_TOKENS.infoText} />
        )}
      </View>
      <Between>
        <Text className="text-xs font-bold text-text">{label}</Text>
        <ZoomIn size={20} strokeWidth={1.85} color={COLOR_TOKENS.textLink} />
      </Between>
    </Pressable>
  );
}

export function ComparePhotos({
  rental,
  angles,
  before,
  after,
  takenAt,
  returnedAt,
  onBack,
  onMark,
}: {
  rental: PartnerRental;
  angles: readonly ConditionAngle[];
  before: AnglePhotos;
  after: AnglePhotos;
  takenAt: string | undefined;
  returnedAt: string | null | undefined;
  onBack: () => void;
  /** Left out once charges can no longer be added. */
  onMark?: () => void;
}) {
  const t = useT();
  const { locale } = useTranslator();
  const [at, setAt] = useState(0);
  const [zoomed, setZoomed] = useState<string | null>(null);
  const total = angles.length;
  const turn = (by: number) => setAt((now) => (now + by + total) % total);
  const [swipe] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, { dx, dy }) => Math.abs(dx) > 12 && Math.abs(dx) > 2 * Math.abs(dy),
      onPanResponderRelease: (_event, { dx }) => {
        if (Math.abs(dx) > SWIPE) turn(dx < 0 ? 1 : -1);
      },
    }),
  );
  const angle = angles[at];
  if (!angle) return null;
  const name = t(`vehicles.angle.${angle}`);
  return (
    <VehicleScreen
      title={t("vehicles.return.compare")}
      onBack={onBack}
      footer={
        onMark ? (
          <>
            <TextAction label={t("vehicles.v3.backToInspection")} onPress={onBack} />
            <Action label={t("vehicles.v3.markDamage")} onPress={onMark} />
          </>
        ) : (
          <Action label={t("vehicles.return.back")} onPress={onBack} />
        )
      }
    >
      <Title detail={t("vehicles.v3.swipe")}>{name}</Title>
      <View className="flex-row gap-2.5" {...swipe.panHandlers}>
        <Side label={t("vehicles.v3.before")} url={before[angle]} onZoom={setZoomed} />
        <Side label={t("vehicles.v3.after")} url={after[angle]} onZoom={setZoomed} />
      </View>
      <Between>
        <RoundButton icon={ChevronLeft} label={t("vehicles.v3.previousAngle")} onPress={() => turn(-1)} />
        <Text accessibilityLiveRegion="polite" className="text-sm font-bold text-text">
          {t("vehicles.v3.angleOf", { at: at + 1, total })}
        </Text>
        <RoundButton icon={ChevronRight} label={t("vehicles.v3.nextAngle")} onPress={() => turn(1)} />
      </Between>
      <Panel>
        <BookedVehicle rental={rental} />
        {takenAt || returnedAt ? <Rule /> : null}
        {takenAt ? <AmountLine label={t("vehicles.v3.before")} value={partnerMoment(takenAt, locale)} /> : null}
        {returnedAt ? <AmountLine label={t("vehicles.v3.after")} value={partnerMoment(returnedAt, locale)} /> : null}
      </Panel>
      <Note icon={ZoomIn}>{t("vehicles.v3.zoom")}</Note>
      <VehicleSheet open={zoomed !== null} title={name} onClose={() => setZoomed(null)}>
        {zoomed ? (
          <Image
            source={{ uri: zoomed }}
            accessibilityLabel={name}
            contentFit="contain"
            style={{ width: "100%", aspectRatio: 1, borderRadius: 14 }}
          />
        ) : null}
      </VehicleSheet>
    </VehicleScreen>
  );
}
