import { useMutation, useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, Badge, Button, Text } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { CalendarClock } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { getVisitStatusBadge, visitDayLabel, visitWindowLabel, type StayVisit } from "../model";
import { canCancelStayVisit, cancelStayVisit } from "../queries";
import { OwnerContact } from "./owner-contact";

/** One visit in "My stays": when, what the owner said, and the owner's number once accepted. */
export function StayVisitCard({ visit }: { visit: StayVisit }) {
  const qc = useQueryClient();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const badge = getVisitStatusBadge(visit.status);
  const cancel = useMutation({
    mutationFn: () => cancelStayVisit(visit.id),
    onSuccess: () => {
      setConfirming(false);
      void qc.invalidateQueries({ queryKey: ["my-stay-visits"] });
    },
  });

  return (
    <View className="rounded-card border border-line bg-surface p-5 shadow-xs">
      <View className="gap-3">
        <View className="gap-1">
          <Badge tone={badge.tone} className="max-w-full self-start">
            <Text className="text-xs font-bold">{visit.booked_at && visit.status!=="NO_SHOW" && visit.status!=="CANCELLED" ? visit.status==="COMPLETED"?badge.label:"Booked" : badge.label}</Text>
          </Badge>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`View ${visit.property_title}`}
            onPress={() => router.push(`/stays/${visit.property_slug}` as never)}
          >
            <Text className="pt-1 text-lg font-bold text-text">{visit.property_title}</Text>
          </Pressable>
          {visit.unit_name ? (
            <Text className="text-xs text-text-secondary">Room: {visit.unit_name}</Text>
          ) : null}
        </View>
        <View className="flex-row items-center gap-1.5 self-start rounded-control border border-line/60 bg-surface-sunken px-3 py-2">
          <CalendarClock size={16} color={COLOR_TOKENS.action} />
          <Text className="text-xs font-bold text-text">
            {visitDayLabel(visit.visit_date)} · {visitWindowLabel(visit.start_time, visit.end_time)}
          </Text>
        </View>
      </View>

      <View className="mt-4 gap-3 border-t border-line/70 pt-4">
        {visit.status === "REQUESTED" ? (
          <Text className="text-xs text-text-secondary">
            Waiting for the owner to accept. You&apos;ll be notified.
          </Text>
        ) : null}
        {visit.status === "ACCEPTED" ? (
          <>
            <Text className="text-sm font-semibold text-success-text">
              Your visit has been successfully accepted. See you there!
            </Text>
            <OwnerContact
              hostName={visit.host_name}
              hostPhone={visit.host_phone}
              propertySlug={visit.property_slug}
            />
          </>
        ) : null}
        {visit.status === "DECLINED" ? (
          <View className="rounded-control border border-line bg-surface-sunken p-3">
            <Text className="text-xs text-text-secondary">The owner has not accepted your visit.</Text>
            {visit.reason_text ? (
              <Text className="mt-1 text-xs text-text-secondary">
                Reason: <Text className="font-semibold text-text">{visit.reason_text}</Text>
              </Text>
            ) : null}
          </View>
        ) : null}

        {visit.booked_at && visit.status!=="NO_SHOW" && visit.status!=="CANCELLED" ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push(`/stays/${visit.property_slug}?review=1` as never)}
            className="min-h-11 justify-center"
          >
            <Text className="text-sm font-bold text-text-link">Review your stay</Text>
          </Pressable>
        ) : canCancelStayVisit(visit.status) ? (
          confirming ? (
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="w-full text-xs text-text-secondary">Cancel this visit?</Text>
              <Button size="sm" variant="secondary" onPress={() => setConfirming(false)}>
                Keep visit
              </Button>
              <Button size="sm" variant="danger" loading={cancel.isPending} onPress={() => cancel.mutate()}>
                Cancel visit
              </Button>
            </View>
          ) : (
            <Button size="sm" variant="secondary" onPress={() => setConfirming(true)}>
              Cancel visit
            </Button>
          )
        ) : null}
        {cancel.isError ? (
          <Text className="text-xs text-danger-text">{describeError(cancel.error, "mutation").message}</Text>
        ) : null}
      </View>
    </View>
  );
}
