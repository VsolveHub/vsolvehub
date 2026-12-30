import type { LucideIcon } from "lucide-react-native";

import { BookingTabs } from "@/features/pickup-drop";

/**
 * Two or three choices side by side, one selected: "I'm sending | I'm receiving", "Sender |
 * Receiver". An option may carry the preview's icon before its words.
 */
export function Toggle<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: LucideIcon }[];
  onChange: (value: T) => void;
}) {
  return <BookingTabs<T> label={label} chosen={value} options={options} onChoose={onChange} />;
}
