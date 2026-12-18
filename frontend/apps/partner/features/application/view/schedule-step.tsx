"use client";

import { scheduleUpdate } from "@vsolve/query/partner-hours";
import { TimeOff } from "./time-off";
import { useUpdatePartnerProfile } from "../../profile/queries";
import { ApiRequestError } from "@vsolve/api-client";
import {
  collapseToWeeklySet,
} from "@vsolve/query";
import { ErrorState, Spinner, useT } from "@vsolve/ui";
import { useMemo } from "react";

import type { DraftPeriod } from "../model/schedule";
import {
  usePartnerApplication,
  usePartnerAvailability,
  useUpdateAvailability,
  useUpdateApplication,
} from "../queries";
import { useApplicationReference } from "../reference-queries";
import { previousStep } from "../model/progress";
import { nextStep } from "../model/steps";
import { AvailabilityEditor, type ServiceAreaOption } from "./availability-editor";

/**
 * The hours the applicant is willing to work.
 *
 * Availability is per service area, so the options are the areas on the
 * Partner's own application, labelled from `GET /api/v1/service-areas/`. The
 * label used to be the raw id because nothing published area names; guessing one
 * would have let a Partner publish hours against the wrong area.
 *
 * The editor refuses to render with no areas, which is correct: hours for an
 * area you do not work in are hours nobody can use.
 */

/**
 * The page's own header, as a client component.
 *
 * `/apply/schedule`'s page is a Server Component (so it keeps its `metadata`
 * export), and `useT` needs the client `I18nProvider`. Rendering this small
 * translated header from the page, alongside `ScheduleStep`, keeps the page
 * serialisable without pushing `"use client"` onto it.
 */
export function ScheduleHeader() {
  const t = useT();
  return (
    <header className="flex flex-col gap-1 border-b border-line pb-4">
      <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-navy-900">
        {t("apply.schedule.pageTitle")}
      </h1>
      <p className="text-xs sm:text-sm leading-relaxed text-text-secondary">
        {t("apply.schedule.pageDescription")}
      </p>
    </header>
  );
}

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
      // Falls back to the id rather than inventing a name: an area the applicant
      // holds that is no longer published still has to be identifiable.
      label: names.get(id) ?? t("apply.schedule.areaFallback", { id: id.slice(0, 8) }),
    }));
  }, [application.data?.service_area_ids, reference.serviceAreas, t]);

  const { shifts, differed } = useMemo(() => {
    const activeRules = (availability.data?.rules ?? [])
      .filter((rule) => rule.is_active && areas.some(area => area.id === rule.service_area_id))
      .map((r) => ({
        serviceAreaId: r.service_area_id,
        weekday: r.weekday,
        startsAt: r.starts_at.slice(0, 5),
        endsAt: r.ends_at.slice(0, 5),
        endsNextDay: r.ends_next_day,
      }));
    return collapseToWeeklySet(activeRules);
  }, [availability.data?.rules, areas]);

  const initialPeriods = useMemo<DraftPeriod[]>(() => {
    const primaryAreaId = areas[0]?.id ?? "";
    return shifts.map((shift, idx) => ({
      key: `period-${shift.weekday}-${idx}`,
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
      <p className="flex items-center gap-2 py-8 text-text-secondary">
        <Spinner size="sm" />
        {t("apply.schedule.loading")}
      </p>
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
      backHref={profileMode ? "/me/profile" : previousStep("/apply/schedule", application.data?.track)?.href ?? "/apply"}
      nextHref={profileMode ? "/me/profile" : nextStep("/apply/schedule", application.data?.track)?.href ?? "/apply/review"}
      areas={areas}
      differed={differed}
      initialPeriods={initialPeriods}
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
