import { describeError } from "@vsolve/query/native";
import { Button, Text, useT } from "@vsolve/mobile-ui";
import { View } from "react-native";

import { useConfirmAttendance, type PartnerVisit } from "@/features/work/queries";

import { Pictogram } from "./pictogram";
import { ReleaseAction } from "./release-action";

/**
 * "Will you go to this job?" — asked on every booked visit the partner has not confirmed.
 *
 * The evening-before message links here. "Yes" stops Operations from chasing the visit; handing it
 * back is the existing release, with no penalty, so a replacement is searched for while there is
 * still time. A partner who does neither is called a few hours before the visit.
 */
export function ConfirmAttendanceCard({ visit }: { readonly visit: PartnerVisit }) {
  const t = useT();
  const confirm = useConfirmAttendance();

  if (visit.status !== "CONFIRMED") return null;

  if (visit.assignment_acknowledged_at != null) {
    return (
      <View className="flex-row items-center gap-2 rounded-card bg-success-surface px-4 py-3">
        <Pictogram name="done" size="sm" className="shrink-0 text-success-text" />
        <Text className="min-w-0 flex-1 text-sm font-semibold text-success-text">{t("work.confirmAttendance.done")}</Text>
      </View>
    );
  }

  return (
    <View className="gap-3 rounded-card border border-line bg-surface p-4">
      <Text className="text-base font-bold text-text">{t("work.confirmAttendance.title")}</Text>
      <Text className="text-sm leading-relaxed text-text-secondary">{t("work.confirmAttendance.body")}</Text>
      <Button
        variant="primary"
        size="lg"
        block
        loading={confirm.isPending}
        loadingLabel={t("common.saving")}
        onPress={() => confirm.mutate({ bookingId: visit.id, expectedVersion: visit.version })}
      >
        {t("work.confirmAttendance.yes")}
      </Button>
      {confirm.error ? (
        <Text className="text-xs text-danger-text">{describeError(confirm.error, "mutation").message}</Text>
      ) : null}
      <View className="overflow-hidden rounded-xl border border-line">
        <ReleaseAction visit={visit} />
      </View>
    </View>
  );
}
