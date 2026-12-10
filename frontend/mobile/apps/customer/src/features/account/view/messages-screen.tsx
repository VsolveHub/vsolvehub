import { describeError } from "@vsolve/query/native";
import { useSetWhatsAppUpdates, useWhatsAppUpdates } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Badge, Button, EmptyState, ErrorState, Skeleton, Text } from "@vsolve/mobile-ui";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MessageCircle, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, Switch, View } from "react-native";

import {
  useCommunicationPreferences,
  useSetCommunicationPreference,
  type CommunicationPreference,
  type PreferenceChannel,
} from "@/features/account/queries";
import { AccountNote, formatDateTime } from "./account-kit";
import { AccountPageShell, AccountSection } from "./account-page-shell";
import { PushPreferencesSection } from "./push-preferences-screen";
import { SITE_COLORS } from "@/lib/site-colors";

/**
 * Message settings, the website's screen: the WhatsApp card, one switch per purpose and channel
 * the server holds, and the push settings underneath. Only rows the server holds are shown; the
 * copy below is presentation for purposes we know, never a source of truth.
 */
const PURPOSE_COPY: Record<string, { label: string; description: string }> = {
  "booking-updates": {
    label: "Booking updates",
    description: "Confirmations, technician assignment and arrival messages.",
  },
  "assisted-booking": {
    label: "Assisted booking",
    description: "Messages about bookings an agent makes with you on a call.",
  },
  marketing: {
    label: "Offers and promotions",
    description: "Discounts and new services. Never about a booking in progress.",
  },
  reminders: {
    label: "Reminders",
    description: "Nudges before a visit and when a service is due again.",
  },
  "whatsapp-updates": {
    label: "WhatsApp updates",
    description:
      "Confirmations, payments and anything that needs your answer, on WhatsApp. Turning this off stops every WhatsApp message.",
  },
};

const CHANNEL_LABEL: Record<PreferenceChannel, string> = {
  SMS: "SMS",
  EMAIL: "Email",
  PUSH: "Push",
  WHATSAPP: "WhatsApp",
};

function humanise(slug: string): string {
  return slug
    .split(/[-_]/)
    .filter(Boolean)
    .map((word, index) => (index === 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

const DISMISSED_KEY = "vsh_whatsapp_updates_prompt_dismissed";

/** Asks once for WhatsApp updates. Gone once they are on; the switch to undo it is in the list. */
function WhatsAppUpdatesPrompt() {
  const choice = useWhatsAppUpdates();
  const save = useSetWhatsAppUpdates();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    void AsyncStorage.getItem(DISMISSED_KEY)
      .then((value) => setDismissed(value === "1"))
      .catch(() => setDismissed(false));
  }, []);

  if (choice.isPending || choice.data === true || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    void AsyncStorage.setItem(DISMISSED_KEY, "1").catch(() => undefined);
  };

  return (
    <View
      accessibilityLabel="WhatsApp updates"
      className="relative mb-4 rounded-card border border-navy-950/10 bg-white p-4 shadow-sm sm:p-5"
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        onPress={dismiss}
        hitSlop={8}
        className="absolute right-3.5 top-3.5 z-10 size-7 items-center justify-center rounded-lg active:bg-slate-100"
      >
        <X size={16} color={SITE_COLORS["icon-faint"]} />
      </Pressable>
      <View className="flex-row items-start gap-4">
        <View className="size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-600">
          <MessageCircle size={20} color={COLOR_TOKENS.white} />
        </View>
        <View className="min-w-0 flex-1 gap-1.5 pr-6">
          <Text className="text-sm font-bold text-slate-900 sm:text-base">Get updates on WhatsApp</Text>
          <Text className="text-xs text-slate-600 sm:text-sm">
            We&apos;ll message your registered mobile number when a booking is confirmed, when money moves, and when
            something needs your answer. Turn it off any time in Message settings.
          </Text>
          {save.isError ? (
            <Text accessibilityRole="alert" className="text-xs text-red-700">
              {describeError(save.error, "mutation").message}
            </Text>
          ) : null}
          <View className="flex-row flex-wrap items-center gap-2 pt-2">
            <Button
              size="sm"
              loading={save.isPending}
              onPress={() => save.mutate({ enabled: true, source: "settings" })}
            >
              Turn on WhatsApp updates
            </Button>
            <Button variant="ghost" size="sm" onPress={dismiss}>
              Not now
            </Button>
          </View>
        </View>
      </View>
    </View>
  );
}

function PreferenceRow({
  preference,
  onToggle,
  isSaving,
  error,
  isLast,
}: {
  preference: CommunicationPreference;
  onToggle: (next: boolean) => void;
  isSaving: boolean;
  error: unknown;
  isLast: boolean;
}) {
  const copy = PURPOSE_COPY[preference.purpose];
  const label = copy?.label ?? humanise(preference.purpose);
  const isEnabled = preference.is_enabled ?? false;
  const channel = CHANNEL_LABEL[preference.channel] ?? preference.channel;

  return (
    <View
      className={`flex-row flex-wrap items-start justify-between gap-x-4 gap-y-3 py-4 ${
        isLast ? "" : "border-b border-line"
      }`}
    >
      <View className="min-w-0 max-w-prose flex-1">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-sm font-semibold text-text">{label}</Text>
          <Badge tone="neutral">{channel}</Badge>
        </View>
        {copy ? <Text className="mt-0.5 text-sm text-text-secondary">{copy.description}</Text> : null}
        {preference.updated_at ? (
          <Text className="mt-1 text-xs text-text-muted">Last changed {formatDateTime(preference.updated_at)}</Text>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" className="mt-1.5 text-sm font-medium text-danger-text">
            {describeError(error, "mutation").message}
          </Text>
        ) : null}
      </View>

      <View className="shrink-0 flex-row items-center gap-2">
        <Text className="text-sm text-text-secondary">{isEnabled ? "On" : "Off"}</Text>
        <Switch
          value={isEnabled}
          disabled={isSaving}
          onValueChange={onToggle}
          accessibilityLabel={`${label} by ${channel}`}
        />
      </View>
    </View>
  );
}

function CommunicationPreferences() {
  const preferencesQuery = useCommunicationPreferences();
  const setPreference = useSetCommunicationPreference();
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  const keyOf = (preference: Pick<CommunicationPreference, "channel" | "purpose">) =>
    `${preference.channel}:${preference.purpose}`;

  if (preferencesQuery.isPending) {
    return (
      <View className="gap-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-16 w-full" />
        ))}
      </View>
    );
  }

  if (preferencesQuery.isError) {
    return (
      <ErrorState
        title="We could not load your message settings"
        message={describeError(preferencesQuery.error, "read").message}
        actionLabel="Try again"
        onAction={() => void preferencesQuery.refetch()}
        reference={describeError(preferencesQuery.error, "read").reference}
      />
    );
  }

  const preferences = preferencesQuery.data ?? [];

  if (preferences.length === 0) {
    return (
      <EmptyState
        title="No message settings yet"
        description="Nothing has been set for this account. Messages about a booking in progress — confirmation, who is coming, when they arrive — are part of the service and are always sent."
      />
    );
  }

  return (
    <View>
      <View>
        {preferences.map((preference, index) => {
          const key = keyOf(preference);
          return (
            <PreferenceRow
              key={key}
              preference={preference}
              isLast={index === preferences.length - 1}
              isSaving={pendingKey === key && setPreference.isPending}
              error={pendingKey === key && setPreference.isError ? setPreference.error : null}
              onToggle={(next) => {
                setPendingKey(key);
                // Not optimistic: the switch is a promise about what reaches someone's phone.
                setPreference.mutate({ channel: preference.channel, purpose: preference.purpose, isEnabled: next });
              }}
            />
          );
        })}
      </View>

      <View className="mt-5">
        <AccountNote>
          Messages about a booking in progress are part of the service and are always sent, whatever is set here.
        </AccountNote>
      </View>
    </View>
  );
}

export function MessagesScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const preferences = useCommunicationPreferences();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await preferences.refetch();
    setRefreshing(false);
  };

  const section = (
    <AccountSection title="Messages" description="Choose what we send you, and where it goes.">
      <WhatsAppUpdatesPrompt />
      <CommunicationPreferences />
      <PushPreferencesSection />
    </AccountSection>
  );

  if (embedded) return section;
  return (
    <AccountPageShell activeTab="messages" onRefresh={onRefresh} refreshing={refreshing}>
      {section}
    </AccountPageShell>
  );
}
