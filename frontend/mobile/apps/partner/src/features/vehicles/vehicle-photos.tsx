import {
  photoSlots,
  withPhoto,
  withoutPhoto,
  type PhotoSlot,
  type VehicleKind,
  type VehiclePhotos,
} from "@vsolve/query/vehicle-listing";
import { COLOR_TOKENS, ErrorAnchor, Spinner, Text, cn, useT } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { Camera } from "lucide-react-native";
import { useState, type Dispatch, type SetStateAction } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { uploadPartnerRentalPhoto } from "@/features/rentals/queries";

import { PhotoSourceSheet } from "./condition-photo-grid";
import { PickPermissionError, pickFile } from "./pick-file";
import { Note, Outline, Panel, PanelTitle, Small, StateTag, TextAction } from "./vehicle-kit";

export type SlotStates = Readonly<Record<string, "uploading" | "failed">>;

const EXTRA = {
  car: ["vehicles.v3.angle.seats", "vehicles.v3.angle.wheels"],
  bike: ["vehicles.v3.angle.seat", "vehicles.v3.angle.wheels", "vehicles.v3.angle.engine"],
};

/** The photo grid of P13: one place per side of the vehicle, then a few free ones. */
export function VehiclePhotoGrid({
  kind,
  photos,
  setPhotos,
  states,
  setStates,
  error,
}: {
  kind: VehicleKind;
  photos: VehiclePhotos;
  setPhotos: Dispatch<SetStateAction<VehiclePhotos>>;
  states: SlotStates;
  setStates: Dispatch<SetStateAction<SlotStates>>;
  error?: string;
}) {
  const t = useT();
  const [menu, setMenu] = useState<PhotoSlot | null>(null);
  const [refused, setRefused] = useState(false);
  const slots = photoSlots(kind);
  const others = slots.filter((slot) => slot.angle === "OTHER").map((slot) => slot.id);
  // The free places have a name to go by: what customers most want to see next.
  const nameOf = (slot: PhotoSlot) =>
    slot.angle === "OTHER"
      ? t(EXTRA[kind === "CAR" ? "car" : "bike"][others.indexOf(slot.id)] ?? "vehicles.angle.OTHER")
      : t(`vehicles.angle.${slot.angle}`);
  const failed = slots.filter((slot) => states[slot.id] === "failed");
  const chosen = menu ? photos.bySlot[menu.id] : undefined;

  const mark = (slotId: string, state: "uploading" | "failed" | null) =>
    setStates(({ [slotId]: _before, ...rest }) => (state ? { ...rest, [slotId]: state } : rest));
  const take = async (slot: PhotoSlot, source: "camera" | "library") => {
    setMenu(null);
    setRefused(false);
    try {
      const file = await pickFile(source);
      if (!file) return;
      mark(slot.id, "uploading");
      const { url } = await uploadPartnerRentalPhoto(file.uri, file.name);
      setPhotos((before) => withPhoto(before, slot.id, url));
      mark(slot.id, null);
    } catch (problem) {
      if (problem instanceof PickPermissionError) setRefused(true);
      else mark(slot.id, "failed");
    }
  };

  return (
    <Panel>
      <PanelTitle end={<StateTag tone="info" label={t("vehicles.photos.count")} />}>
        {t("vehicles.photos.title")}
      </PanelTitle>
      <Small>{t("vehicles.photos.hint")}</Small>
      <View className="-mx-[5px] flex-row flex-wrap gap-y-2.5">
        {slots.map((slot) => {
          const url = photos.bySlot[slot.id];
          const state = states[slot.id];
          const bad = state === "failed";
          return (
            <View key={slot.id} className="w-1/3 px-[5px]">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(url ? "vehicles.photos.changeNamed" : "vehicles.photos.addNamed", {
                  name: nameOf(slot),
                })}
                accessibilityState={{ disabled: state === "uploading", busy: state === "uploading" }}
                disabled={state === "uploading"}
                onPress={() => setMenu(slot)}
                className="gap-1.5 active:opacity-70"
              >
                <View
                  className={cn(
                    "h-[62px] w-full items-center justify-center overflow-hidden rounded-[10px]",
                    bad ? "border border-danger-text bg-danger-surface" : "bg-info-surface",
                  )}
                >
                  {url ? (
                    <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : state === "uploading" ? null : (
                    <Camera
                      size={20}
                      strokeWidth={1.85}
                      color={bad ? COLOR_TOKENS.dangerText : COLOR_TOKENS.infoText}
                    />
                  )}
                  {state === "uploading" ? (
                    <View className="absolute inset-0 items-center justify-center bg-surface/70">
                      <Spinner size="sm" />
                    </View>
                  ) : null}
                  {photos.cover === slot.id && url ? (
                    <View className="absolute bottom-1 left-1 rounded-md bg-navy-900 px-1.5 py-0.5">
                      <Text className="text-xs font-bold text-text-inverse">{t("vehicles.photos.cover")}</Text>
                    </View>
                  ) : null}
                </View>
                <Text className="text-center text-xs font-medium leading-[18px] text-text-muted">{nameOf(slot)}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
      {refused ? (
        <Note tone="danger" alert>
          {t("vehicles.photos.permission")}
        </Note>
      ) : null}
      {failed.map((slot) => (
        <Note key={slot.id} tone="danger" alert>
          {t("vehicles.photos.failed", { name: nameOf(slot) })}
        </Note>
      ))}
      {error ? (
        <ErrorAnchor>
          <Note tone="danger" alert>
            {error}
          </Note>
        </ErrorAnchor>
      ) : null}

      <PhotoSourceSheet
        open={menu !== null}
        title={menu ? nameOf(menu) : ""}
        onClose={() => setMenu(null)}
        onTake={(source) => (menu ? void take(menu, source) : undefined)}
      >
        {menu && chosen && photos.cover !== menu.id ? (
          <Outline
            label={t("vehicles.photos.makeCover")}
            onPress={() => {
              setPhotos((before) => ({ ...before, cover: menu.id }));
              setMenu(null);
            }}
          />
        ) : null}
        {menu && chosen ? (
          <TextAction
            tone="danger"
            label={t("vehicles.photos.remove")}
            onPress={() => {
              setPhotos((before) => withoutPhoto(before, menu.id));
              setMenu(null);
            }}
          />
        ) : null}
      </PhotoSourceSheet>
    </Panel>
  );
}
