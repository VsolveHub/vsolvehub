// C7: the time and km used against the package, and what comes after it. The server counts both.
import { Text, formatMoney } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { durationText } from "./rental";

export interface RentalUse {
  hours: number;
  included_km: number;
  used_minutes: number;
  used_km: number;
  extra_km_paise: number;
  extra_minute_paise: number;
}

function Bar({ label, value, share }: { label: string; value: string; share: number }) {
  const percent = Math.min(100, Math.max(0, Math.round(share * 100)));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${label}, ${value}`}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      className="gap-1.5"
    >
      <View className="flex-row items-baseline justify-between gap-2">
        <Text className="text-sm font-semibold text-text-muted">{label}</Text>
        <Text className="text-sm font-bold text-text">{value}</Text>
      </View>
      <View className="h-2 overflow-hidden rounded-full bg-line">
        <View className="h-full rounded-full bg-action" style={{ width: `${percent}%` }} />
      </View>
    </View>
  );
}

export function RentalMeter({ usage }: { usage: RentalUse }) {
  return (
    <View className="mt-1.5 gap-2.5 rounded-2xl bg-surface-sunken p-3">
      <Bar
        label="Time"
        value={`${durationText(usage.used_minutes)} of ${usage.hours} h`}
        share={usage.used_minutes / (usage.hours * 60)}
      />
      <Bar
        label="Distance"
        value={`${usage.used_km} of ${usage.included_km} km`}
        share={usage.used_km / usage.included_km}
      />
      <Text className="text-xs text-text-muted">
        {`After the package: ${formatMoney(usage.extra_km_paise)}/km, ${formatMoney(usage.extra_minute_paise)}/min`}
      </Text>
    </View>
  );
}
