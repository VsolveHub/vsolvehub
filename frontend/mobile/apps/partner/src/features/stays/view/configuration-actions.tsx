import { Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Copy, MoreHorizontal, Pencil, Plus } from "lucide-react-native";
import { useRef, useState, type ComponentRef } from "react";
import { Modal, Pressable, View, useWindowDimensions } from "react-native";

import { roomsPath, type StayUnit } from "../room-management-queries";
import { configName } from "./room-management-model";
import { ink } from "./room-management-ui";

export function ConfigurationActions({ propertyId, unit, onAddRooms }: { propertyId: string; unit: StayUnit; onAddRooms?: () => void }) {
  const t = useT();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const trigger = useRef<ComponentRef<typeof Pressable>>(null);
  const [anchor, setAnchor] = useState<{right: number; top: number} | null>(null);
  const close = () => setAnchor(null);
  const open = (query: string) => {
    close();
    router.push(`${roomsPath(propertyId)}/new?${query}`);
  };
  return <>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={t("stays.copy.actions", { name: configName(unit) })}
      accessibilityState={{ expanded: !!anchor }} className="-m-2 size-11 items-center justify-center rounded-control active:bg-selected-surface"
      onPress={() => trigger.current?.measureInWindow((x, y, w, h) => setAnchor({
        right: Math.max(12, width - x - w), top: y + h + (onAddRooms ? 204 : 156) < height ? y + h + 4 : Math.max(12, y - (onAddRooms ? 188 : 140)),
      }))}>
      <MoreHorizontal size={16} color={ink} />
    </Pressable>
    <Modal visible={!!anchor} transparent onRequestClose={close} animationType="fade">
      <Pressable accessibilityRole="button" accessibilityLabel={t("stays.rooms.cancel2")} className="absolute inset-0" onPress={close} />
      <View style={{ ...anchor, width: Math.min(252, width - 24) }} className="absolute rounded-card border border-line bg-surface p-1.5 shadow-lg">
        {onAddRooms ? (
          <Pressable accessibilityRole="button" className="min-h-11 flex-row items-center gap-3 rounded-control px-3 py-2 active:bg-selected-surface" onPress={() => { close(); onAddRooms(); }}>
            <Plus size={16} color={ink} /><Text className="flex-1 text-sm font-semibold text-navy-900">{t("stays.setup.rooms.addRooms")}</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" className="min-h-11 flex-row items-center gap-3 rounded-control px-3 py-2 active:bg-selected-surface" onPress={() => open(`edit=${unit.id}`)}>
          <Pencil size={16} color={ink} /><Text className="flex-1 text-sm font-semibold text-navy-900">{t("stays.copy.edit")}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" className="min-h-11 flex-row items-center gap-3 rounded-control px-3 py-2 active:bg-selected-surface" onPress={() => open(`roomType=${unit.room_type || unit.id}&copyFrom=${unit.id}`)}>
          <Copy size={16} color={ink} /><Text className="flex-1 text-sm font-semibold text-navy-900">{t("stays.copy.duplicate")}</Text>
        </Pressable>
      </View>
    </Modal>
  </>;
}
