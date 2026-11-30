// Ported from frontend/apps/customer/features/project-request/view/parts/step-meter.tsx
import { View } from "react-native";

/** Where the customer is in the brief: one navy bar per step reached, warm for the rest. */
export interface StepMeterProps {
  /** 1-based. */
  step: number;
  total: number;
}

export function StepMeter({ step, total }: StepMeterProps) {
  return (
    <View
      accessible
      accessibilityRole="image"
      // One sentence rather than one announcement per bar.
      accessibilityLabel={`Step ${step} of ${total}`}
      className="flex-row gap-[5px] px-3 pb-[11px]"
    >
      {Array.from({ length: total }, (_, index) => (
        <View
          key={index}
          className={`h-1 flex-1 rounded-full ${
            index < step ? "bg-action-secondary" : "bg-warm-300"
          }`}
        />
      ))}
    </View>
  );
}
