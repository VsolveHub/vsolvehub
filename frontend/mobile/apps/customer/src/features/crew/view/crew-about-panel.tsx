// Ported from frontend/apps/customer/features/crew/view/crew-about-panel.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

import type { RequirementService } from "@/features/requirement/adapters";

/** What the crew service includes and leaves out, from the catalogue's own policy lines. */
export function hasAboutContent(service: RequirementService): boolean {
  // Only the three kinds this panel draws. `PROCESS`, `CUSTOMER_PROVIDES` and `FAQ` rows have
  // their own sections, so a service with only those has nothing to show here.
  return service.policies.some((policy) =>
    ["INCLUDED", "EXCLUDED", "GOOD_TO_KNOW"].includes(policy.kind),
  );
}

function lines(service: RequirementService, kind: string): string[] {
  return service.policies
    .filter((policy) => policy.kind === kind)
    .sort((a, b) => a.display_order - b.display_order)
    .map((policy) => policy.text);
}

/** `success-text`, `text-muted`. */
const SUCCESS_TEXT = COLOR_TOKENS.success;
const MUTED = COLOR_TOKENS.textMuted;

function PolicyLines({
  title,
  items,
  mark,
}: {
  title: string;
  items: string[];
  mark: "check" | "cross";
}) {
  const filtered = items.filter((text) => !/(?:warranty|guarantee|workmanship)/i.test(text));
  if (filtered.length === 0) return null;
  return (
    <View>
      <Text className="text-xs font-bold uppercase tracking-[1.2px] text-text-muted">{title}</Text>
      <View className="mt-2 gap-1.5">
        {filtered.map((text) => (
          <View key={text} className="flex-row items-start gap-2.5">
            <View
              className={`mt-1 size-4 shrink-0 items-center justify-center rounded-full ${
                mark === "check" ? "bg-success-surface" : "bg-surface-sunken"
              }`}
            >
              <Svg width={10} height={10} viewBox="0 0 16 16" fill="none">
                {mark === "check" ? (
                  <Path
                    d="m3.5 8.5 3 3 6-7"
                    stroke={SUCCESS_TEXT}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : (
                  <Path d="m4.5 4.5 7 7m0-7-7 7" stroke={MUTED} strokeWidth={2.2} strokeLinecap="round" />
                )}
              </Svg>
            </View>
            <Text className="min-w-0 flex-1 text-sm leading-6 text-text-secondary">{text}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function CrewAboutPanel({ service }: { service: RequirementService }) {
  const included = lines(service, "INCLUDED");
  const excluded = lines(service, "EXCLUDED");
  const goodToKnow = lines(service, "GOOD_TO_KNOW");
  if (included.length === 0 && excluded.length === 0 && goodToKnow.length === 0) return null;

  return (
    <View className="rounded-[20px] border border-line bg-surface p-5 shadow-sm">
      {service.short_description !== "" ? (
        <Text className="mb-4 text-sm leading-6 text-text-secondary">{service.short_description}</Text>
      ) : null}
      <View className="gap-5">
        <PolicyLines title="What's included" items={included} mark="check" />
        <PolicyLines title="What's not included" items={excluded} mark="cross" />
      </View>
      {goodToKnow.length > 0 ? (
        <Text className="mt-4 border-t border-line/70 pt-3 text-sm leading-6 text-text-secondary">
          {goodToKnow.join(" ")}
        </Text>
      ) : null}
    </View>
  );
}
