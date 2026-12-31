// Ported from frontend/apps/customer/features/quotes/view/price-lines.tsx
import { Text } from "@vsolve/mobile-ui";
import { View } from "react-native";

export interface PriceLineView {
  title: string;
  note: string | null;
  amountLabel: string;
  amountPaise: number | null;
}

export function PriceLines({ lines }: { lines: readonly PriceLineView[] }) {
  return (
    <View>
      {lines.map((line, index) => (
        <View key={`${line.title}-${index}`} className="flex-row flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line py-3">
          <View className="max-w-full grow basis-36">
            <Text className="text-sm text-text">{line.title}</Text>
            {line.note ? <Text className="mt-1 text-xs text-text-secondary">{line.note}</Text> : null}
          </View>
          <Text className="max-w-full text-base font-medium tabular-nums text-text">{line.amountLabel}</Text>
        </View>
      ))}
    </View>
  );
}
