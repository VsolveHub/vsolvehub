// Ported from frontend/apps/customer/features/catalog/components/cancellation-terms.tsx
import { webBaseUrl } from "@vsolve/mobile-core";
import { Skeleton, Text, formatMoney } from "@vsolve/mobile-ui";
import * as WebBrowser from "expo-web-browser";
import { Pressable, View } from "react-native";

import type { PublishedCancellationPolicy } from "@/features/legal/queries";

import { SECTION_HEADING_CLASS } from "./icon-tile-grid";

/** The full policy lives on the website (`/refund-policy`), as the account screen opens it. */
function openFullPolicy() {
  void WebBrowser.openBrowserAsync(`${webBaseUrl()}/refund-policy`);
}

/**
 * The cancellation ladder, one row per band, exactly as the server publishes it.
 *
 * The same policy checkout charges from, so the sheet can never quote a fee the checkout no longer
 * takes. While it loads the rows are skeletons; when it fails or there is no policy the whole
 * section is hidden. It never falls back to a remembered fee.
 */
export function CancellationTerms({
  policy,
  isLoading = false,
  className,
}: {
  policy: PublishedCancellationPolicy | null | undefined;
  isLoading?: boolean;
  className?: string;
}) {
  const heading = (
    <Text accessibilityRole="header" className={SECTION_HEADING_CLASS}>
      Cancellation policy
    </Text>
  );

  if (isLoading && !policy) {
    return (
      <View className={className} accessibilityState={{ busy: true }}>
        {heading}
        <View className="mt-3 gap-2" testID="cancellation-terms-loading">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-9 rounded-lg" />
          ))}
        </View>
      </View>
    );
  }

  if (!policy || policy.bands.length === 0) return null;

  return (
    <View className={className}>
      {heading}
      <View className="mt-3 overflow-hidden rounded-xl border border-line/70 bg-white">
        {policy.bands.map((band, index) => (
          // Each row draws its own divider: `divide-y` does nothing on a phone.
          <View
            key={band.code}
            testID="cancellation-band"
            className={index === 0 ? "flex-row items-center" : "flex-row items-center border-t border-line/60"}
          >
            <Text className="flex-1 px-3 py-2.5 text-[13px] leading-snug text-text">{band.condition_text}</Text>
            <Text className="px-3 py-2.5 text-right text-[13px] font-bold tabular-nums text-navy-900">
              {band.fee.amount_paise === 0 ? "Free" : formatMoney(band.fee.amount_paise)}
            </Text>
          </View>
        ))}
      </View>
      <Text className="mt-2 text-[12px] leading-relaxed text-text-secondary">
        Reschedule free up to {policy.reschedule_free_notice_hours} hrs before.
      </Text>
      <Pressable accessibilityRole="link" onPress={openFullPolicy} className="mt-1 self-start">
        <Text className="text-[12px] font-bold text-action">Full cancellation policy →</Text>
      </Pressable>
    </View>
  );
}
