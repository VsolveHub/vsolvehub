import { describeError, useRevokeSession, useSessionDevices, type UserSession } from "@vsolve/query/native";
import { getApiClient, useMobileLogout } from "@vsolve/mobile-core";
import { Badge, Button, Dialog, EmptyState, ErrorState, Skeleton, Text } from "@vsolve/mobile-ui";
import { useState } from "react";
import { View } from "react-native";

import { formatDateTime } from "./account-kit";
import { AccountPageShell, AccountSection } from "./account-page-shell";

/**
 * Signed-in devices, the website's `session-list.tsx`. Revoking your own session is a sign-out,
 * so it is set apart and its confirmation says what will happen; a failed revoke keeps the
 * dialog open with the reason, because closing it would claim the session ended.
 */

function deviceName(session: UserSession): string {
  return session.device_label?.trim() || "Unrecognised device";
}

function SessionRow({ session, onRevoke, isLast }: { session: UserSession; onRevoke: () => void; isLast: boolean }) {
  return (
    <View
      className={`flex-row flex-wrap items-start justify-between gap-x-4 gap-y-3 py-4 ${
        isLast ? "" : "border-b border-line"
      }`}
    >
      <View className="min-w-0 flex-1">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-sm font-semibold text-text">{deviceName(session)}</Text>
          {session.is_current ? <Badge tone="info">This device</Badge> : null}
          {session.active_role ? <Badge tone="neutral">{`Acting as ${session.active_role}`}</Badge> : null}
        </View>
        <Text className="mt-1 text-xs text-text-muted">
          Signed in {formatDateTime(session.created_at)} · Last used {formatDateTime(session.last_seen_at)}
        </Text>
        <Text className="text-xs text-text-muted">Ends {formatDateTime(session.expires_at)}</Text>
      </View>

      <Button variant={session.is_current ? "outline" : "ghost"} onPress={onRevoke}>
        {session.is_current ? "Sign out here" : "End session"}
      </Button>
    </View>
  );
}

function SessionList() {
  const api = getApiClient();
  const sessionsQuery = useSessionDevices(api);
  const revokeSession = useRevokeSession(api);
  const signOut = useMobileLogout();
  const [confirming, setConfirming] = useState<UserSession | null>(null);

  async function confirmRevoke() {
    if (!confirming) return;
    try {
      await revokeSession.mutateAsync({ sessionId: confirming.id, isCurrent: confirming.is_current });
      setConfirming(null);
      if (confirming.is_current) void signOut();
    } catch {
      // Kept open with the reason.
    }
  }

  if (sessionsQuery.isPending) {
    return (
      <View className="gap-3">
        {Array.from({ length: 2 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full" />
        ))}
      </View>
    );
  }

  if (sessionsQuery.isError) {
    return (
      <ErrorState
        title="We could not load your devices"
        message={describeError(sessionsQuery.error, "read").message}
        actionLabel="Try again"
        onAction={() => void sessionsQuery.refetch()}
        reference={describeError(sessionsQuery.error, "read").reference}
      />
    );
  }

  const sessions = sessionsQuery.data ?? [];

  if (sessions.length === 0) {
    return <EmptyState title="No other sessions" description="You are signed in on this device only." />;
  }

  // The current device first: it is the one being read from, and its action needs the most care.
  const ordered = [...sessions].sort((left, right) =>
    left.is_current === right.is_current ? 0 : left.is_current ? -1 : 1,
  );

  return (
    <View>
      <View>
        {ordered.map((session, index) => (
          <SessionRow
            key={session.id}
            session={session}
            isLast={index === ordered.length - 1}
            onRevoke={() => setConfirming(session)}
          />
        ))}
      </View>

      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open && !revokeSession.isPending) {
            setConfirming(null);
            revokeSession.reset();
          }
        }}
        title={confirming?.is_current ? "Sign out on this device?" : "End this session?"}
        description={
          confirming?.is_current
            ? "You will be signed out here straight away and will need to log in again."
            : "That device will be signed out. Anything in progress there stops."
        }
        dismissable={!revokeSession.isPending}
        footer={
          <View className="flex-row items-center justify-end gap-2">
            <Button
              variant="ghost"
              onPress={() => {
                setConfirming(null);
                revokeSession.reset();
              }}
              disabled={revokeSession.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onPress={() => void confirmRevoke()}
              loading={revokeSession.isPending}
              loadingLabel="Ending session"
            >
              {confirming?.is_current ? "Sign out" : "End session"}
            </Button>
          </View>
        }
      >
        {confirming ? (
          <View className="rounded-control border border-line bg-surface-sunken px-3 py-2.5">
            <Text className="text-sm font-semibold text-text">{deviceName(confirming)}</Text>
            <Text className="mt-0.5 text-xs text-text-muted">Last used {formatDateTime(confirming.last_seen_at)}</Text>
          </View>
        ) : null}
        {revokeSession.isError ? (
          <Text accessibilityRole="alert" className="mt-3 text-sm font-medium text-danger-text">
            {describeError(revokeSession.error, "mutation").message}
          </Text>
        ) : null}
      </Dialog>
    </View>
  );
}

export function SessionsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const sessionsQuery = useSessionDevices(getApiClient());
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await sessionsQuery.refetch();
    setRefreshing(false);
  };

  const section = (
    <AccountSection
      title="Signed-in devices"
      description="Every device signed in to this account. End any you do not recognise."
    >
      <SessionList />
    </AccountSection>
  );

  if (embedded) return section;
  return (
    <AccountPageShell activeTab="devices" onRefresh={onRefresh} refreshing={refreshing}>
      {section}
    </AccountPageShell>
  );
}
