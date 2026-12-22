import type { Schemas } from "@vsolve/api-client";
import { Sheet, Text, formatMoney } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { VEHICLES } from "../vehicles";
import { guidelineLimits } from "./model";

/**
 * The preview's "Package guidelines": each parcel vehicle's limits, the value cap and the
 * prohibited items, all as the server lists them for this pickup (docs/rides-v3/DECISIONS.md V5).
 */
export function GuidelinesSheet({
  open,
  onOpenChange,
  availability,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  availability: Schemas["Availability"] | undefined;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Package guidelines">
      {availability && availability.parcel.length > 0 ? (
        <View className="gap-2 py-2">
          {guidelineLimits(availability.parcel, (type) => VEHICLES[type as keyof typeof VEHICLES]?.name ?? type).map(
            (line) => (
              <Text key={line} className="text-base text-text">
                {line}
              </Text>
            ),
          )}
          <Text className="text-base text-text">{`${formatMoney(availability.parcel_rules.value_cap_paise)} or less in value`}</Text>
          <Text className="text-base text-text">Securely sealed and ready for pickup</Text>
          <Text className="pt-2 text-base font-bold text-text">Prohibited items</Text>
          {availability.parcel_rules.prohibited_items.map((item) => (
            <Text key={item} className="text-base text-text">
              {`• ${item}`}
            </Text>
          ))}
        </View>
      ) : (
        <Text className="py-2 text-base text-text-muted">
          The guidelines depend on where it is picked up. Choose your pickup to see them.
        </Text>
      )}
    </Sheet>
  );
}
