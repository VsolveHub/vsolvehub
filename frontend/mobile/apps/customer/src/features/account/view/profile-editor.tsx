import { describeError } from "@vsolve/query/native";
import { Button, ErrorState, Field, Input, Skeleton, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

import {
  useCustomerProfile,
  useUpdateCustomerProfile,
  type CustomerProfile,
  type CustomerProfileUpdate,
} from "@/features/account/queries";
import { AccountPageShell } from "./account-page-shell";

/**
 * Edit profile, the website's screen (`profile-editor.tsx` and `personal-details-form.tsx`): the
 * "Your identity" band and the personal details form, in the website's words.
 */

function PersonalDetailsForm({
  profile,
  onSave,
  isSaving,
  error,
}: {
  profile: CustomerProfile;
  onSave: (update: CustomerProfileUpdate) => void;
  isSaving: boolean;
  error: unknown;
}) {
  const [fullName, setFullName] = useState(profile.full_name ?? "");
  const [displayName, setDisplayName] = useState(profile.display_name ?? "");
  const [email, setEmail] = useState(profile.email ?? "");
  const [nameError, setNameError] = useState<string | undefined>();

  function handleSubmit() {
    const cleanName = fullName.trim().replace(/\s+/g, " ");
    if (cleanName.length < 2) {
      setNameError("Enter the name you want printed on your receipts.");
      return;
    }
    setNameError(undefined);
    onSave({
      full_name: cleanName,
      display_name: displayName.trim().replace(/\s+/g, " "),
      email: email.trim(),
    });
  }

  return (
    <View>
      <View className="gap-5">
        <Field label="Full name" description="Printed on bookings and receipts." required error={nameError}>
          <Input value={fullName} maxLength={150} autoComplete="name" onChangeText={setFullName} />
        </Field>
        <Field label="Preferred name" description="Used when we address you in V Solve Hub.">
          <Input value={displayName} maxLength={100} autoComplete="nickname" onChangeText={setDisplayName} />
        </Field>
        <Field label="Email" description="For receipts and important booking updates.">
          <Input
            value={email}
            maxLength={254}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            onChangeText={setEmail}
          />
        </Field>
      </View>

      <View className="mt-5 gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
        <Text className="text-sm font-medium text-text-secondary sm:flex-1">
          {profile.phone_number} remains your verified sign-in number.
        </Text>
        <Button loading={isSaving} loadingLabel="Saving your profile" onPress={handleSubmit}>
          Save profile
        </Button>
      </View>

      {error !== null && error !== undefined ? (
        <View className="mt-4">
          <ErrorState title="We could not save your profile" message={describeError(error, "mutation").message} inline />
        </View>
      ) : null}
    </View>
  );
}

const USES = [
  { path: "M6 7h12v13H6V7Zm3 0V5h6v2m-6 5h6", label: "Bookings" },
  { path: "M7 3h10v18l-2-1-3 1-3-1-2 1V3Zm3 6h4m-4 4h4", label: "Receipts" },
  { path: "M5 13a7 7 0 0 1 14 0v5h-3v-5m-8 5H5v-5m3 6c1 2 5 2 7 0", label: "Support" },
];

export function ProfileEditor({
  embedded = false,
  onDone,
}: {
  embedded?: boolean;
  onDone?: () => void;
} = {}) {
  const profile = useCustomerProfile();
  const update = useUpdateCustomerProfile();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await profile.refetch();
    setRefreshing(false);
  };

  let body;
  if (profile.isPending) {
    body = (
      <View className="gap-3">
        <Text className="sr-only h-0 w-0">Loading your personal details</Text>
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-72 w-full" />
      </View>
    );
  } else if (profile.isError || profile.data === undefined) {
    body = (
      <ErrorState
        title="We could not load your profile"
        message="Your details are still safe. Try loading them again."
        actionLabel="Try again"
        onAction={() => void profile.refetch()}
      />
    );
  } else {
    const data = profile.data;
    body = (
      <View className="gap-5">
        <View className="bg-navy-900 px-5 py-5 sm:px-6">
          <Text className="text-xs font-bold uppercase text-navy-200">Your identity</Text>
          <Text className="mt-1 text-xl font-extrabold text-white">One name, carried through the job</Text>
          <View accessibilityLabel="Where your name is used" className="mt-4 flex-row gap-2">
            {USES.map((use) => (
              <View key={use.label} className="min-h-16 flex-1 items-center justify-center border-t border-navy-600 px-1 pt-3">
                <Svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="#FF6B00" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                  <Path d={use.path} />
                </Svg>
                <Text className="mt-1 text-xs font-bold text-navy-100">{use.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-6">
          <Text className="text-lg font-extrabold text-text">Personal details</Text>
          <Text className="mt-1 text-sm text-text-secondary">Keep the details attached to your bookings accurate.</Text>
          <View className="mt-5">
            <PersonalDetailsForm
              key={`${data.full_name}:${data.display_name}:${data.email}`}
              profile={data}
              onSave={(input) => update.mutate(input, { onSuccess: () => onDone?.() })}
              isSaving={update.isPending}
              error={update.error}
            />
          </View>
        </View>
      </View>
    );
  }

  if (embedded) return <View className="min-w-0 flex-1">{body}</View>;
  return (
    <AccountPageShell activeTab="profile" onRefresh={onRefresh} refreshing={refreshing}>
      {body}
    </AccountPageShell>
  );
}
