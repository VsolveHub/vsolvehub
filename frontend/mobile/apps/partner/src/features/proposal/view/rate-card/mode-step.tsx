// Ported from frontend/apps/partner/features/proposal/view/rate-card-estimate-composer.tsx (ModeStep)
import { COLOR_TOKENS, Text, cn, useT } from "@vsolve/mobile-ui";
import { PackageCheck, Users, Zap } from "lucide-react-native";
import { Pressable, View } from "react-native";

import type { EstimateMode } from "@/features/proposal/model/commercial-estimate-draft";

/** Step 1 title key, used as the group's accessibility label (same key as the website). */
const MODE_STEP_TITLE_KEY = "proposal.ratecard.step.mode";

export function ModeStep({
  value,
  partnerTurnkey,
  onChange,
}: {
  value: EstimateMode | null;
  partnerTurnkey: boolean;
  onChange: (mode: EstimateMode) => void;
}) {
  const t = useT();
  const options = [
    {
      mode: "ITEM_WISE",
      label: "proposal.ratecard.mode.itemWise",
      detail: partnerTurnkey
        ? "proposal.ratecard.mode.itemWiseTurnkey"
        : "proposal.ratecard.mode.itemWiseDetail",
      Icon: Zap,
    },
    {
      mode: "LABOUR_WISE",
      label: "proposal.ratecard.mode.labourWise",
      detail: partnerTurnkey
        ? "proposal.ratecard.mode.labourWiseTurnkey"
        : "proposal.ratecard.mode.labourWiseDetail",
      Icon: Users,
    },
  ] as const;

  return (
    <View className="gap-3">
      {partnerTurnkey ? (
        <View className="flex-row gap-3 rounded-card border border-success-line bg-success-surface p-3">
          <View className="mt-0.5">
            <PackageCheck size={20} color={COLOR_TOKENS.successText} />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-bold text-success-text">
              {t("proposal.ratecard.mode.turnkeyTitle")}
            </Text>
            <Text className="mt-0.5 text-xs leading-5 text-success-text">
              {t("proposal.ratecard.mode.turnkeyMessage")}
            </Text>
          </View>
        </View>
      ) : null}
      {/* Two big tiles side by side at 360px; each wraps its own words. */}
      <View accessibilityRole="radiogroup" accessibilityLabel={t(MODE_STEP_TITLE_KEY)} className="flex-row gap-3">
        {options.map(({ mode, label, detail, Icon }) => {
          const selected = value === mode;
          return (
            <Pressable
              key={mode}
              accessibilityRole="radio"
              accessibilityLabel={t(label)}
              accessibilityState={{ checked: selected }}
              onPress={() => onChange(mode)}
              className={cn(
                "min-h-32 flex-1 items-center justify-center gap-2 rounded-card border p-3",
                selected ? "border-2 border-action bg-action-surface" : "border-line bg-surface active:bg-surface-hover",
              )}
            >
              <Icon size={32} color={selected ? COLOR_TOKENS.actionActive : COLOR_TOKENS.actionSecondary} />
              <Text className="text-center text-base font-extrabold text-text">{t(label)}</Text>
              <Text className="text-center text-xs leading-4 text-text-muted">{t(detail)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
