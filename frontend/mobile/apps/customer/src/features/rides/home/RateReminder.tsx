// The Pick up & Drop home's "Rate your trip" card (docs/rides-v3/DECISIONS.md V28): the newest
// completed trip the rider skipped rating, for 3 days after it. Tapping it opens the same rating
// sheet, without the "Pay" card; the cross hides it for that trip. Only the trip's id is kept on the
// phone, to remember the cross.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Star, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { tripToRate } from "../after-trip";
import { rideKey, useRide, type Ride, type RideHistoryRow } from "../queries";
import { firstName } from "../ride-stage";
import { ReviewSheet } from "../screens/ride-parts";

const DISMISSED_KEY = "vsolve-rides-rate-dismissed";

/** The trip whose card was closed, read once from the phone. `undefined` while it is read. */
function useDismissed(): [string | null | undefined, (id: string) => void] {
  const [dismissed, setDismissed] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    void AsyncStorage.getItem(DISMISSED_KEY)
      .then((id) => !cancelled && setDismissed(id))
      .catch(() => !cancelled && setDismissed(null));
    return () => {
      cancelled = true;
    };
  }, []);
  const dismiss = (id: string) => {
    setDismissed(id);
    void AsyncStorage.setItem(DISMISSED_KEY, id).catch(() => undefined);
  };
  return [dismissed, dismiss];
}

/** The rating sheet for one trip: the full ride is read only once the rider asks to rate it. */
function RateSheet({ row, onClose }: { row: RideHistoryRow; onClose: () => void }) {
  const queryClient = useQueryClient();
  const ride = useRide(row.id);
  if (!ride.data) return null;
  return (
    <ReviewSheet
      ride={ride.data}
      parcel={ride.data.kind === "PARCEL"}
      later
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onRated={(stars) => {
        queryClient.setQueryData<Ride>(rideKey(row.id), (old) => (old ? { ...old, my_rating: stars } : old));
        // The card goes once the rating is saved: the list says it is rated.
        void queryClient.invalidateQueries({ queryKey: ["rides", "history"] });
      }}
    />
  );
}

export function RateReminder({ rows }: { rows: readonly RideHistoryRow[] }) {
  const [dismissed, dismiss] = useDismissed();
  const [now] = useState(() => new Date());
  const row = dismissed === undefined ? null : tripToRate(rows, now, dismissed);
  // The trip being rated stays open even after the list says it is rated, so the thank-you shows.
  const [open, setOpen] = useState<RideHistoryRow | null>(null);
  if (!row && !open) return null;
  return (
    <View className="mx-4 mb-3">
      {row ? <ReminderCard row={row} onRate={() => setOpen(row)} onHide={() => dismiss(row.id)} /> : null}
      {open ? <RateSheet row={open} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

function ReminderCard({ row, onRate, onHide }: { row: RideHistoryRow; onRate: () => void; onHide: () => void }) {
  const name = row.captain ? firstName(row.captain.name) : "your captain";
  const words = `Rate your ${row.kind === "PARCEL" ? "delivery" : "trip"} with ${name}`;
  return (
    <View className="flex-row items-center gap-3 rounded-[20px] border border-line bg-surface p-3.5 shadow-sm">
      <Pressable accessibilityRole="button" accessibilityLabel={words} onPress={onRate} className="flex-1 flex-row items-center gap-3 active:opacity-80">
        <View className="h-11 w-11 items-center justify-center rounded-2xl bg-action-surface">
          <Star size={20} color={COLOR_TOKENS.actionStrong} fill={COLOR_TOKENS.actionStrong} />
        </View>
        <View className="flex-1">
          <Text className="text-base font-extrabold text-text">{words}</Text>
          <Text className="text-xs text-text-secondary">It takes a second and helps every rider.</Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hide this"
        hitSlop={8}
        onPress={onHide}
        className="h-9 w-9 items-center justify-center rounded-full active:bg-surface-hover"
      >
        <X size={18} color={COLOR_TOKENS.textMuted} />
      </Pressable>
    </View>
  );
}
