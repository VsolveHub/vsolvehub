import { Card } from "./stays-controls";
// Ported from frontend/apps/partner/features/stays/view/stay-summary-cards.tsx
import { useQuery } from "@tanstack/react-query";
import { COLOR_TOKENS, Text, useT } from "@vsolve/mobile-ui";
import { BedDouble, Building2, CalendarClock, CheckCircle2, Lock, Star } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { fetchPartnerStaySummary } from "../queries";

export function StaySummaryCards({ onSelectTab }: { onSelectTab?: (tab: "enquiries" | "visits" | "bookings") => void }) {
  const t = useT();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(0);
  const summary = useQuery({ queryKey: ["partner-stays", "summary"], queryFn: fetchPartnerStaySummary });
  const data = summary.data;
  if (!data) return null;
  const columns = width >= 1024 ? 5 : width >= 640 ? 3 : 2;
  const cardWidth = ((containerWidth || Math.min(width, 1024) - 32) - (columns - 1) * 12) / columns;
  const items = [
    { label: t("stays.summary.properties"), value: data.total_properties, Icon: Building2 },
    { label: t("stays.summary.totalRooms"), value: data.total_rooms, Icon: BedDouble },
    { label: t("stays.summary.available"), value: data.available_rooms, Icon: CheckCircle2 },
    { label: t("stays.summary.booked"), value: data.booked_rooms, Icon: Lock },
    { label: t("stays.summary.reviews"), value: `${data.review_count}${data.average_rating != null ? ` · ★ ${data.average_rating}` : ""}`, Icon: Star },
  ];
  return <View className="gap-3"><View onLayout={event => setContainerWidth(event.nativeEvent.layout.width)} className="flex-row flex-wrap" style={{ gap: 12 }}>{items.map(({ label, value, Icon }) => <Card key={label} padding="lg" style={{ width: cardWidth }} className="justify-between shadow-sm"><View className="flex-row items-center justify-between gap-3"><View accessibilityLabel={label} className="min-w-0 flex-1 flex-row flex-wrap gap-x-1">{label.split(" ").map((word, index) => <Text key={index} className="shrink-0 text-xs font-bold uppercase tracking-wider text-text-muted">{word}</Text>)}</View><View className="size-9 shrink-0 items-center justify-center rounded-control bg-navy-50"><Icon size={16} color={COLOR_TOKENS.textLink} /></View></View><Text className="mt-3 text-2xl font-extrabold tracking-tight text-text">{value}</Text></Card>)}</View><View className="flex-row flex-wrap gap-2">{data.new_enquiries > 0 && <Pressable accessibilityRole="link" onPress={() => onSelectTab ? onSelectTab("enquiries") : router.push("/stays/enquiries")} className="self-start rounded-full bg-action px-4 py-2 shadow-sm"><Text className="text-sm font-bold text-action-text">{t("stays.summary.newEnquiries", { count: data.new_enquiries })}</Text></Pressable>}{data.pending_visits > 0 && <Pressable accessibilityRole="link" onPress={() => onSelectTab ? onSelectTab("visits") : router.push("/stays/visits")} className="flex-row items-center gap-2 self-start rounded-full border border-action bg-surface px-4 py-2"><CalendarClock size={16} color={COLOR_TOKENS.action} /><Text className="text-sm font-bold text-action">{t("stays.summary.pendingVisits", { count: data.pending_visits })}</Text></Pressable>}</View></View>;
}
