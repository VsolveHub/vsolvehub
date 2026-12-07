
// Ported from frontend/apps/partner/features/stays/view/room-photos.tsx
import { useT, Text } from "@vsolve/mobile-ui";
import { useQueryClient } from "@tanstack/react-query";
import { roomError as friendlyErrorMessage , ErrorNote, ink } from "./room-management-ui";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Camera, X } from "lucide-react-native";
import { addPartnerStayUnitMedia, deletePartnerStayUnitMedia } from "../queries";
import { refreshRooms, uploadConfigurationPhoto, type StayUnit } from "../room-management-queries";

export function RoomPhotos({ unit, urls, onChange, onBusyChange }: { unit?: StayUnit; urls: string[]; onChange: (urls: string[]) => void; onBusyChange: (busy: boolean) => void }) {
  const t = useT();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const photos = unit ? (unit.media ?? []).map(m => ({ id: m.id, url: m.url })) : urls.map((url, i) => ({ id: String(i), url }));
  async function pick() {
    setError(""); setBusy(true); onBusyChange(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, quality: 0.8 });
      if (result.canceled) return;
      const next = [...urls];
      for (const asset of result.assets) {
        if (asset.fileSize && asset.fileSize > 10 * 1024 * 1024) throw new Error("JPG, PNG or WebP, up to 10 MB each.");
        const uploaded = await uploadConfigurationPhoto(asset);
        if (unit) { await addPartnerStayUnitMedia(unit.id, uploaded.url); await refreshRooms(client); }
        else { next.push(uploaded.url); onChange([...next]); }
      }
    } catch (reason) { setError(friendlyErrorMessage(reason)); }
    finally { setBusy(false); onBusyChange(false); }
  }
  async function remove(id: string, index: number) {
    setError(""); setBusy(true); onBusyChange(true);
    try { if (unit) { await deletePartnerStayUnitMedia(unit.id, id); await refreshRooms(client); } else onChange(urls.filter((_, i) => i !== index)); }
    catch (reason) { setError(friendlyErrorMessage(reason)); }
    finally { setBusy(false); onBusyChange(false); }
  }
  return <View className="gap-1.5"><Text className="text-sm font-semibold text-navy-900">{t("stays.rooms.roomPhotos48")}</Text>{!!photos.length && <View className="mb-3 flex-row flex-wrap gap-3">{photos.map((p, i) => <View key={p.id} className="relative overflow-hidden rounded-control border border-line bg-surface-sunken" style={{ width: "47%", aspectRatio: 4 / 3 }}><Image source={{ uri: p.url }} style={{ width: "100%", height: "100%" }} contentFit="cover" accessibilityLabel={`Room photo ${i + 1}`} /><Pressable accessibilityRole="button" disabled={busy} accessibilityLabel={`Remove room photo ${i + 1}`} className="absolute right-1 top-1 size-6 items-center justify-center rounded-full border border-line bg-surface" onPress={() => void remove(p.id, i)}><X size={14} color={ink} /></Pressable></View>)}</View>}<Pressable accessibilityRole="button" accessibilityLabel={t("stays.rooms.addPhoto50")} accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void pick()} className="min-h-32 w-full items-center justify-center gap-2 rounded-control border border-dashed border-line-strong bg-canvas p-5"><Camera size={20} color={ink} /><Text className="text-sm font-semibold text-text-secondary">{busy ? "Uploading…" : t("stays.rooms.addPhoto50")}</Text><Text className="text-xs text-text-muted">{t("stays.rooms.jpgPngOrWebpUpTo10MbEach51")}</Text></Pressable><Text className="text-xs text-text-secondary">{t("stays.rooms.showTheBedTheBathroomAndTheViewGuestsSearchByRoomAndARoomTypeWithoutAPhotoIsNotShownToThem52")}</Text><ErrorNote message={error} /></View>;
}

