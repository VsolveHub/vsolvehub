// Ported from frontend/apps/customer/features/quotes/view/material-list-rows.tsx
import { cn, Text } from "@vsolve/mobile-ui";
import { View } from "react-native";

import type { QuoteMaterialListRowView } from "../adapters";

export function MaterialListRows({
  rows,
  className,
}: {
  rows: readonly QuoteMaterialListRowView[];
  className?: string;
}) {
  return (
    <View className={cn("flex-col", className)}>
      {rows.map((row, index) => (
        <View
          key={`${row.title}-${index}`}
          className="flex-row flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-line py-2"
        >
          <View className="min-w-0 max-w-full grow basis-36">
            <Text className="text-sm font-medium leading-5 text-text">{row.title}</Text>
            {row.spec !== null ? <Text className="text-xs leading-4 text-text-muted">{row.spec}</Text> : null}
            {row.note !== null ? (
              <Text className="mt-0.5 text-xs leading-4 text-text-muted">{row.note}</Text>
            ) : null}
          </View>
          <Text className="max-w-full text-sm font-semibold text-text">{row.quantityLabel}</Text>
        </View>
      ))}
    </View>
  );
}
