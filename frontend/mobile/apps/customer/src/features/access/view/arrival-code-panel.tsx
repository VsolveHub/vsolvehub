// Ported from frontend/apps/customer/features/access/view/arrival-code-panel.tsx
import { Button, Readout, Text } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";
import { useState } from "react";
import { Pressable, View } from "react-native";

import type { VisitArrivalCode } from "../queries";
import { AccessRefusal } from "./access-refusal";

/**
 * The code the Customer reads out when the professional arrives — covered until they choose to
 * show it, so a glance at the phone in a hallway does not hand it over.
 */
export interface ArrivalCodePanelProps {
  code: VisitArrivalCode | null;
  isLoading: boolean;
  onIssue: () => void;
  isIssuing: boolean;
  issueError: unknown;
  supportAction?: ReactNode;
  className?: string;
}

export function ArrivalCodePanel({
  code,
  isLoading,
  onIssue,
  isIssuing,
  issueError,
  supportAction,
  className = "",
}: ArrivalCodePanelProps) {
  const [revealed, setRevealed] = useState(false);

  if (isLoading) return null;
  if (code === null || (code.code === null && !code.can_issue)) return null;

  return (
    <View className={`rounded-card border border-action-line bg-action-surface p-4 ${className}`.trim()}>
      <Text accessibilityRole="header" className="text-sm font-semibold text-text">
        Arrival code
      </Text>

      {code.code !== null ? (
        revealed ? (
          <Readout
            label="Read this out when they arrive"
            value={code.code}
            spaced
            size="lg"
            announce={`Arrival code: ${code.code.split("").join(" ")}`}
            caption={expiryCaption(code)}
            className="mt-2"
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show code"
            onPress={() => setRevealed(true)}
            className="relative mt-2 w-full flex-row items-center gap-3 overflow-hidden rounded-plate border border-action-line bg-surface p-4 pl-5"
          >
            {/* The same orange rule the revealed plate carries. */}
            <View className="absolute bottom-0 left-0 top-0 w-1 bg-action" />
            <View className="min-w-0 flex-1 gap-1">
              <Text className="text-xs font-bold uppercase tracking-[1px] text-text-secondary">
                Show only when they are with you
              </Text>
              <Text className="text-3xl font-bold leading-none tracking-[6px] text-warm-300">
                ••••••
              </Text>
            </View>
            <View className="shrink-0 rounded-control bg-action px-4 py-2.5">
              <Text className="text-sm font-extrabold text-action-text">Show code</Text>
            </View>
          </Pressable>
        )
      ) : (
        <Text className="mt-2 text-sm leading-6 text-text-secondary">
          Your code has expired. Get a new one when the professional arrives — there is no rush to
          do it before then.
        </Text>
      )}

      {code.can_issue ? (
        <View className="mt-3 flex-row">
          <Button
            size="sm"
            variant="outline"
            onPress={onIssue}
            loading={isIssuing}
            loadingLabel="Getting a code"
          >
            {code.code === null ? "Get a code" : "Get a new code"}
          </Button>
        </View>
      ) : null}

      <View className="mt-3">
        <AccessRefusal error={issueError} attempting="get an arrival code" supportAction={supportAction} />
      </View>
    </View>
  );
}

function expiryCaption(code: VisitArrivalCode): string | undefined {
  if (code.expires_at === null) return undefined;
  const expires = new Date(code.expires_at);
  if (Number.isNaN(expires.getTime())) return undefined;
  if (expires.getTime() <= new Date(code.server_now).getTime()) {
    return "This code has expired";
  }
  return `Works until ${expires.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}
