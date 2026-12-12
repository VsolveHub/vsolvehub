// Ported from frontend/apps/partner/features/work-picker/view/work-kind-tag.tsx
import { COLOR_TOKENS, Text, cn, useT } from "@vsolve/mobile-ui";
import type { WorkKind } from "@vsolve/query/native";
import { ClipboardList, IndianRupee, Users } from "lucide-react-native";
import { View } from "react-native";

const ICONS = {
  FIXED_PRICE: IndianRupee,
  TEAM_WORK: Users,
  VISIT_AND_QUOTE: ClipboardList,
} as const;

const TONES: Record<WorkKind, { box: string; text: string; icon: string }> = {
  FIXED_PRICE: {
    box: "bg-success-surface border-success-line",
    text: "text-success-text",
    icon: COLOR_TOKENS.successText,
  },
  TEAM_WORK: { box: "bg-info-surface border-info-line", text: "text-info-text", icon: COLOR_TOKENS.infoText },
  VISIT_AND_QUOTE: {
    box: "bg-signal-50 border-signal-200",
    text: "text-signal-700",
    icon: COLOR_TOKENS.actionStrong,
  },
};

/** How the work comes in, as a small tag with its own icon, so it is never colour alone. */
export function WorkKindTag({ kind, className }: { kind: WorkKind; className?: string }) {
  const t = useT();
  const Icon = ICONS[kind];
  const tone = TONES[kind];
  return (
    <View
      className={cn(
        "flex-row items-center gap-1 self-start rounded-full border px-2 py-0.5",
        tone.box,
        className,
      )}
    >
      <Icon size={12} color={tone.icon} />
      <Text className={cn("shrink text-xs font-semibold", tone.text)}>{t(`work.kind.${kind}`)}</Text>
    </View>
  );
}

/** The three kinds with one line each: shown once, above the tiles, so every tag is explained. */
export function WorkKindLegend({ kinds }: { kinds: readonly WorkKind[] }) {
  const t = useT();
  return (
    <View className="gap-1.5">
      {kinds.map((kind) => (
        <View key={kind} className="gap-1 rounded-control border border-line bg-surface p-2.5">
          <WorkKindTag kind={kind} />
          <Text className="text-xs leading-5 text-text-secondary">{t(`work.kind.${kind}.help`)}</Text>
        </View>
      ))}
    </View>
  );
}
