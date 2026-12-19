// Ported from frontend/apps/partner/features/stays/view/plan-panel.tsx.
import { isApiRequestError } from "@vsolve/api-client";
import { Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { Pressable } from "react-native";
import { PROPERTY_LIMIT_REACHED, ROOM_LIMIT_REACHED } from "../plan-queries";

export const PLAN_TAB_HREF = "/stays?tab=plan";

export function PlanLimitLink({ error, onClose }: { error: unknown; onClose?: () => void }) {
  const router = useRouter();
  const t = useT();
  if (!isApiRequestError(error) || ![PROPERTY_LIMIT_REACHED, ROOM_LIMIT_REACHED].includes(error.code)) return null;
  return (
    <Pressable accessibilityRole="link" className="min-h-11 justify-center"
      onPress={() => {
        onClose?.();
        router.push(PLAN_TAB_HREF);
      }}>
      <Text className="font-semibold text-text-link underline">{t("stays.plans.seePlans")}</Text>
    </Pressable>
  );
}
