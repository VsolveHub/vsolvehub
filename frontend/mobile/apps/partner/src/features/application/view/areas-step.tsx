// Ported from frontend/apps/partner/features/application/view/areas-step.tsx
import { Button, Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";
import { useState } from "react";
import { MAX_REQUESTED_PINS, matchPin } from "@vsolve/query/partner-areas";
import { useApplicationReference } from "../reference-queries";
import { useApplicationEditor, useProceedDisabled } from "./application-editor";
import { WorkBasePicker } from "./work-base-picker";

export function AreasStep() {
  const t = useT();
  const { draft, update, application, isReadOnly } = useApplicationEditor();
  const reference = useApplicationReference();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const requests = draft.requestedPostalCodes;
  const located = !!draft.workBase?.base_postal_code;
  const legacy = !located && draft.serviceAreaIds.length > 0;
  useProceedDisabled(pending || !(located || legacy || requests.length));

  function requestPin(pin: string) {
    if (reference.isPending || reference.isError) return setError(t("apply.areas.loadError.title"));
    if (requests.includes(pin)) return setError(t("apply.areas.pinAlreadyAdded"));
    if (requests.length >= MAX_REQUESTED_PINS) return setError(t("apply.areas.pinMaxReached"));
    setError("");
    update({ requestedPostalCodes: [...requests, pin] });
  }

  return (
    <View className="flex flex-col gap-4">
      <WorkBasePicker value={draft.workBase} disabled={isReadOnly} onRequest={requestPin}
        canRequest={pin => matchPin(reference.serviceAreas, pin).kind !== "open"}
        onPending={setPending} onChange={workBase => {
          setError("");
          update({ workBase, requestedPostalCodes: requests.filter(pin => pin !== workBase.base_postal_code) });
        }} />
      {legacy && !pending && <Text className="text-sm text-text-secondary">{t("coverage.legacy")}</Text>}
      {!!error && <Text accessibilityRole="alert" className="text-sm text-danger-text">{error}</Text>}
      {requests.length > 0 && <View className="flex flex-col gap-2">
        <Text className="text-sm font-semibold">{t("apply.statusBanner.requestedPinsTitle")}</Text>
        {requests.map(pin => {
          const row = application?.area_requests?.find(request => request.postal_code === pin);
          const status = row?.status === "READY" ? t("apply.areas.pinReady", { area: row.covering_area_name ?? "" })
            : row?.status === "FULL" ? t("apply.areas.pinAreaFull") : t("apply.areas.pinWaiting");
          return (
            <View key={pin} className="flex flex-row items-center gap-2">
              <Text className="flex-1 text-sm">{pin} · {status}</Text>
              {!isReadOnly && <Button variant="ghost" onPress={() => {
                setError("");
                update({ requestedPostalCodes: requests.filter(value => value !== pin) });
              }}>{t("apply.areas.removePin", { pin })}</Button>}
            </View>
          );
        })}
      </View>}
    </View>
  );
}
