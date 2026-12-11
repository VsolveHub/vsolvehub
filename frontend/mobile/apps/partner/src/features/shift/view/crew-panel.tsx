import {
  CREW_RELEASE_REASONS,
  assignableCrew,
  assignedMembershipIds,
  bookedHeadcount,
  crewIsUnchanged,
  crewSelectionProblem,
  describeError,
  isCrewConflict,
  isCrewRosterRequired,
  isShiftDayClosed,
  type CrewReleaseReason,
} from "@vsolve/query/native";
import { Button, ChoiceChips, ErrorState, Skeleton, Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import type { CrewMemberRecord } from "@/features/capability/adapters/wire";
import { usePartnerCrew } from "@/features/crew/queries";
import { crewGenderLabel } from "@/features/crew/view/crew-gender";
import { Pictogram } from "@/features/work-stack/view/pictogram";

import { RELEASE_REASON_LABEL, describeSelectionProblem } from "../model/shift-copy";
import {
  isCrewCopyFailure,
  useAssignCrewToDays,
  useAssignShiftCrew,
  type CrewCopyDay,
  type ShiftCommandScope,
  type ShiftDay,
} from "../queries";

/**
 * Name the crew — one tap per person, one send for the whole day.
 *
 * The server takes the **whole intended crew** and reconciles the day to it, so the list starts
 * pre-ticked with whoever is on the day and a substitution is a tick, an untick and one send.
 * Everyone who is on the roster can be ticked — a person counts the moment the lead adds them,
 * so there is no greyed-out "documents pending" row; the cross-agency double-booking refusal is
 * the server's and is not guessed at. "Copy to all N days" is the same command once per remaining
 * day, in order, stopping at the first refusal and naming the day that refused.
 *
 * The app twin of the website's `CrewPanel`.
 */
export function CrewPanel({
  day,
  scope,
  canAssign,
  bookedFor,
  remainingDays,
  onSaved,
}: {
  readonly day: ShiftDay;
  readonly scope: ShiftCommandScope;
  readonly canAssign: boolean;
  readonly bookedFor: number | null;
  readonly remainingDays: readonly CrewCopyDay[];
  readonly onSaved?: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const roster = usePartnerCrew();
  const assign = useAssignShiftCrew(scope);
  const copy = useAssignCrewToDays(scope.engagementId);

  const onTheDay = useMemo(() => assignedMembershipIds(day), [day]);
  const [selected, setSelected] = useState<readonly string[] | null>(null);
  const [reason, setReason] = useState<CrewReleaseReason>("substituted");
  // Which role each ticked worker is named into. Null until touched, so a refetch that
  // rearranges the day is reflected rather than overwritten by a stale local guess.
  const [roleDraft, setRoleDraft] = useState<Readonly<Record<string, string>> | null>(null);

  const ticked = selected ?? onTheDay;
  const split = assignableCrew(roster.data?.members ?? []);
  const headcount = bookedHeadcount(day) ?? bookedFor;
  const closed = isShiftDayClosed(day);
  const problem = crewSelectionProblem({ selected: ticked, assignable: split.eligible.length, headcount });
  const unchanged = crewIsUnchanged(day, ticked);
  const removing = onTheDay.filter((id) => !ticked.includes(id));
  const busy = assign.isPending || copy.isPending;
  const locked = closed || !canAssign || day.scheduled_on === null || busy;
  const counter = headcount === null ? `${ticked.length}` : `${ticked.length} / ${headcount}`;
  const reasonInput = removing.length > 0 ? { reasonCode: reason } : {};

  // Roles exist only on a job that asked for a men/women split; elsewhere this block is absent.
  const roleOptions = day.role_fulfilment;
  const roles = roleDraft ?? assignedRoles(day);
  const shortRoles = previewFulfilment(roleOptions, roles, ticked, split.eligible, t).filter((row) => !row.is_met);

  const goToRoster = () => router.push("/me/crew" as never);

  return (
    <View className="gap-4">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-2">
          <Pictogram name="crew" size="sm" />
          <Text className="text-base font-semibold text-text">{t("work.crewPanel.heading")}</Text>
        </View>
        <Text className="text-sm font-semibold text-text-secondary">{counter}</Text>
      </View>

      {closed ? (
        <Text className="text-sm text-text-secondary">{t("work.crewPanel.closed")}</Text>
      ) : !canAssign ? (
        <Text className="text-sm text-text-secondary">{t("work.crewPanel.cannotAssign")}</Text>
      ) : day.scheduled_on === null ? (
        <Text className="text-sm text-text-secondary">{t("work.crewPanel.noDate")}</Text>
      ) : null}

      {roster.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : roster.isError ? (
        <RosterFailure error={roster.error} onRetry={() => void roster.refetch()} />
      ) : split.eligible.length === 0 ? (
        <View className="gap-2">
          <Text className="text-sm text-text-secondary">{t("work.crewPanel.rosterEmpty")}</Text>
          <Pressable accessibilityRole="link" onPress={goToRoster} className="min-h-11 justify-center">
            <Text className="text-sm font-semibold text-action">{t("work.crewPanel.addCrew")}</Text>
          </Pressable>
        </View>
      ) : (
        <View className="gap-2">
          {split.eligible.map((member) => {
            const on = ticked.includes(member.membership_id);
            return (
              <View key={member.membership_id}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: locked }}
                  disabled={locked}
                  onPress={() =>
                    setSelected(on ? ticked.filter((id) => id !== member.membership_id) : [...ticked, member.membership_id])
                  }
                  className={`min-h-14 flex-row items-center gap-3 rounded-control border px-3 py-2 ${
                    on ? "border-selected bg-selected-surface" : "border-line bg-surface"
                  } ${locked ? "opacity-60" : ""}`}
                >
                  <View
                    className={`h-7 w-7 items-center justify-center rounded-full ${
                      on ? "bg-action" : "border border-line-strong"
                    }`}
                  >
                    {on ? <Pictogram name="yes" size="sm" className="text-action-text" /> : null}
                  </View>
                  <View className="min-w-0 flex-1">
                    <Text className="text-sm font-semibold text-text">
                      {member.display_name}
                    </Text>
                    <Text className="text-xs text-text-muted">
                      {member.phone_masked}
                      {member.is_supervisor ? ` · ${t("work.crewPanel.supervisor")}` : ""}
                      {/* Shown only when recorded: a blank is chased on the roster screen. */}
                      {member.gender === "" ? "" : ` · ${crewGenderLabel(member.gender, t)}`}
                    </Text>
                  </View>
                </Pressable>

                {on && roleOptions.length > 0 ? (
                  <View className="mt-1 gap-1 pl-10">
                    <Text className="text-xs text-text-secondary">{t("work.crewPanel.workingAs")}</Text>
                    <ChoiceChips
                      label={t("work.crewPanel.workingAs")}
                      name={`role-${member.membership_id}`}
                      options={[
                        { value: "", label: t("work.crewPanel.roleNotSet") },
                        ...roleOptions.map((row) => ({ value: row.role_code, label: row.role_label })),
                      ]}
                      value={roles[member.membership_id] ?? ""}
                      disabled={locked}
                      onChange={(value) => setRoleDraft({ ...roles, [member.membership_id]: value })}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      {locked ? null : (
        <>
          {removing.length > 0 ? (
            <View className="gap-2">
              <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">{t("work.crewPanel.whyOff")}</Text>
              <ChoiceChips
                label={t("work.crewPanel.whyOffLabel")}
                name="release-reason"
                options={CREW_RELEASE_REASONS.map((code) => ({ value: code, label: t(RELEASE_REASON_LABEL[code]) }))}
                value={reason}
                onChange={(value) => setReason(value as CrewReleaseReason)}
              />
            </View>
          ) : null}

          {problem === null ? null : (
            <Text className="text-sm text-danger-text">{describeSelectionProblem(problem, headcount, t)}</Text>
          )}

          <View className="gap-2">
            <RoleGapNotice rows={ticked.length === 0 ? [] : shortRoles} />
            <Button
              loading={assign.isPending}
              loadingLabel={t("common.saving")}
              disabled={problem !== null || unchanged || busy}
              onPress={() =>
                assign.mutate(
                  { membershipIds: ticked, roles, ...reasonInput },
                  {
                    onSuccess: () => {
                      setSelected(null);
                      onSaved?.();
                    },
                  },
                )
              }
            >
              {t("work.crewPanel.saveCrew", { counter })}
            </Button>

            {remainingDays.length === 0 ? null : (
              <Button
                variant="secondary"
                loading={copy.isPending}
                loadingLabel={t("work.crewPanel.copying")}
                disabled={problem !== null || busy}
                onPress={() =>
                  copy.mutate(
                    {
                      days: unchanged
                        ? remainingDays
                        : [
                            {
                              stageId: scope.stageId,
                              label: day.day_label || t("work.crewPanel.dayPosition", { position: day.position }),
                            },
                            ...remainingDays,
                          ],
                      membershipIds: ticked,
                      ...reasonInput,
                    },
                    {
                      onSuccess: () => {
                        setSelected(null);
                        onSaved?.();
                      },
                    },
                  )
                }
              >
                {t("work.crewPanel.copyToAll", { count: remainingDays.length + (unchanged ? 0 : 1) })}
              </Button>
            )}
          </View>
        </>
      )}

      {assign.isError ? <AssignFailure error={assign.error} onRoster={goToRoster} /> : null}
      {copy.isError ? <CopyFailure error={copy.error} onRoster={goToRoster} /> : null}
    </View>
  );
}

function RosterFailure({ error, onRetry }: { readonly error: unknown; readonly onRetry: () => void }) {
  const t = useT();
  const presentation = describeError(error, "read");
  return (
    <ErrorState
      title={presentation.title}
      message={presentation.message}
      severity={presentation.severity}
      actionLabel={t("common.tryAgain")}
      onAction={onRetry}
      reference={presentation.reference}
    />
  );
}

/** `m2_crew_roster_required` has a route out of it; `m2_crew_conflict` shows the server's own sentence. */
function AssignFailure({ error, onRoster }: { readonly error: unknown; readonly onRoster: () => void }) {
  const t = useT();
  const presentation = describeError(error, "mutation");

  if (isCrewRosterRequired(error)) {
    return (
      <View className="gap-2">
        <ErrorState
          title={t("work.crewPanel.rosterRequired.title")}
          message={t("work.crewPanel.rosterRequired.message")}
          severity="warning"
          reference={presentation.reference}
        />
        <Pressable accessibilityRole="link" onPress={onRoster} className="min-h-11 justify-center">
          <Text className="text-sm font-semibold text-action">{t("work.crewPanel.rosterRequired.action")}</Text>
        </Pressable>
      </View>
    );
  }
  if (isCrewConflict(error)) {
    return (
      <ErrorState
        title={t("work.crewPanel.conflictTitle")}
        message={presentation.message}
        severity="warning"
        reference={presentation.reference}
      />
    );
  }
  return (
    <ErrorState
      title={presentation.title}
      message={presentation.message}
      severity={presentation.severity}
      reference={presentation.reference}
    />
  );
}

function CopyFailure({ error, onRoster }: { readonly error: unknown; readonly onRoster: () => void }) {
  const t = useT();
  if (!isCrewCopyFailure(error)) return <AssignFailure error={error} onRoster={onRoster} />;
  const presentation = describeError(error.cause, "mutation");
  const done = error.completed.map((day) => day.label).join(", ");
  return (
    <ErrorState
      title={t("work.crewPanel.copyRefused", { day: error.failedDay.label })}
      message={done === "" ? presentation.message : `${presentation.message} ${t("work.crewPanel.copySaved", { days: done })}`}
      severity="warning"
      reference={presentation.reference}
    />
  );
}

/** Which role each worker on the day is already named into, keyed by membership id. */
function assignedRoles(day: ShiftDay): Readonly<Record<string, string>> {
  const roles: Record<string, string> = {};
  for (const member of day.crew) {
    if (member.membership_id !== null && member.role_code !== "") roles[member.membership_id] = member.role_code;
  }
  return roles;
}

/**
 * Roles the named crew does not cover. A warning, deliberately not a block: swapping somebody
 * between roles on the morning of an event is ordinary, and the attendance shortfall path already
 * settles a day that did not go to plan. The wording comes from the server (`gap`).
 */
function RoleGapNotice({ rows }: { readonly rows: readonly ShiftDay["role_fulfilment"][number][] }) {
  const t = useT();
  if (rows.length === 0) return null;
  return (
    <View className="rounded-card border border-warning-line bg-warning-surface px-3.5 py-3">
      <Text className="text-sm font-bold text-warning-text">{t("work.crewPanel.roleGap.title")}</Text>
      <View className="mt-1.5 gap-1">
        {rows.map((row) => (
          <Text key={row.role_code} className="text-sm leading-5 text-warning-text">
            <Text className="font-semibold">{row.role_label}</Text>{" "}
            {t("work.crewPanel.roleGap.row", {
              wantedMen: people(row.wanted_men, "man", t),
              wantedWomen: people(row.wanted_women, "woman", t),
              namedMen: row.named_men,
              namedWomen: row.named_women,
              gap: row.gap,
            })}
          </Text>
        ))}
      </View>
      <Text className="mt-1.5 text-xs leading-5 text-warning-text">{t("work.crewPanel.roleGap.footer")}</Text>
    </View>
  );
}

function people(count: number, noun: "man" | "woman", t: ReturnType<typeof useT>): string {
  return noun === "man" ? t("work.crewPanel.menCount", { count }) : t("work.crewPanel.womenCount", { count });
}

/** The server's per-role expectation, recounted against the crew currently ticked. */
function previewFulfilment(
  rows: readonly ShiftDay["role_fulfilment"][number][],
  roles: Readonly<Record<string, string>>,
  ticked: readonly string[],
  roster: readonly CrewMemberRecord[],
  t: ReturnType<typeof useT>,
): readonly ShiftDay["role_fulfilment"][number][] {
  const genderOf = new Map(roster.map((member) => [member.membership_id, member.gender]));
  return rows.map((row) => {
    let namedMen = 0;
    let namedWomen = 0;
    for (const membershipId of ticked) {
      if (roles[membershipId] !== row.role_code) continue;
      const gender = genderOf.get(membershipId);
      if (gender === "MAN") namedMen += 1;
      else if (gender === "WOMAN") namedWomen += 1;
    }
    const shortMen = Math.max(0, row.wanted_men - namedMen);
    const shortWomen = Math.max(0, row.wanted_women - namedWomen);
    const gap = [
      shortMen > 0 ? people(shortMen, "man", t) : null,
      shortWomen > 0 ? people(shortWomen, "woman", t) : null,
    ].filter((part): part is string => part !== null);
    return {
      ...row,
      named_men: namedMen,
      named_women: namedWomen,
      is_met: gap.length === 0,
      gap:
        gap.length === 0
          ? ""
          : gap.length === 2
            ? t("work.crewPanel.gapShortBoth", { first: gap[0]!, second: gap[1]! })
            : t("work.crewPanel.gapShort", { people: gap[0]! }),
    };
  });
}
