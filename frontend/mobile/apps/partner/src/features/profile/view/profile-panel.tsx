// Ported from frontend/apps/partner/features/profile/view/profile-panel.tsx
import { describeError } from "@vsolve/query/native";
import { Button, Card, Dialog, ErrorState, Input, Skeleton, Text, useT } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";

import { isNoProfileYet, usePartnerProfile, useUpdatePartnerProfile } from "../queries";

const APPROVAL_COPY: Record<string, { title: string; body: string }> = {
  APPROVED: {
    title: "You can take jobs",
    body: "Your account is approved. Go online to start getting offers.",
  },
  SUBMITTED: {
    title: "We are checking your details",
    body: "Nothing to do right now. We will tell you as soon as this is done.",
  },
  UNDER_REVIEW: {
    title: "We are checking your details",
    body: "Nothing to do right now. We will tell you as soon as this is done.",
  },
  CHANGES_REQUIRED: {
    title: "We need something from you",
    body: "Open your application to see what to fix. You cannot get jobs until this is done.",
  },
  DRAFT: {
    title: "Your application is not finished",
    body: "Finish it to start getting jobs.",
  },
  REJECTED: {
    title: "This account cannot take jobs",
    body: "Contact support if you think this is wrong.",
  },
};

export function ProfilePanel() {
  const t = useT();
  const router = useRouter();
  const profileQuery = usePartnerProfile();
  const updateName = useUpdatePartnerProfile();
  const [isEditingName, setIsEditingName] = useState(false);
  const [name, setName] = useState("");

  if (profileQuery.isPending) {
    return (
      <View className="gap-4 px-4 py-6">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
      </View>
    );
  }
  if (profileQuery.isError) {
    if (isNoProfileYet(profileQuery.error)) {
      return (
        <ErrorState
          title={t("me.profile.noProfileTitle")}
          message={t("me.profile.noProfileMessage")}
          actionLabel={t("me.profile.openApplication")}
          onAction={() => router.push("/apply")}
        />
      );
    }
    return (
      <ErrorState
        title={t("me.profile.loadErrorTitle")}
        message={describeError(profileQuery.error, "read").message}
        actionLabel={t("common.tryAgain")}
        onAction={() => void profileQuery.refetch()}
      />
    );
  }

  const profile = profileQuery.data;
  const status = profile.approval_status ? (APPROVAL_COPY[profile.approval_status] ?? null) : null;

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 px-4 py-6">
      <Card className="flex-row items-center gap-4 bg-navy-900 p-5">
        <View className="h-16 w-16 items-center justify-center rounded-[20px] bg-navy-500">
          <Text className="text-2xl font-bold text-white">{profile.display_name.charAt(0).toUpperCase() || "P"}</Text>
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-lg font-bold text-white">{profile.display_name}</Text>
          <Text className="mt-0.5 text-sm text-white">{profile.phone_number}</Text>
        </View>
        <Button
          variant="outline"
          onPress={() => {
            setName(profile.display_name);
            setIsEditingName(true);
          }}
        >
          {t("common.edit")}
        </Button>
      </Card>
      <Text className="px-1 text-xs text-text-secondary">
        {t("me.profile.phoneChangeNote")}
      </Text>
      {status ? (
        <View className="rounded-card border border-line bg-surface p-5">
          <Text className="text-base font-bold text-text">{status.title}</Text>
          <Text className="mt-1 text-sm text-text-secondary">{status.body}</Text>
        </View>
      ) : null}
      <Card className="gap-4 p-5">
        <Fact label={t("apply.requirements.skills")} value={profile.skills.length === 0 ? "Not set yet" : profile.skills.join(", ")} />
        <Fact label={t("apply.steps.areas")} value={profile.service_areas.length === 0 ? "Not set yet" : profile.service_areas.join(", ")} />
        <Fact
          label={t("me.profile.withUsSinceLabel")}
          value={new Date(profile.member_since).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        />
        <Fact label={t("me.profile.gettingPaidLabel")} value={profile.has_payout_account ? "Your bank account is ready" : "No payout account yet"} />
      </Card>
      <Dialog
        open={isEditingName}
        onOpenChange={setIsEditingName}
        title={t("screens.theNameCustomersSee")}
        footer={
          <Button
            loading={updateName.isPending}
            loadingLabel={t("common.saving")}
            onPress={() => {
              updateName.mutate(name.trim(), { onSuccess: () => setIsEditingName(false) });
            }}
          >
            {t("common.save")}
          </Button>
        }
      >
        <Input value={name} onChangeText={setName} maxLength={120} />
        {updateName.isError ? (
          <Text className="mt-2 text-sm text-danger-text">{describeError(updateName.error, "mutation").message}</Text>
        ) : null}
      </Dialog>
    </ScrollView>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text className="text-xs font-semibold text-text-muted">{label}</Text>
      <Text className="mt-1 text-sm text-text">{value}</Text>
    </View>
  );
}
