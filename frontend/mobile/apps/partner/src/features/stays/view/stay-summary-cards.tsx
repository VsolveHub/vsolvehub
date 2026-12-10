// Ported from frontend/apps/partner/features/stays/view/stay-summary-cards.tsx
import { useQuery } from "@tanstack/react-query";
import { COLOR_TOKENS, Text, cn, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { BedDouble, Building2, CalendarClock, CheckCircle2, Star } from "lucide-react-native";
import { Pressable, View, useWindowDimensions } from "react-native";

import { fetchPartnerStaySummary } from "../queries";
import { Card } from "./stays-controls";

/** The owner's overview in one short strip: four numbers side by side even on a phone, then
 * what needs an answer. */
export function StaySummaryCards() {
  const t = useT();
  const router = useRouter();
  const wide = useWindowDimensions().width >= 640;
  const summary = useQuery({ queryKey: ["partner-stays", "summary"], queryFn: fetchPartnerStaySummary });
  const data = summary.data;
  if (!data) return null;

  const rating = data.average_rating != null ? ` · ★ ${data.average_rating}` : "";
  const items = [
    { label: t("stays.summary.properties"), value: data.total_properties, Icon: Building2 },
    { label: t("stays.summary.totalRooms"), value: data.total_rooms, Icon: BedDouble },
    { label: t("stays.summary.available"), value: data.available_rooms, Icon: CheckCircle2 },
    { label: t("stays.summary.reviews"), value: `${data.review_count}${rating}`, Icon: Star },
  ];
  return (
    <View accessibilityLabel={t("stays.summary.ariaLabel")} className="gap-3">
      <Card padding="none">
        <View className="flex-row">
          {items.map(({ label, value, Icon }, index) => (
            <View
              key={label}
              className={cn(
                "flex-1 items-center justify-center gap-0.5 px-1 py-3",
                wide && "flex-row gap-3 py-4",
                index > 0 && "border-l border-line",
              )}
            >
              {wide ? <Icon size={20} color={COLOR_TOKENS.textLink} /> : null}
              <View className={wide ? "items-start" : "items-center"}>
                <Text className="text-lg font-extrabold text-navy-900">{value}</Text>
                <Text className={cn("text-[11px] text-text-secondary", !wide && "text-center")}>{label}</Text>
              </View>
            </View>
          ))}
        </View>
      </Card>
      {data.new_enquiries > 0 || data.pending_visits > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {data.new_enquiries > 0 ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push("/stays/enquiries")}
              className="self-start rounded-full bg-action px-4 py-2 shadow-sm"
            >
              <Text className="text-sm font-bold text-action-text">
                {t("stays.summary.newEnquiries", { count: data.new_enquiries })}
              </Text>
            </Pressable>
          ) : null}
          {data.pending_visits > 0 ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push("/stays/visits")}
              className="flex-row items-center gap-2 self-start rounded-full border border-action bg-surface px-4 py-2"
            >
              <CalendarClock size={16} color={COLOR_TOKENS.action} />
              <Text className="text-sm font-bold text-action">
                {t("stays.summary.pendingVisits", { count: data.pending_visits })}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
