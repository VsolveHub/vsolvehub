// Building photos, shared by the listing pages (steps 5 of 9) and the property card's
// "Building photos" panel, as on the website. "Add photo" asks Camera or Gallery first.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Text, WholePhoto, useT } from "@vsolve/mobile-ui";
import { Camera, Smartphone, X } from "lucide-react-native";
import { useState } from "react";
import { Platform, Pressable, View, useWindowDimensions } from "react-native";

import { addPartnerStayPropertyMedia, deletePartnerStayPropertyMedia } from "../queries";
import { refreshRooms, uploadConfigurationPhoto } from "../room-management-queries";
import { MAX_PHOTO_BYTES } from "../stay-photo-file";
import { usePhotoSource, type PickedPhoto } from "./photo-source";
import { ink, roomError } from "./room-management-ui";

export const MAX_PHOTOS = 8;

export type PhotoDraft = {
  localId: string;
  previewUrl: string;
  upright: boolean;
  remoteUrl?: string;
  uploading: boolean;
  failed?: boolean;
};

/** The photos that fit, as previews marked "Uploading…", and whether any was too large. */
export function draftsFor(picked: readonly PickedPhoto[], room: number) {
  // Native uploads check the exported file, since picker source metadata can be stale.
  const fits = Platform.OS === "web" ? picked.filter((photo) => !photo.fileSize || photo.fileSize <= MAX_PHOTO_BYTES) : picked;
  const stamp = Date.now();
  const chosen = fits.slice(0, Math.max(room, 0)).map((photo, index) => ({
    photo,
    draft: {
      localId: `${stamp}-${index}`,
      previewUrl: photo.uri,
      upright: photo.height > photo.width * 1.1,
      uploading: true,
    } satisfies PhotoDraft,
  }));
  return { chosen, tooLarge: fits.length < picked.length };
}

/** Building photos as a grid: the first is the cover, each can be removed, one tile adds more. */
export function PhotoGrid({
  photos,
  onAdd,
  onRemove,
  hint = "setup",
}: {
  photos: readonly PhotoDraft[];
  onAdd: (picked: PickedPhoto[]) => void;
  onRemove: (localId: string) => void;
  /** The listing pages explain what to photograph; the card, like the website's, gives formats. */
  hint?: "setup" | "card";
}) {
  const t = useT();
  const width = useWindowDimensions().width;
  const source = usePhotoSource({ limit: MAX_PHOTOS - photos.length, onPicked: onAdd });
  const tile = { width: width >= 640 ? "23%" : width >= 400 ? "31%" : "47%", aspectRatio: 1 } as const;
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-3">
        {photos.map((photo, index) => (
          <View key={photo.localId} style={tile} className="relative overflow-hidden rounded-card border border-line bg-surface-sunken">
            <WholePhoto src={photo.previewUrl} alt="" className="size-full" />
            {index === 0 ? (
              <View className="absolute left-1.5 top-1.5 rounded-control bg-navy-900 px-1.5 py-0.5">
                <Text className="text-[10px] font-bold uppercase tracking-wide text-white">{t("stays.property.cover")}</Text>
              </View>
            ) : null}
            {photo.uploading || photo.failed ? (
              <View className={`absolute inset-x-0 bottom-0 px-2 py-1 ${photo.failed ? "bg-danger-text" : "bg-navy-900/80"}`}>
                <Text className="text-center text-[11px] font-medium text-white">{photo.failed ? t("stays.property.failed") : t("stays.photos.uploading")}</Text>
              </View>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel={t("stays.photos.remove")} onPress={() => onRemove(photo.localId)} className="absolute right-0 top-0 size-11 items-center justify-center rounded-full bg-white/95">
              <X size={14} color={ink} />
            </Pressable>
          </View>
        ))}
        {photos.length < MAX_PHOTOS ? (
          <Pressable accessibilityRole="button" onPress={source.open} style={tile} className="items-center justify-center gap-2 rounded-card border-2 border-dashed border-line-strong bg-surface-sunken p-3">
            <Camera size={24} color={ink} />
            <Text className="text-center text-sm font-semibold text-text-secondary">{t("stays.photos.add")}</Text>
          </Pressable>
        ) : null}
      </View>
      {source.sheet}
      {source.error ? <Text accessibilityRole="alert" className="text-sm text-danger-text">{source.error}</Text> : null}
      {photos.some((photo) => photo.upright) ? (
        <View className="flex-row items-start gap-2 rounded-control border border-info-line bg-info-surface px-3 py-2">
          <Smartphone size={16} color={ink} style={{ transform: [{ rotate: "90deg" }] }} />
          <Text className="min-w-0 flex-1 text-xs font-medium text-info-text">{t("stays.photos.sidewaysTip")}</Text>
        </View>
      ) : null}
      {hint === "setup" ? (
        <>
          <Text className="text-sm text-text-secondary">{t("stays.property.photosHint")}</Text>
          <Text className="text-xs text-text-muted">{t("stays.property.photosDescription", { n: MAX_PHOTOS })}</Text>
        </>
      ) : (
        <Text className="text-xs text-text-secondary">{t("stays.card.photoFormats")}</Text>
      )}
    </View>
  );
}

type PhotoOwner = {
  id: string;
  media?: readonly { id: string; url?: string | null; display_order?: number | null }[] | null;
};

/** A saved property's photos: adding or removing one saves at once. */
export function useSavedPhotos(property: PhotoOwner) {
  const t = useT();
  const qc = useQueryClient();
  const [pending, setPending] = useState<PhotoDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const media = [...(property.media ?? [])]
    .filter((item): item is typeof item & { url: string } => Boolean(item.url))
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));

  async function add(picked: PickedPhoto[]) {
    const { chosen, tooLarge } = draftsFor(picked, MAX_PHOTOS - media.length - pending.length);
    setError(tooLarge ? t("stays.photos.tooLarge") : null);
    setPending((current) => [...current, ...chosen.map(({ draft }) => draft)]);
    let order = media.length;
    const saved: string[] = [];
    for (const { photo, draft } of chosen) {
      try {
        const uploaded = await uploadConfigurationPhoto(photo);
        await addPartnerStayPropertyMedia(property.id, { url: uploaded.url, display_order: order });
        order += 1;
        saved.push(draft.localId);
      } catch (reason) {
        setError(roomError(reason));
        setPending((current) => current.map((item) => (item.localId === draft.localId ? { ...item, uploading: false, failed: true } : item)));
      }
    }
    // Keep the previews until the saved photos are back from the server, so nothing blinks.
    await refreshRooms(qc);
    setPending((current) => current.filter((item) => !saved.includes(item.localId)));
  }

  const remove = useMutation({
    mutationFn: (mediaId: string) => deletePartnerStayPropertyMedia(property.id, mediaId),
    onSuccess: () => {
      setError(null);
      void refreshRooms(qc);
    },
    onError: (reason) => setError(roomError(reason)),
  });

  return {
    photos: [...media.map((item) => ({ localId: item.id, previewUrl: item.url, upright: false, uploading: false })), ...pending],
    busy: pending.some((photo) => photo.uploading),
    error,
    add,
    remove: (localId: string) => {
      if (pending.some((photo) => photo.localId === localId)) setPending((current) => current.filter((photo) => photo.localId !== localId));
      else remove.mutate(localId);
    },
  };
}
