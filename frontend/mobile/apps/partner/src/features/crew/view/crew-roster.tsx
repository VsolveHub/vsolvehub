// Ported from frontend/apps/partner/features/crew/view/crew-roster.tsx
import { Badge, Button, Card, ConfirmAction, Disclosure, EmptyState, ErrorState, Text, useT } from "@vsolve/mobile-ui";
import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { View } from "react-native";

import type { CrewRow, RosterView } from "../adapters/roster";
import { crewGenderLabel } from "./crew-gender";

export function CrewRoster({
  loading,
  failed,
  view,
  onAdd,
  onArchive,
  onEdit,
  onRestore,
  onDelete,
  archivingId = null,
  restoringId = null,
  deletingId = null,
  archiveError = null,
  removedError = null,
  onRetry,
}: {
  readonly loading: boolean;
  readonly failed: { title: string; message: string } | null;
  readonly view: RosterView | null;
  readonly onAdd: () => void;
  readonly onArchive: (membershipId: string) => void;
  readonly onEdit: (row: CrewRow) => void;
  readonly onRestore: (membershipId: string) => void;
  readonly onDelete: (membershipId: string) => void;
  readonly archivingId?: string | null;
  readonly restoringId?: string | null;
  readonly deletingId?: string | null;
  /** Set when removing was refused — a future assignment, most often. */
  readonly archiveError?: { readonly membershipId: string; readonly message: string } | null;
  /** Set when adding back or deleting was refused — a person who worked a day, for a delete. */
  readonly removedError?: { readonly membershipId: string; readonly message: string } | null;
  readonly onRetry?: () => void;
}) {
  const t = useT();
  if (loading) {
    return <Text className="text-sm text-text-secondary">{t("crew.roster.loading")}</Text>;
  }
  if (failed) {
    return (
      <ErrorState
        title={failed.title}
        message={failed.message}
        actionLabel={onRetry ? t("common.tryAgain") : undefined}
        onAction={onRetry}
      />
    );
  }
  if (!view || view.isEmpty) {
    return (
      <EmptyState
        title={t("crew.roster.emptyTitle")}
        description={t("crew.roster.emptyDescription")}
        action={<Button onPress={onAdd}>{t("crew.roster.addSomeone")}</Button>}
      />
    );
  }

  return (
    <View className="gap-4">
      {view.canReportAttendance ? null : (
        <Card className="border-warning-line bg-warning-surface p-4">
          <Text className="text-sm leading-6 text-text-secondary">
            <Text className="font-semibold text-warning-text">{t("crew.roster.noSupervisorBold")}{" "}</Text>
            {t("crew.roster.noSupervisorBody")}
          </Text>
        </Card>
      )}

      <View className="flex-row items-center justify-between gap-3">
        <Text className="text-base font-semibold text-text">
          {t("crew.screen.title")}{" "}<Text className="font-normal text-text-muted">({view.active.length})</Text>
        </Text>
        <Button onPress={onAdd}>{t("crew.roster.addSomeone")}</Button>
      </View>

      <GenderGapNotice count={view.genderUnrecordedCount} />

      {/* The website's grid: one column on a phone, two from 420px. Two fixed columns at
          360px squeezed every card and left them at different heights. */}
      <View className="flex-row flex-wrap gap-3">
        {view.active.map((row) => (
          <View key={row.membershipId} className="w-full min-[420px]:w-[48%]">
            <CrewCard
              row={row}
              pending={archivingId === row.membershipId}
              error={archiveError?.membershipId === row.membershipId ? archiveError.message : null}
              onArchive={() => onArchive(row.membershipId)}
              onEdit={() => onEdit(row)}
            />
          </View>
        ))}
      </View>

      {view.archived.length > 0 ? (
        <Disclosure
          summary={t("crew.roster.removedSummary", { count: view.archived.length })}
          className="rounded-card border border-line bg-surface p-4"
        >
          <Text className="mt-2 text-sm leading-6 text-text-secondary">
            {t("crew.roster.removedHint")}
          </Text>
          <View className="mt-3 gap-3">
            {view.archived.map((row) => (
              <RemovedPerson
                key={row.membershipId}
                row={row}
                restoring={restoringId === row.membershipId}
                deleting={deletingId === row.membershipId}
                error={removedError?.membershipId === row.membershipId ? removedError.message : null}
                onRestore={() => onRestore(row.membershipId)}
                onDelete={() => onDelete(row.membershipId)}
              />
            ))}
          </View>
        </Disclosure>
      ) : null}
    </View>
  );
}

function initialsFor(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function CrewAvatar({ name, removed = false, size = "md" }: { name: string; removed?: boolean; size?: "sm" | "md" }) {
  const initials = initialsFor(name);
  const dimension = size === "md" ? 56 : 36;
  const colors = removed ? (["#d3ccc0", "#756c5e"] as const) : (["#7d9ad6", "#2551a3"] as const);
  return (
    <LinearGradient
      colors={colors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: dimension, height: dimension, borderRadius: dimension / 2, alignItems: "center", justifyContent: "center" }}
    >
      <Text className={size === "md" ? "text-base font-bold text-surface" : "text-xs font-bold text-surface"}>{initials}</Text>
    </LinearGradient>
  );
}

/** One person, active: Edit · Remove. */
function CrewCard({
  row,
  pending,
  error,
  onArchive,
  onEdit,
}: {
  row: CrewRow;
  pending: boolean;
  error: string | null;
  onArchive: () => void;
  onEdit: () => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  return (
    <Card className="flex-1 items-center gap-2.5 p-4">
      <CrewAvatar name={row.name} />
      <Text className="text-center text-sm font-semibold text-text">{row.name}</Text>
      <Text className="text-center text-xs text-text-muted">{row.phoneMasked}</Text>
      <View className="flex-row flex-wrap justify-center gap-1.5">
        {row.isSupervisor ? <Badge tone="info">{t("crew.roster.supervisorBadge")}</Badge> : null}
        {row.gender === "" ? null : <Badge tone="neutral">{crewGenderLabel(row.gender, t)}</Badge>}
      </View>
      {error ? <Text className="text-center text-xs text-danger-text">{error}</Text> : null}
      <View className="mt-auto flex-row flex-wrap justify-center gap-2 pt-1">
        <Button variant="outline" onPress={onEdit}>
          {row.gender === "" ? t("crew.roster.editDetails") : t("common.edit")}
        </Button>
        <Button variant="ghost" loading={pending} loadingLabel={t("crew.roster.removing")} onPress={() => setConfirming(true)}>
          {t("crew.roster.remove")}
        </Button>
      </View>
      <ConfirmAction
        open={confirming}
        onOpenChange={setConfirming}
        title={t("crew.roster.removeConfirmTitle", { name: row.name })}
        consequence={t("crew.roster.removeConsequence")}
        confirmLabel={t("crew.roster.remove")}
        pending={pending}
        onConfirm={() => {
          setConfirming(false);
          onArchive();
        }}
      />
    </Card>
  );
}

/** One person, removed: Add back · Delete. */
function RemovedPerson({
  row,
  restoring,
  deleting,
  error,
  onRestore,
  onDelete,
}: {
  row: CrewRow;
  restoring: boolean;
  deleting: boolean;
  error: string | null;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const busy = restoring || deleting;
  return (
    <View className="gap-2 rounded-control border border-line p-3">
      <View className="flex-row items-center gap-2.5">
        <CrewAvatar name={row.name} removed size="sm" />
        <Text className="flex-1 text-sm text-text-secondary">
          {row.name} <Text className="text-text-muted">· {row.phoneMasked}</Text>
        </Text>
      </View>
      {error ? <Text className="text-xs leading-5 text-danger-text">{error}</Text> : null}
      <View className="flex-row flex-wrap gap-2">
        <Button variant="outline" disabled={busy} loading={restoring} loadingLabel={t("crew.roster.addingBack")} onPress={onRestore}>
          {t("crew.roster.addBack")}
        </Button>
        <Button variant="ghost" disabled={busy} loading={deleting} loadingLabel={t("crew.roster.deleting")} onPress={() => setConfirming(true)}>
          {t("crew.roster.delete")}
        </Button>
      </View>
      <ConfirmAction
        open={confirming}
        onOpenChange={setConfirming}
        title={t("crew.roster.deleteConfirmTitle", { name: row.name })}
        consequence={t("crew.roster.deleteConsequence")}
        confirmLabel={t("crew.roster.delete")}
        pending={deleting}
        onConfirm={() => {
          setConfirming(false);
          onDelete();
        }}
      />
    </View>
  );
}

function GenderGapNotice({ count }: { readonly count: number }) {
  const t = useT();
  if (count === 0) return null;
  return (
    <Text className="rounded-card border border-warning-line bg-warning-surface px-3.5 py-3 text-sm leading-6 text-warning-text">
      <Text className="font-bold text-warning-text">{t("crew.roster.genderGap", { count })}</Text>{" "}
      {t("crew.roster.genderGapBody")}
    </Text>
  );
}
