// Ported from frontend/apps/partner/features/application/view/schedule-step.tsx
import { scheduleUpdate } from "@vsolve/query/partner-hours";
import { TimeOff } from "./time-off";
import { useUpdatePartnerProfile } from "../../profile/queries";
import { ApiRequestError } from "@vsolve/api-client";
import { ErrorState, Spinner, Text, useT } from "@vsolve/mobile-ui";
import { collapseToWeeklySet } from "@vsolve/query/native";
import { useMemo } from "react";
import { View } from "react-native";

import { nextStep } from "../model/steps";
import { previousStep } from "../model/progress";
import type { DraftPeriod } from "../model/schedule";
import { usePartnerApplication, usePartnerAvailability, useUpdateAvailability, useUpdateApplication } from "../queries";
import { useApplicationReference } from "../reference-queries";
import { AvailabilityEditor, type ServiceAreaOption } from "./availability-editor";

export function ScheduleStep({ profileMode = false }: { profileMode?: boolean } = {}) {
  const t = useT();
  const application = usePartnerApplication();
  const availability = usePartnerAvailability();
  const save = useUpdateAvailability();
  const draft = useUpdateApplication();
  const profile = useUpdatePartnerProfile();
  const instantOnly = application.data?.instant_only === true;
  const reference = useApplicationReference();

  const areas = useMemo<ServiceAreaOption[]>(() => {
    const names = new Map(reference.serviceAreas.map((area) => [area.id, area.name]));
    return (application.data?.service_area_ids ?? []).map((id) => ({
      id,
      label: names.get(id) ?? t("apply.schedule.areaFallback", { id: id.slice(0, 8) }),
    }));
  }, [application.data?.service_area_ids, reference.serviceAreas, t]);

  const track = application.data?.track;
  const following = nextStep("/apply/schedule", track);
  const preceding = previousStep("/apply/schedule", track);

  // One weekly set for every area (FLOW.md, Hours). An older draft with different hours per area
  // shows the busiest area's hours, with a note that saving uses them for all.
  const { shifts, differed } = useMemo(
    () =>
      collapseToWeeklySet(
        (availability.data?.rules ?? [])
          .filter((rule) => rule.is_active && areas.some(area => area.id === rule.service_area_id))
          .map((rule) => ({
            serviceAreaId: rule.service_area_id,
            weekday: rule.weekday,
            startsAt: rule.starts_at.slice(0, 5),
            endsAt: rule.ends_at.slice(0, 5),
            endsNextDay: rule.ends_next_day,
          })),
      ),
    [availability.data?.rules, areas],
  );

  const initialPeriods = useMemo<DraftPeriod[]>(() => {
    const primaryAreaId = areas[0]?.id ?? "";
    return shifts.map((shift, index) => ({
      key: `period-${shift.weekday}-${index}`,
      serviceAreaId: primaryAreaId,
      weekday: shift.weekday,
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      endsNextDay: shift.endsNextDay,
    }));
  }, [shifts, areas]);

  const missing = areas.some(area => !availability.data?.rules.some(rule => rule.is_active && rule.service_area_id === area.id));
  const error = save.error ?? draft.error ?? profile.error;

  if (availability.isPending || application.isPending || reference.isPending) {
    return (
      <View className="flex-row items-center gap-2 py-8">
        <Spinner size="sm" />
        <Text className="text-text-secondary">{t("apply.schedule.loading")}</Text>
      </View>
    );
  }

  if ((availability.isError && !availability.data) || (application.isError && !application.data)) {
    return (
      <ErrorState
        title={t("apply.schedule.loadError.title")}
        message={t("apply.schedule.loadError.message")}
        actionLabel={t("common.tryAgain")}
        onAction={() => { void availability.refetch(); void application.refetch(); reference.refetch(); }}
      />
    );
  }

  return (
    <>
      {(availability.isError || application.isError || reference.isError) && (
        <ErrorState title={t("apply.schedule.loadError.title")} message={t("apply.schedule.loadError.message")}
          actionLabel={t("common.tryAgain")} onAction={() => { void availability.refetch(); void application.refetch(); reference.refetch(); }} />
      )}
    {profileMode && areas.length > 0 && application.data?.track === "SERVICES" && availability.data && (
      <TimeOff schedule={availability.data} paused={application.data.scheduled_paused}
        scheduled={!instantOnly && application.data.working_hours_required} disabled={save.isPending || profile.isPending}
        agreed={Boolean(application.data.scheduled_consent_at)} />
    )}
    <AvailabilityEditor
      key={application.data?.id}
      instantOnly={instantOnly}
      agreed={Boolean(application.data?.scheduled_consent_at)}
      exempt={application.data?.working_hours_required === false && !(instantOnly && application.data.service_variant_ids.length)}
      missing={missing}
      areas={areas}
      differed={differed}
      initialPeriods={initialPeriods}
      standalone={profileMode}
      backHref={profileMode ? "/me/profile" : preceding?.href ?? "/apply/areas"}
      nextHref={profileMode ? "/me/profile" : following?.href ?? "/apply/documents"}
      nextStepName={following?.label ?? null}
      isSaving={save.isPending || draft.isPending || profile.isPending}
      saveError={
        error
          ? error instanceof ApiRequestError
            ? t("apply.schedule.saveFailed.contract")
            : t("apply.schedule.saveFailed.generic")
          : null
      }
      onSave={async (periods, onlyInstant, edited, agreeing) => {
        // Hours first: switching scheduled work on is refused until every area has hours.
        if (!onlyInstant && (edited || missing)) {
          await save.mutateAsync(scheduleUpdate(availability.data, areas.map(area => area.id), periods, edited));
        }
        const patch = {
          ...(instantOnly !== onlyInstant ? { instant_only: onlyInstant } : {}),
          // Only what the partner ticked in this form; the server keeps the receipt.
          ...(agreeing ? { scheduled_consent: true } : {}),
        };
        if (Object.keys(patch).length > 0) {
          if (profileMode) await profile.mutateAsync(patch);
          else await draft.mutateAsync(patch);
        }
      }}
    />
    </>
  );
}
