// "Add photo" first asks where the photo comes from: Camera or Gallery. A camera photo is
// handed back the moment it is taken, so the screen uploads it straight away; the gallery can
// give several at once. The website needs none of this: a phone's browser asks the same
// question itself when a file input opens.
import * as ImagePicker from "expo-image-picker";
import { COLOR_TOKENS, Sheet, Text, useT } from "@vsolve/mobile-ui";
import { Camera, Images, type LucideIcon } from "lucide-react-native";
import { useRef, useState } from "react";
import { Linking, Platform, Pressable, View } from "react-native";

import { GALLERY_AS_JPEG } from "@/lib/gallery-photo";

import { roomError } from "./room-management-ui";
import { Button } from "./stays-controls";

export type PickedPhoto = ImagePicker.ImagePickerAsset;
type PhotoSource = "camera" | "gallery";

/** `limit` is how many more photos fit; leave it out when there is no limit. */
export function usePhotoSource({ limit, onPicked }: { limit?: number; onPicked: (photos: PickedPhoto[]) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingSource = useRef<PhotoSource | null>(null);
  const picking = useRef(false);

  async function pick(source: PhotoSource) {
    try {
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setDenied(true);
          setOpen(true);
          return;
        }
        setOpen(false);
        const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8 });
        const photo = result.canceled ? undefined : result.assets[0];
        if (photo) onPicked([photo]);
      } else {
        setOpen(false);
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          // 0 is the picker's "no limit".
          allowsMultipleSelection: limit === undefined || limit > 1,
          selectionLimit: limit === undefined ? 0 : Math.max(limit, 1),
          quality: 0.8,
          ...GALLERY_AS_JPEG,
        });
        if (!result.canceled && result.assets.length > 0) onPicked(result.assets);
      }
    } catch (reason) {
      setOpen(false);
      setError(roomError(reason));
    } finally {
      picking.current = false;
    }
  }

  function choose(source: PhotoSource) {
    if (picking.current) return;
    picking.current = true;
    if (Platform.OS === "ios") {
      // UIKit can keep the sheet's native window active during its closing animation.
      pendingSource.current = source;
      setOpen(false);
    } else {
      void pick(source);
    }
  }

  function onSheetDismissed() {
    const source = pendingSource.current;
    pendingSource.current = null;
    if (source !== null) void pick(source);
  }

  const sheet = (
    <Sheet open={open} onOpenChange={setOpen} onDismiss={onSheetDismissed} title={t("stays.photos.add")}>
      <View className="gap-4 pb-2">
        <View className="flex-row gap-3">
          <SourceTile
            Icon={Camera}
            label={t("stays.photos.camera")}
            accessibilityLabel={t("screens.takePhotoWithCamera")}
            onPress={() => choose("camera")}
          />
          <SourceTile
            Icon={Images}
            label={t("stays.photos.gallery")}
            accessibilityLabel={t("screens.chooseFromPhotoLibrary")}
            onPress={() => choose("gallery")}
          />
        </View>
        {denied ? (
          <View accessibilityLiveRegion="polite" className="gap-3 rounded-control border border-warning-line bg-warning-surface p-3">
            <Text className="text-sm font-semibold text-warning-text">{t("screens.cameraOrPhotoAccessIsOff")}</Text>
            <Button size="sm" variant="outline" onPress={() => void Linking.openSettings()}>
              {t("screens.openSettings")}
            </Button>
          </View>
        ) : null}
      </View>
    </Sheet>
  );

  return {
    open: () => {
      if (picking.current) return;
      setDenied(false);
      setError(null);
      setOpen(true);
    },
    sheet,
    /** Only when the camera or gallery itself failed to open; upload problems are the screen's. */
    error,
  };
}

function SourceTile({
  Icon,
  label,
  accessibilityLabel,
  onPress,
}: {
  Icon: LucideIcon;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className="min-h-28 flex-1 items-center justify-center gap-2 rounded-card border border-line bg-surface p-4 active:bg-surface-sunken"
    >
      <View className="size-14 items-center justify-center rounded-full bg-surface-sunken">
        <Icon size={28} color={COLOR_TOKENS.action} />
      </View>
      <Text className="text-base font-bold text-navy-900">{label}</Text>
    </Pressable>
  );
}
