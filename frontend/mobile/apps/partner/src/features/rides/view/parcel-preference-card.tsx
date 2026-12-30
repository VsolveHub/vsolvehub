import { PALETTE, Text, useT } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image, Switch, View } from "react-native";

import { PARCEL_ART } from "../art";
import type { CaptainStatus } from "../model/shell";
import { captainStatusKey, setParcelPreference } from "../queries";
import { FailLine } from "./captain-kit";

/**
 * "Take parcel orders" (brief §6.1, D17): on by default, for Bike and Auto captains only. With it
 * off the captain still gets rides, but no Pick up & Drop requests. A cab captain, or one with no
 * vehicle yet, does not see it at all. A row of Home's grouped list (Partner-Captain-Premium-V3.html).
 */
export function ParcelPreferenceCard({ status }: { status: CaptainStatus }) {
  const t = useT();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: setParcelPreference,
    onSuccess: (answer) =>
      queryClient.setQueryData<CaptainStatus>(captainStatusKey, (old) =>
        old ? { ...old, takes_parcels: answer.takes_parcels } : old,
      ),
  });
  if (!status.vehicle || status.vehicle.vehicle_type === "CAB") return null;

  // While the change is on its way the switch already shows the new value.
  const on = change.isPending ? change.variables : status.takes_parcels;
  return (
    <View className="border-b border-line">
      <View className="min-h-[68px] flex-row items-center gap-3 px-4 py-3">
        {/* A fixed size, not a class: on the web a bundled picture otherwise keeps its own size. */}
        <Image source={PARCEL_ART} resizeMode="contain" style={{ width: 44, height: 44 }} accessibilityIgnoresInvertColors />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-base font-bold text-text">{t("rides.home.parcelTitle")}</Text>
          <Text className="text-sm text-text-muted">{t("rides.home.parcelHint")}</Text>
        </View>
        <Switch
          accessibilityLabel={t("rides.home.parcelTitle")}
          value={on}
          disabled={change.isPending}
          onValueChange={(value) => change.mutate(value)}
          trackColor={{ true: PALETTE.navy[700], false: PALETTE.warm[400] }}
          thumbColor={PALETTE.warm[0]}
        />
      </View>
      {change.isError ? (
        <View className="px-4 pb-3">
          <FailLine>{describeError(change.error, "mutation").message}</FailLine>
        </View>
      ) : null}
    </View>
  );
}
