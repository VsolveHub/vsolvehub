import { ApiRequestError } from "@vsolve/api-client";
import { useMobileLogout } from "@vsolve/mobile-core";
import {
  accountClosedMessage,
  DELETION_BEFORE_CONFIRM_MESSAGE,
  DELETION_CANCELLED_MESSAGE,
  DELETION_OPEN_WORK_MESSAGE,
  describeError,
  pendingDeletionMessage,
} from "@vsolve/query/native";
import { Badge, Button, Dialog, ErrorState, Skeleton, Text } from "@vsolve/mobile-ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import {
  isRequestOpen,
  useCreatePrivacyRequest,
  usePrivacyRequests,
  type PrivacyRequest,
  type PrivacyRequestKind,
  type PrivacyStatus,
} from "@/features/account/queries";
import { AccountNote, formatDate, formatDateTime } from "./account-kit";
import { AccountPageShell, AccountSection } from "./account-page-shell";

/**
 * Privacy, the website's screen: consents first (the record), then the requests you can make
 * about your data. Status is read from the server, never derived. Filing a deletion closes the
 * account at once, so a success is followed by the date and a sign-out.
 */

const RECORDED_WHEN = [
  {
    title: "When you sign in",
    body: "Signing in records that you accepted the Terms & Conditions and Privacy Policy, as they stood that day.",
  },
  {
    title: "When you confirm or pay for a booking",
    body: "Confirming a booking, or paying for visits or a crew, records that you accepted the terms named beside the button, including the terms for that kind of service.",
  },
  {
    title: "When an agent books for you",
    body: "If someone from Vsolve Hub books on a call with you, we cannot complete it without your consent on record first.",
  },
];

const KIND_COPY: Record<PrivacyRequestKind, { label: string; description: string }> = {
  ACCESS: {
    label: "Get a copy of my data",
    description:
      "We put together everything held against your account — your bookings, addresses, payments and the consents on record — and send it to you.",
  },
  ERASURE: {
    label: "Delete my account",
    description:
      "Your Customer account closes now and is deleted after 30 days. A Partner account on the same number is not affected. Sign in again before then to keep it. Invoices and payment records that tax and consumer law require are kept, without your name.",
  },
};

const STATUS_TONE: Record<PrivacyStatus, "info" | "warning" | "success" | "danger"> = {
  RECEIVED: "info",
  IN_REVIEW: "warning",
  COMPLETED: "success",
  REJECTED: "danger",
  CANCELLED: "info",
};

const STATUS_LABEL: Record<PrivacyStatus, string> = {
  RECEIVED: "Received",
  IN_REVIEW: "In review",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

const STATUS_MEANING: Record<PrivacyStatus, string> = {
  RECEIVED: "We have your request and will start on it.",
  IN_REVIEW: "Someone is working through it now.",
  COMPLETED: "Finished. Check your messages for what we sent.",
  REJECTED: "We could not act on this one. Contact support and we will explain why.",
  CANCELLED: DELETION_CANCELLED_MESSAGE,
};

function ConsentReceipts() {
  return (
    <View>
      <View className="gap-3">
        {RECORDED_WHEN.map((item) => (
          <View key={item.title} className="rounded-card border border-line bg-surface-sunken p-4">
            <Text className="text-sm font-semibold text-text">{item.title}</Text>
            <Text className="mt-1 text-sm text-text-secondary">{item.body}</Text>
          </View>
        ))}
      </View>
      <View className="mt-4">
        <AccountNote>
          Your consent record is held on our side and is not shown here yet. Ask for a copy of your data below and it
          comes with the rest of your account.
        </AccountNote>
      </View>
    </View>
  );
}

function RequestRow({ privacyRequest, isLast }: { privacyRequest: PrivacyRequest; isLast: boolean }) {
  return (
    <View
      className={`flex-row flex-wrap items-start justify-between gap-x-4 gap-y-2 py-4 ${
        isLast ? "" : "border-b border-line"
      }`}
    >
      <View className="min-w-0 max-w-prose flex-1">
        <Text className="text-sm font-semibold text-text">
          {KIND_COPY[privacyRequest.kind]?.label ?? privacyRequest.kind}
        </Text>
        <Text className="mt-0.5 text-sm text-text-secondary">{STATUS_MEANING[privacyRequest.status]}</Text>
        <Text className="mt-1 text-xs text-text-muted">
          Asked for {formatDateTime(privacyRequest.requested_at)}
          {privacyRequest.completed_at ? ` · Finished ${formatDateTime(privacyRequest.completed_at)}` : ""}
        </Text>
      </View>
      <Badge tone={STATUS_TONE[privacyRequest.status]}>{STATUS_LABEL[privacyRequest.status]}</Badge>
    </View>
  );
}

function PrivacyRequests() {
  const router = useRouter();
  const requestsQuery = usePrivacyRequests();
  const createRequest = useCreatePrivacyRequest();
  const signOut = useMobileLogout("/login");
  const [signingOut, setSigningOut] = useState(false);
  const [confirming, setConfirming] = useState<PrivacyRequestKind | null>(null);
  // Set once a deletion is filed: the account is closed, so the person is told the date and
  // signed out from here.
  const [closedUntil, setClosedUntil] = useState<string | null>(null);

  const requests = requestsQuery.data ?? [];
  const hasOpenWork =
    createRequest.error instanceof ApiRequestError && createRequest.error.code === "account_deletion_open_work";

  function openRequestOf(kind: PrivacyRequestKind): PrivacyRequest | undefined {
    return requests.find((item) => item.kind === kind && isRequestOpen(item));
  }

  async function file(kind: PrivacyRequestKind) {
    try {
      const created = await createRequest.mutateAsync(kind);
      setConfirming(null);
      if (kind === "ERASURE") setClosedUntil(created.scheduled_for ?? created.requested_at);
    } catch {
      // The dialog stays open and shows the reason.
    }
  }

  async function doSignOut() {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  }

  if (requestsQuery.isPending) return <Skeleton className="h-40 w-full" />;

  if (requestsQuery.isError) {
    return (
      <ErrorState
        title="We could not load your privacy requests"
        message={describeError(requestsQuery.error, "read").message}
        actionLabel="Try again"
        onAction={() => void requestsQuery.refetch()}
        reference={describeError(requestsQuery.error, "read").reference}
      />
    );
  }

  return (
    <View>
      <View className="gap-3 sm:flex-row">
        {(Object.keys(KIND_COPY) as PrivacyRequestKind[]).map((kind) => {
          const open = openRequestOf(kind);
          return (
            <View
              key={kind}
              className="justify-between rounded-card border border-line bg-surface-sunken p-4 sm:flex-1"
            >
              <View>
                <Text className="text-sm font-semibold text-text">{KIND_COPY[kind].label}</Text>
                <Text className="mt-1 text-sm text-text-secondary">{KIND_COPY[kind].description}</Text>
              </View>
              <View className="mt-4 items-start">
                <Button
                  variant={kind === "ERASURE" ? "outline" : "secondary"}
                  disabled={Boolean(open)}
                  onPress={() => setConfirming(kind)}
                >
                  {KIND_COPY[kind].label}
                </Button>
                {open ? (
                  <Text className="mt-2 text-xs text-text-muted">
                    {kind === "ERASURE"
                      ? pendingDeletionMessage(open)
                      : `Already asked for on ${formatDate(open.requested_at)}. We will come back to you.`}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>

      <View className="mt-6">
        <Text className="text-sm font-semibold text-text">Requests you have made</Text>
        {requests.length === 0 ? (
          <Text className="mt-2 text-sm text-text-secondary">
            You have not asked for anything yet. Requests you make will be listed here with their progress.
          </Text>
        ) : (
          <View className="mt-1">
            {requests.map((privacyRequest, index) => (
              <RequestRow key={privacyRequest.id} privacyRequest={privacyRequest} isLast={index === requests.length - 1} />
            ))}
          </View>
        )}
      </View>

      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open && !createRequest.isPending) {
            setConfirming(null);
            createRequest.reset();
          }
        }}
        title={confirming ? KIND_COPY[confirming].label : ""}
        description={
          confirming === "ERASURE"
            ? "Your Customer account closes now: you are signed out of it everywhere. We delete it 30 days later, unless you sign in again before then. A Partner account on this number stays."
            : "We will put your data together and send it to you."
        }
        dismissable={!createRequest.isPending}
        footer={
          <View className="flex-row items-center justify-end gap-2">
            <Button
              variant="ghost"
              onPress={() => {
                setConfirming(null);
                createRequest.reset();
              }}
              disabled={createRequest.isPending}
            >
              Cancel
            </Button>
            <Button
              variant={confirming === "ERASURE" ? "danger" : "primary"}
              onPress={() => confirming && void file(confirming)}
              loading={createRequest.isPending}
              loadingLabel="Sending your request"
            >
              {confirming === "ERASURE" ? "Delete my account" : "Request my data"}
            </Button>
          </View>
        }
      >
        <Text className="text-sm text-text-secondary">
          {confirming === "ERASURE"
            ? DELETION_BEFORE_CONFIRM_MESSAGE
            : "This usually takes a few days. We will message you when it is ready."}
        </Text>
        {createRequest.isError ? (
          <Text accessibilityRole="alert" className="mt-3 text-sm font-medium text-danger-text">
            {hasOpenWork ? DELETION_OPEN_WORK_MESSAGE : describeError(createRequest.error, "mutation").message}
          </Text>
        ) : null}
        {hasOpenWork ? (
          <View className="mt-2 items-start">
            <Button
              variant="outline"
              onPress={() => {
                setConfirming(null);
                createRequest.reset();
                router.push("/activity");
              }}
            >
              View my bookings
            </Button>
          </View>
        ) : null}
      </Dialog>

      <Dialog
        open={closedUntil !== null}
        onOpenChange={() => void doSignOut()}
        title="Your account is closed"
        footer={
          <Button onPress={() => void doSignOut()} loading={signingOut} loadingLabel="Signing out">
            Sign out
          </Button>
        }
      >
        <Text className="text-sm text-text-secondary">
          {closedUntil ? accountClosedMessage(closedUntil) : null}
        </Text>
      </Dialog>
    </View>
  );
}

export function PrivacyScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const requests = usePrivacyRequests();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await requests.refetch();
    setRefreshing(false);
  };

  const sections = (
    <View className="gap-6">
      <AccountSection title="Consents" description="What you have agreed to, and when we record it.">
        <ConsentReceipts />
      </AccountSection>
      <AccountSection title="Your data" description="Ask for a copy of what we hold, or ask us to delete it.">
        <PrivacyRequests />
      </AccountSection>
    </View>
  );

  if (embedded) return sections;
  return (
    <AccountPageShell activeTab="privacy" onRefresh={onRefresh} refreshing={refreshing}>
      {sections}
    </AccountPageShell>
  );
}
