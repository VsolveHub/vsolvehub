// Ported from frontend/apps/partner/features/stays/view/configuration-start-dialog.tsx
import { Dialog, Text, useT } from "@vsolve/mobile-ui";
import { ArrowLeft, ChevronRight, Copy, Plus } from "lucide-react-native";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { formatPaise, unitPrices } from "../model";
import type { StayProperty, StayUnit } from "../room-management-queries";
import { configName, configurationFacilities } from "./room-management-model";
import { ink } from "./room-management-ui";

const card = "min-h-touch flex-row items-center gap-4 rounded-card border border-line bg-surface p-4 active:border-selected active:bg-selected-surface";

function Tile({ children }: { children: React.ReactNode }) {
  return <View className="size-11 items-center justify-center rounded-control bg-selected-surface">{children}</View>;
}

/**
 * The first question when creating a configuration: copy an existing one, or start empty.
 * A popup over the rooms screen, not a screen of its own.
 */
export function ConfigurationStartDialog({ open, property, rootName, options, onChoose, onClose }: { open: boolean; property: StayProperty; rootName: string; options: StayUnit[]; onChoose: (copyFrom?: string) => void; onClose: () => void }) {
  const t = useT();
  const [picking, setPicking] = useState(false);
  const close = () => { setPicking(false); onClose(); };

  return <Dialog open={open} onOpenChange={(next) => !next && close()} title={picking ? t("stays.copy.use") : t("stays.copy.create")} description={picking ? t("stays.copy.pick") : rootName} className="max-w-md">
    {picking ? <View className="gap-3">
      <Pressable accessibilityRole="button" accessibilityLabel={t("stays.setup.back")} onPress={() => setPicking(false)} className="min-h-touch flex-row items-center gap-2 self-start">
        <ArrowLeft size={16} color={ink} /><Text className="text-sm font-semibold text-text-link">{t("stays.setup.back")}</Text>
      </Pressable>
      <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}><View className="gap-2.5">{options.map((unit) => {
        const cover = unit.looks?.[0]?.media?.[0]?.url ?? unit.media?.[0]?.url;
        const facilities = configurationFacilities(unit).join(" · ");
        return <Pressable key={unit.id} accessibilityRole="button" accessibilityLabel={configName(unit)} onPress={() => { setPicking(false); onChoose(unit.id); }} className={card}>
          {cover ? <Image source={{ uri: cover }} style={{ width: 56, height: 56, borderRadius: 8 }} contentFit="cover" /> : <Tile><Copy size={20} color={ink} /></Tile>}
          <View className="min-w-0 flex-1 gap-1">
            <Text className="text-sm font-semibold text-navy-900">{configName(unit)}</Text>
            <Text className="text-sm text-text-secondary">{unitPrices(unit, property.price_period).map((p) => `${formatPaise(p.amount_paise)} ${t(`stays.price.per.${p.period}`)}`).join(" · ")}</Text>
            {facilities ? <Text className="text-xs leading-relaxed text-text-muted">{facilities}</Text> : null}
          </View>
          <ChevronRight size={16} color={ink} />
        </Pressable>;
      })}</View></ScrollView>
    </View> : <View className="gap-3">
      <Pressable accessibilityRole="button" accessibilityLabel={t("stays.copy.use")} accessibilityState={{ disabled: !options.length }} disabled={!options.length} onPress={() => setPicking(true)} className={`${card} ${options.length ? "" : "opacity-60"}`}>
        <Tile><Copy size={20} color={ink} /></Tile>
        <View className="min-w-0 flex-1"><Text className="text-sm font-semibold text-navy-900">{t("stays.copy.use")}</Text><Text className="mt-1 text-sm leading-relaxed text-text-secondary">{t("stays.copy.useHint")}</Text></View>
        <ChevronRight size={16} color={ink} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t("stays.copy.fresh")} onPress={() => { setPicking(false); onChoose(); }} className={card}>
        <Tile><Plus size={20} color={ink} /></Tile>
        <View className="min-w-0 flex-1"><Text className="text-sm font-semibold text-navy-900">{t("stays.copy.fresh")}</Text><Text className="mt-1 text-sm leading-relaxed text-text-secondary">{t("stays.copy.freshHint")}</Text></View>
        <ChevronRight size={16} color={ink} />
      </Pressable>
    </View>}
  </Dialog>;
}
