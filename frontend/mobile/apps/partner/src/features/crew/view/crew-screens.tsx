// Ported from frontend/apps/partner/features/crew/view/crew-screens.tsx
import { describeError } from "@vsolve/query/native";
import { Card, Text, useToast, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { ScrollView } from "react-native";

import { describeRoster, probableDuplicate } from "../adapters/roster";
import {
  isCrewHasHistoryRefusal,
  useAddCrewMember,
  useArchiveCrewMember,
  useDeleteCrewMember,
  usePartnerCrew,
  useRestoreCrewMember,
  useUpdateCrewMember,
  type CrewAddResult,
} from "../queries";
import { CrewMemberEditForm } from "./crew-member-edit-form";
import { CrewMemberForm } from "./crew-member-form";
import { CrewRoster } from "./crew-roster";

export function CrewRosterScreen() {
  const t = useT();
  const roster = usePartnerCrew();
  const add = useAddCrewMember();
  const archive = useArchiveCrewMember();
  const restore = useRestoreCrewMember();
  const remove = useDeleteCrewMember();
  const update = useUpdateCrewMember();
  const toast = useToast();
  const [isAdding, setIsAdding] = useState(false);
  const [phone, setPhone] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  const members = roster.data?.members ?? [];
  const view = roster.isSuccess ? describeRoster(members) : null;
  const editingRow = view?.active.find((row) => row.membershipId === editingId) ?? null;
  const duplicate = probableDuplicate(members, phone);
  const duplicateRow =
    duplicate === null || view === null
      ? null
      : (view.active.find((row) => row.membershipId === duplicate.membership_id) ??
        view.archived.find((row) => row.membershipId === duplicate.membership_id) ??
        null);

  const announce = (result: CrewAddResult) => {
    setIsAdding(false);
    setPhone("");
    toast.notify(
      result.wasReinstated
        ? t("crew.toast.reinstated", { name: result.member.display_name })
        : t("crew.toast.added", { name: result.member.display_name }),
    );
  };

  // One person's refusal at a time, shown on their own row. A delete refused because the person
  // worked a day gets its own sentence, in a word the lead uses.
  const removedError =
    restore.isError && restore.variables
      ? { membershipId: restore.variables, message: describeError(restore.error, "mutation").message }
      : remove.isError && remove.variables
        ? {
            membershipId: remove.variables,
            message: isCrewHasHistoryRefusal(remove.error)
              ? t("crew.roster.deleteHasHistory")
              : describeError(remove.error, "mutation").message,
          }
        : null;

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 px-4 py-6">
      <Text className="text-xl font-semibold text-text">{t("crew.screen.title")}</Text>
      <Text className="text-sm leading-6 text-text-secondary">
        {t("crew.screen.description")}
      </Text>
      <CrewRoster
        loading={roster.isPending}
        failed={
          roster.isError
            ? { title: t("common.asyncSection.server.title"), message: describeError(roster.error, "read").message }
            : null
        }
        view={view}
        onAdd={() => setIsAdding(true)}
        onEdit={(row) => {
          update.reset();
          setEditingId(row.membershipId);
        }}
        onArchive={(membershipId) => archive.mutate(membershipId)}
        onRestore={(membershipId) => {
          remove.reset();
          restore.mutate(membershipId, {
            onSuccess: (member) => toast.notify(t("crew.toast.reinstated", { name: member.display_name })),
          });
        }}
        onDelete={(membershipId) => {
          restore.reset();
          remove.mutate(membershipId, { onSuccess: () => toast.notify(t("crew.toast.deleted")) });
        }}
        archivingId={archive.isPending ? (archive.variables ?? null) : null}
        restoringId={restore.isPending ? (restore.variables ?? null) : null}
        deletingId={remove.isPending ? (remove.variables ?? null) : null}
        archiveError={
          archive.isError && archive.variables
            ? { membershipId: archive.variables, message: describeError(archive.error, "mutation").message }
            : null
        }
        removedError={removedError}
        onRetry={() => void roster.refetch()}
      />
      {view && view.unrecognised.length > 0 ? (
        <Card className="border-warning-line bg-warning-surface p-4">
          <Text className="text-sm leading-6 text-text-secondary">
            <Text className="font-semibold text-warning-text">
              {view.unrecognised.length} {view.unrecognised.length === 1 ? "person" : "people"} {t("screens.weCannotDescribe")}{" "}
            </Text>
            {t("crew.screen.unrecognisedBody")}
          </Text>
        </Card>
      ) : null}
      <CrewMemberForm
        open={isAdding}
        onOpenChange={(open) => {
          setIsAdding(open);
          if (!open) setPhone("");
        }}
        onPhoneChange={setPhone}
        probableDuplicate={duplicateRow}
        pending={add.isPending}
        submitError={add.isError ? describeError(add.error, "mutation").message : null}
        onSubmit={(input) => {
          setPhone(input.phoneE164);
          add.mutate(
            {
              display_name: input.displayName,
              phone_e164: input.phoneE164,
              is_supervisor: input.isSupervisor,
              gender: input.gender,
            },
            { onSuccess: announce },
          );
        }}
      />
      <CrewMemberEditForm
        key={editingId ?? "none"}
        row={editingRow}
        open={editingRow !== null}
        onOpenChange={(open) => {
          if (!open) {
            update.reset();
            setEditingId(null);
          }
        }}
        pending={update.isPending}
        submitError={update.isError ? describeError(update.error, "mutation").message : null}
        onSubmit={(membershipId, patch) => {
          update.mutate(
            { membershipId, patch },
            {
              onSuccess: (member) => {
                toast.notify(t("crew.toast.updated", { name: member.display_name }));
                setEditingId(null);
              },
            },
          );
        }}
      />
    </ScrollView>
  );
}
