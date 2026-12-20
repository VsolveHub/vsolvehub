// Ported from frontend/apps/customer/features/catalog/components/service-faq-section.tsx (ServiceFaqPreview)
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import type { ServiceFaq } from "@/features/catalog/service-faqs";

import { SECTION_HEADING_CLASS } from "./icon-tile-grid";

/** How many questions the service sheet shows before "See all questions". */
export const SHEET_FAQ_COUNT = 3;

/**
 * The sheet's short version: the first three questions, all collapsed, then a link to the full
 * list on the service page.
 */
export function ServiceFaqPreview({ faqs, onSeeAll }: { faqs: ServiceFaq[]; onSeeAll: () => void }) {
  const [open, setOpen] = useState<Record<number, boolean>>({});
  if (faqs.length === 0) return null;
  const shown = faqs.slice(0, SHEET_FAQ_COUNT);

  return (
    <View>
      <Text accessibilityRole="header" className={SECTION_HEADING_CLASS}>
        Common questions
      </Text>
      <View className="mt-2 border-y border-line/60">
        {shown.map((faq, index) => {
          const isOpen = Boolean(open[index]);
          return (
            // Each row draws its own divider: `divide-y` does nothing on a phone.
            <View key={faq.question} className={index === 0 ? "" : "border-t border-line/60"}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                onPress={() => setOpen((previous) => ({ ...previous, [index]: !previous[index] }))}
                className="flex-row items-center justify-between gap-3 py-2.5"
              >
                <Text className="flex-1 text-[13px] font-semibold text-navy-900">{faq.question}</Text>
                <Svg
                  viewBox="0 0 20 20"
                  width={16}
                  height={16}
                  fill={COLOR_TOKENS.textMuted}
                  style={{ transform: [{ rotate: isOpen ? "180deg" : "0deg" }] }}
                >
                  <Path
                    fillRule="evenodd"
                    d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                    clipRule="evenodd"
                  />
                </Svg>
              </Pressable>
              {isOpen ? (
                <Text className="pb-3 pr-6 text-[12px] leading-relaxed text-text-secondary">{faq.answer}</Text>
              ) : null}
            </View>
          );
        })}
      </View>
      <Pressable accessibilityRole="link" onPress={onSeeAll} className="mt-2 self-start">
        <Text className="text-[12px] font-bold text-action">See all questions →</Text>
      </Pressable>
    </View>
  );
}
