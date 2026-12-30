import { Button, COLOR_TOKENS, Spinner, Text } from "@vsolve/mobile-ui";
import { photoProblem } from "@vsolve/query/driving-licence";
import { ANGLE_NAMES, type ConditionPhoto } from "@vsolve/query/vehicle-handover";
import { CUSTOMER_PHOTO_SLOTS, type CustomerPhotoSlot, type HandoverPhoto } from "@vsolve/query/vehicle-handover-api";
import type { PaperFile } from "@vsolve/query/vehicle-listing-api";
import { Image } from "expo-image";
import { Camera } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { BottomSheet as Sheet } from "@/features/pickup-drop";

import { Row } from "./kit";
import { PhotoPermissionError, phonePhoto, pickPhoto, type PhotoSource } from "./licence-photo";

/** The photos of a record, three in a row. Each one opens large. */
export function ConditionPhotos({
  photos,
  nameOf = (photo) => ANGLE_NAMES[photo.angle],
  columns = 3,
}: {
  columns?: 2 | 3;
  photos: readonly ConditionPhoto[];
  nameOf?: (photo: ConditionPhoto) => string;
}) {
  const [open, setOpen] = useState<ConditionPhoto | null>(null);
  return (
    <View className="-mx-[5px] flex-row flex-wrap gap-y-2.5">
      {photos.map((photo) => (
        <View key={photo.id} className={columns === 2 ? "w-1/2 px-[5px]" : "w-1/3 px-[5px]"}>
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel={`Open the photo: ${nameOf(photo)}`}
            disabled={!photo.url}
            onPress={() => setOpen(photo)}
            className="gap-1.5 active:opacity-70"
          >
            <View
              className={`w-full items-center justify-center overflow-hidden rounded-[10px] bg-info-surface ${columns === 2 ? "h-24" : "h-[62px]"}`}
            >
              {photo.url ? (
                <Image source={{ uri: photo.url }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <Camera size={20} strokeWidth={1.85} color={COLOR_TOKENS.infoText} />
              )}
            </View>
            <Text className="text-center text-xs font-medium text-text">{nameOf(photo)}</Text>
          </Pressable>
        </View>
      ))}
      <Sheet
        open={open !== null}
        onOpenChange={(next) => (next ? undefined : setOpen(null))}
        title={open ? nameOf(open) : ""}
      >
        {open?.url ? (
          <Image
            source={{ uri: open.url }}
            accessibilityLabel={nameOf(open)}
            contentFit="contain"
            style={{ width: "100%", aspectRatio: 1, borderRadius: 14 }}
          />
        ) : null}
      </Sheet>
    </View>
  );
}

const SOURCES: readonly { source: PhotoSource; label: string }[] = [
  { source: "camera", label: "Take a photo" },
  { source: "library", label: "Choose from gallery" },
];

/** "Anything the partner missed": up to four photos of the customer's own. */
export function AddConditionPhotos({
  photos,
  add,
  refuse,
  detail = "Anything the partner missed",
}: {
  detail?: string;
  photos: Partial<Record<CustomerPhotoSlot, HandoverPhoto>>;
  add: (slot: CustomerPhotoSlot, file: PaperFile, preview: string, failed: string) => Promise<void>;
  refuse: (slot: CustomerPhotoSlot, message: string) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  // A photo that failed gives its place to the next one.
  const free = CUSTOMER_PHOTO_SLOTS.find((slot) => !photos[slot] || photos[slot].step === "failed");
  const shown = CUSTOMER_PHOTO_SLOTS.flatMap((slot) => {
    const photo = photos[slot];
    return photo && photo.step !== "failed" ? [{ slot, photo }] : [];
  });
  const failure = CUSTOMER_PHOTO_SLOTS.map((slot) => photos[slot]).find((photo) => photo?.step === "failed");

  const choose = async (source: PhotoSource) => {
    setChoosing(false);
    if (!free) return;
    try {
      const photo = await pickPhoto(source);
      if (!photo) return;
      const problem = photoProblem(photo);
      if (problem) refuse(free, problem);
      else await add(free, phonePhoto(photo), photo.uri, "The photo did not upload. Try again.");
    } catch (error) {
      refuse(
        free,
        error instanceof PhotoPermissionError
          ? "Allow the camera and photos in your phone settings."
          : "The photo could not be opened. Choose another one.",
      );
    }
  };

  return (
    <View className="gap-3">
      {shown.length > 0 ? (
        <View className="flex-row flex-wrap gap-2.5">
          {shown.map(({ slot, photo }) => (
            <View key={slot} className="h-16 w-20 items-center justify-center overflow-hidden rounded-[10px] bg-info-surface">
              <Image
                source={{ uri: photo.preview }}
                accessibilityLabel="A photo you added"
                style={StyleSheet.absoluteFill}
                contentFit="cover"
              />
              {photo.step === "sending" ? (
                <View className="absolute inset-0 items-center justify-center bg-surface/70">
                  <Spinner size="sm" />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {free ? (
        <Row icon={Camera} title="Add a photo" detail={detail} onPress={() => setChoosing(true)} />
      ) : null}
      {failure?.step === "failed" ? (
        <Text accessibilityRole="alert" className="text-sm text-danger-text">
          {failure.message}
        </Text>
      ) : null}
      <Sheet open={choosing} onOpenChange={setChoosing} title="Add a photo">
        <View className="gap-2.5 pb-2">
          {SOURCES.map(({ source, label }) => (
            <Button key={source} variant="outline" size="lg" onPress={() => void choose(source)}>
              {label}
            </Button>
          ))}
        </View>
      </Sheet>
    </View>
  );
}
