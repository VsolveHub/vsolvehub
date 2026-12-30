import type { Schemas } from "@vsolve/api-client";
import { Button, COLOR_TOKENS, Text, cn, formatMoney } from "@vsolve/mobile-ui";
import { ChevronDown, ChevronUp } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { BottomSheet, MainButton } from "@/features/pickup-drop";

import { VEHICLES } from "../vehicles";
import { guidelineRows } from "./model";

/**
 * The preview's "Package guidelines": each parcel vehicle's limits, the value cap and the
 * prohibited items, all as the server lists them for this pickup (docs/rides-v3/DECISIONS.md V5).
 * The prohibited list opens on a tap, as in the preview, and **Got it** closes the sheet.
 */
export function GuidelinesSheet({
  open,
  onOpenChange,
  availability,
  loading = false,
  error = null,
  onRetry,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  availability: Schemas["Availability"] | undefined;
  /** The guidelines are on their way from the server. */
  loading?: boolean;
  /** Why they could not be loaded, in the app's words; with `onRetry`, the sheet offers Try again. */
  error?: string | null;
  onRetry?: () => void;
}) {
  const [listOpen, setListOpen] = useState(false);
  const ready = availability !== undefined;

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Package guidelines"
      footer={
        <MainButton onPress={() => onOpenChange(false)}>
          Got it
        </MainButton>
      }
    >
      {ready ? (
        <View className="gap-3 py-2">
          {availability.parcel.length > 0 ? (
            <View className="rounded-2xl border border-line bg-surface px-4">
              {guidelineRows(availability.parcel, (type) => VEHICLES[type as keyof typeof VEHICLES]?.name ?? type).map(
                (row, index) => (
                  <View
                    key={row.vehicle}
                    className={cn("flex-row items-center justify-between gap-3 py-3", index > 0 && "border-t border-line")}
                  >
                    <Text className="text-base text-text">{row.vehicle}</Text>
                    <Text className="flex-shrink text-right text-base font-bold text-text">{row.limits}</Text>
                  </View>
                ),
              )}
            </View>
          ) : (
            <View className="rounded-2xl bg-surface-sunken px-4 py-3">
              <Text className="text-sm text-text-secondary">No parcel vehicles are available at this pickup.</Text>
            </View>
          )}
          <Text className="text-base text-text">
            {`Seal the package securely and have it ready at pickup. Its value must be ${formatMoney(availability.parcel_rules.value_cap_paise)} or less.`}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: listOpen }}
            onPress={() => setListOpen((value) => !value)}
            className="min-h-touch flex-row items-center justify-between gap-3 active:opacity-70"
          >
            <Text className="text-base font-bold text-text">Prohibited items</Text>
            {listOpen ? (
              <ChevronUp size={20} color={COLOR_TOKENS.textMuted} />
            ) : (
              <ChevronDown size={20} color={COLOR_TOKENS.textMuted} />
            )}
          </Pressable>
          {listOpen ? (
            <View className="gap-1.5 pb-1">
              {availability.parcel_rules.prohibited_items.map((item) => (
                <Text key={item} className="text-base text-text">
                  {`• ${item}`}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : error ? (
        <View className="items-center gap-3 py-4">
          <Text className="text-center text-base font-bold text-text">Package rules unavailable</Text>
          <Text className="text-center text-sm text-text-muted">{error}</Text>
          {onRetry ? (
            <Button variant="outline" onPress={onRetry}>
              Try again
            </Button>
          ) : null}
        </View>
      ) : loading ? (
        <View className="items-center gap-2 py-4">
          <ActivityIndicator color={COLOR_TOKENS.action} />
          <Text className="text-sm text-text-muted">Loading package guidelines…</Text>
        </View>
      ) : (
        <Text className="py-2 text-base text-text-muted">
          The guidelines depend on where it is picked up. Choose your pickup to see them.
        </Text>
      )}
    </BottomSheet>
  );
}
