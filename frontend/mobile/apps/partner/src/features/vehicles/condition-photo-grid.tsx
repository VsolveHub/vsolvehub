import { ApiRequestError } from "@vsolve/api-client";
import { describeLocalFile } from "@vsolve/mobile-core";
import { COLOR_TOKENS, ErrorAnchor, Spinner, Text, cn, useT } from "@vsolve/mobile-ui";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { photoProblem } from "@vsolve/query/driving-licence";
import type { ConditionAngle, ConditionPhoto } from "@vsolve/query/vehicle-handover";
import type { HandoverPhoto } from "@vsolve/query/vehicle-handover-api";
import type { PaperFile } from "@vsolve/query/vehicle-listing-api";
import { Image } from "expo-image";
import { Camera, type LucideIcon } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { PickPermissionError, phonePaperFile, pickFile } from "./pick-file";
import { Note, Outline, PanelTitle, Small, UploadBox, VehicleSheet } from "./vehicle-kit";

/** Takes or chooses one photo, checks it and sends it. */
async function takePhoto(
  source: "camera" | "library",
  t: (key: string) => string,
  to: {
    add: (file: PaperFile, preview: string, failed: string) => Promise<void>;
    refuse: (message: string) => void;
  },
): Promise<void> {
  try {
    const file = await pickFile(source);
    if (!file) return;
    const measured = await describeLocalFile(file.uri);
    if (photoProblem({ type: file.type, size: measured.sizeBytes })) {
      to.refuse(t("vehicles.handover.photos.type"));
      return;
    }
    await to.add(phonePaperFile(file, measured), file.uri, t("vehicles.handover.photos.failed"));
  } catch (problem) {
    to.refuse(
      problem instanceof PickPermissionError
        ? t("vehicles.photos.permission")
        : problem instanceof ApiRequestError
          ? friendlyErrorMessage(problem)
          : t("vehicles.handover.photos.failed"),
    );
  }
}

/** The photos of a record that was sent, three in a row. Each one opens large. */
export function ConditionPhotoGrid({
  photos,
  customerName,
  wide = false,
}: {
  photos: readonly ConditionPhoto[];
  customerName: string;
  /** Two in a row, without their names. */
  wide?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState<ConditionPhoto | null>(null);
  const nameOf = (photo: ConditionPhoto) =>
    photo.taken_by === "CUSTOMER"
      ? t("vehicles.handover.photos.customer", { name: customerName })
      : t(`vehicles.angle.${photo.angle}`);
  return (
    <View className="-mx-[5px] flex-row flex-wrap gap-y-2.5">
      {photos.map((photo) => (
        <View key={photo.id} className={cn("px-[5px]", wide ? "w-1/2" : "w-1/3")}>
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel={nameOf(photo)}
            disabled={!photo.url}
            onPress={() => setOpen(photo)}
            className="gap-1.5 active:opacity-70"
          >
            <View
              className={cn(
                "w-full items-center justify-center overflow-hidden rounded-[10px] bg-info-surface",
                wide ? "aspect-[1.35]" : "h-[62px]",
              )}
            >
              {photo.url ? (
                <Image source={{ uri: photo.url }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <Camera size={20} strokeWidth={1.85} color={COLOR_TOKENS.infoText} />
              )}
            </View>
            {wide ? null : (
              <Text className="text-center text-xs font-medium leading-[18px] text-text-muted">{nameOf(photo)}</Text>
            )}
          </Pressable>
        </View>
      ))}
      <VehicleSheet open={open !== null} onClose={() => setOpen(null)} title={open ? nameOf(open) : ""}>
        {open?.url ? (
          <Image
            source={{ uri: open.url }}
            accessibilityLabel={nameOf(open)}
            contentFit="contain"
            style={{ width: "100%", aspectRatio: 1, borderRadius: 14 }}
          />
        ) : null}
      </VehicleSheet>
    </View>
  );
}

/** Where a photo comes from: the camera or the phone's photos. */
export function PhotoSourceSheet({
  open,
  title,
  onClose,
  onTake,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onTake: (source: "camera" | "library") => void;
  /** More to do with the photo that is already there. */
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <VehicleSheet open={open} onClose={onClose} title={title}>
      <View className="gap-2.5">
        <Outline label={t("vehicles.photos.camera")} onPress={() => onTake("camera")} />
        <Outline label={t("vehicles.photos.library")} onPress={() => onTake("library")} />
        {children}
      </View>
    </VehicleSheet>
  );
}

/** One place for each side of the vehicle. A photo is sent as soon as it is taken. */
export function TakeConditionPhotos({
  angles,
  photos,
  missing,
  title,
  end,
  add,
  refuse,
}: {
  /** What the photos are of, when "Condition photos" is not it. */
  title?: string;
  /** What stands against the title. */
  end?: ReactNode;
  angles: readonly ConditionAngle[];
  photos: Partial<Record<ConditionAngle, HandoverPhoto>>;
  /** The record was sent without every photo. */
  missing: boolean;
  add: (angle: ConditionAngle, file: PaperFile, preview: string, failed: string) => Promise<void>;
  refuse: (angle: ConditionAngle, message: string) => void;
}) {
  const t = useT();
  const [menu, setMenu] = useState<ConditionAngle | null>(null);
  const nameOf = (angle: ConditionAngle) => t(`vehicles.angle.${angle}`);

  const take = async (angle: ConditionAngle, source: "camera" | "library") => {
    setMenu(null);
    await takePhoto(source, t, {
      add: (file, preview, failed) => add(angle, file, preview, failed),
      refuse: (message) => refuse(angle, message),
    });
  };

  return (
    <View className="gap-3">
      <PanelTitle end={end}>{title ?? t("vehicles.handover.photos")}</PanelTitle>
      <View className="-mx-[5px] flex-row flex-wrap gap-y-2.5">
        {angles.map((angle) => {
          const photo = photos[angle];
          const busy = photo?.step === "sending";
          const bad = photo?.step === "failed" || (missing && !photo);
          return (
            <View key={angle} className="w-1/3 px-[5px]">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(
                  photo?.step === "sent" ? "vehicles.photos.changeNamed" : "vehicles.photos.addNamed",
                  { name: nameOf(angle) },
                )}
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                onPress={() => setMenu(angle)}
                className="gap-1.5 active:opacity-70"
              >
                <View
                  className={cn(
                    "h-[62px] w-full items-center justify-center overflow-hidden rounded-[10px]",
                    bad ? "border border-danger-text bg-danger-surface" : "bg-info-surface",
                  )}
                >
                  {photo && photo.step !== "failed" && photo.preview ? (
                    <Image source={{ uri: photo.preview }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <Camera
                      size={20}
                      strokeWidth={1.85}
                      color={bad ? COLOR_TOKENS.dangerText : COLOR_TOKENS.infoText}
                    />
                  )}
                  {busy ? (
                    <View className="absolute inset-0 items-center justify-center bg-surface/70">
                      <Spinner size="sm" />
                    </View>
                  ) : null}
                </View>
                <Text className="text-center text-xs font-medium leading-[18px] text-text-muted">{nameOf(angle)}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>
      {angles.map((angle) => {
        const photo = photos[angle];
        return photo?.step === "failed" ? (
          <Note key={angle} tone="danger" alert title={nameOf(angle)}>
            {photo.message}
          </Note>
        ) : null;
      })}
      {missing ? (
        <ErrorAnchor>
          <Note tone="danger" alert>
            {t("vehicles.handover.photos.error")}
          </Note>
        </ErrorAnchor>
      ) : null}
      <PhotoSourceSheet
        open={menu !== null}
        title={menu ? nameOf(menu) : ""}
        onClose={() => setMenu(null)}
        onTake={(source) => (menu ? void take(menu, source) : undefined)}
      />
    </View>
  );
}

/** One photo already chosen, with a spinner over it until it is sent. */
function ProofPhoto({ photo }: { photo: HandoverPhoto }) {
  if (photo.step === "failed") return null;
  return (
    <>
      {photo.preview ? (
        <Image source={{ uri: photo.preview }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : null}
      {photo.step === "sending" ? (
        <View className="absolute inset-0 items-center justify-center bg-surface/70">
          <Spinner size="sm" />
        </View>
      ) : null}
    </>
  );
}

/** Up to a few proof photos for one charge: a row of places, or one dashed `box` to add them to. */
export function EvidencePhotos<Slot extends string>({
  slots,
  photos,
  add,
  refuse,
  box,
}: {
  slots: readonly Slot[];
  photos: Partial<Record<Slot, HandoverPhoto>>;
  add: (slot: Slot, file: PaperFile, preview: string, failed: string) => Promise<void>;
  refuse: (slot: Slot, message: string) => void;
  box?: { icon: LucideIcon; title: string; detail: string };
}) {
  const t = useT();
  const [menu, setMenu] = useState<Slot | null>(null);
  const added = (slot: Slot) => {
    const photo = photos[slot];
    return photo && photo.step !== "failed" ? photo : null;
  };
  const free = slots.find((slot) => !added(slot));

  const take = async (slot: Slot, source: "camera" | "library") => {
    setMenu(null);
    await takePhoto(source, t, {
      add: (file, preview, failed) => add(slot, file, preview, failed),
      refuse: (message) => refuse(slot, message),
    });
  };
  const some = slots.some((slot) => added(slot));

  return (
    <View className="gap-3">
      {box ? (
        free === undefined ? null : (
          <UploadBox icon={box.icon} title={box.title} detail={box.detail} onPress={() => setMenu(free)} />
        )
      ) : (
        <View>
          <PanelTitle>{t("vehicles.v3.photos")}</PanelTitle>
          <Small>{t("vehicles.v3.photosUpTo", { count: slots.length })}</Small>
        </View>
      )}
      {box && !some ? null : (
        <View className="flex-row gap-2.5">
          {slots.map((slot, index) => {
            const photo = added(slot);
            if (box && !photo) return <View key={slot} className="flex-1" />;
            return (
              <Pressable
                key={slot}
                accessibilityRole="button"
                accessibilityLabel={t(photo ? "vehicles.photos.changeNamed" : "vehicles.photos.addNamed", {
                  name: String(index + 1),
                })}
                accessibilityState={{ disabled: photo?.step === "sending" }}
                disabled={photo?.step === "sending"}
                onPress={() => setMenu(slot)}
                className="h-[62px] flex-1 items-center justify-center overflow-hidden rounded-[10px] bg-info-surface active:opacity-70"
              >
                {photo ? <ProofPhoto photo={photo} /> : <Camera size={20} strokeWidth={1.85} color={COLOR_TOKENS.infoText} />}
              </Pressable>
            );
          })}
        </View>
      )}
      {slots.map((slot) => {
        const photo = photos[slot];
        return photo?.step === "failed" ? (
          <Note key={slot} tone="danger" alert>
            {photo.message}
          </Note>
        ) : null;
      })}
      <PhotoSourceSheet
        open={menu !== null}
        title={t("vehicles.return.addPhoto")}
        onClose={() => setMenu(null)}
        onTake={(source) => (menu ? void take(menu, source) : undefined)}
      />
    </View>
  );
}
