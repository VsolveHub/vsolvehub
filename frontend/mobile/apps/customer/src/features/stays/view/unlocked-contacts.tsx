import { View, Linking, Pressable } from "react-native";

import { Link } from "expo-router";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAppStoreShop } from "@vsolve/mobile-core";
import { describeError, usePagedList } from "@vsolve/query/native";
import { Button, Dialog, EmptyState, ErrorState, Skeleton, Text, Textarea } from "@vsolve/mobile-ui";
import { Flag, MessageCircle, Phone } from "lucide-react-native";

import {
  MY_UNLOCKS_KEY,
  fetchMyUnlocksPage,
  flagUnlock,
  useContactBalance,
  useContactPlans,
  type MyStayUnlock,
} from "../contact-queries";
import { formatPhone, gstLine } from "../model";
import { ContactPackages } from "./contact-packages";

function dateText(value: string | null | undefined): string {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

/** The plan strip and every owner the customer unlocked, newest first. */
export function UnlockedContacts({ enabled }: { enabled: boolean }) {
  const balance = useContactBalance(enabled);
  const list = usePagedList(MY_UNLOCKS_KEY, fetchMyUnlocksPage, { enabled });
  const [flagging, setFlagging] = useState<MyStayUnlock | null>(null);
  // Someone with contacts left came for their owners; everyone else needs to know what a plan costs.
  const hasPlan = (balance.data?.plan_credits_remaining ?? 0) > 0;
  const plans = <ContactPlans enabled={enabled} />;

  return (
    <View className="gap-4">
      <ContactPackages enabled={enabled} />
      {balance.data ? (
        <View className="rounded-control border border-line bg-surface-sunken p-4 text-sm">
          <Text className="font-bold text-text">
            {balance.data.plan_credits_remaining > 0
              ? `${balance.data.plan_name || "Your plan"}: ${balance.data.plan_credits_remaining} contacts left`
              : `${balance.data.free_remaining} free ${balance.data.free_remaining === 1 ? "contact" : "contacts"} left`}
          </Text>
          {balance.data.plan_ends_at && balance.data.plan_credits_remaining > 0 ? (
            <Text className="text-xs text-text-secondary">
              Valid till {dateText(balance.data.plan_ends_at)}. Unused contacts end with the plan.
            </Text>
          ) : balance.data.plan_credits_remaining > 0 ? (
            <Text className="text-xs text-text-secondary">These contacts do not expire.</Text>
          ) : (
            <Text className="text-xs text-text-secondary">
              {balance.data.free_remaining > 0 ? "Your free contacts are used first. After that, pick a plan." : "Pick a plan to see more owners' numbers."}
            </Text>
          )}
        </View>
      ) : null}

      {hasPlan ? null : plans}

      {list.error ? (
        <ErrorState
          title="Could not load your contacts"
          message={list.error.message}
          actionLabel="Retry"
          onAction={() => list.refetch()}
        />
      ) : list.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : list.items.length === 0 ? (
        <EmptyState
          borderStyle="solid"
          title="No unlocked owners yet"
          description="Tap Contact Owner on a property to see the owner's number."
        />
      ) : (
        list.items.map((unlock) => <UnlockedCard key={unlock.id} unlock={unlock} onFlag={() => setFlagging(unlock)} />)
      )}
      {list.hasMore ? (
        <Button variant="secondary" loading={list.loadingMore} onPress={() => void list.loadMore()}>
          Load more
        </Button>
      ) : null}
      {hasPlan ? plans : null}
      <FlagDialog unlock={flagging} onClose={() => setFlagging(null)} />
    </View>
  );
}

/**
 * What each plan costs, before anyone runs out of free contacts. A plan is bought while unlocking
 * an owner, so there is one way on from here: choose a property.
 */
function ContactPlans({ enabled }: { enabled: boolean }) {
  const plans = useContactPlans(enabled);
  const shop = useAppStoreShop(enabled);
  const applePrice = (planId: string) => shop.find({ kind: "CONTACT_PLAN", plan_id: planId })?.displayPrice;
  if (plans.isLoading || shop.isLoading) return <Skeleton className="h-40 w-full" />;
  if (plans.isError) {
    return <ErrorState title="Could not load the contact plans" message="Try again in a moment." actionLabel="Retry" onAction={() => void plans.refetch()} />;
  }
  // On iPhone a plan shows only when Apple sells it, at Apple's price.
  const offered = (plans.data ?? []).filter((plan) => !shop.active || applePrice(plan.id));
  if (offered.length === 0) return null;
  return (
    <View className="gap-3 rounded-card border border-line bg-surface p-4">
      <View>
        <Text accessibilityRole="header" className="text-base font-bold text-text">Contact plans</Text>
        <Text className="mt-0.5 text-sm text-text-secondary">See more owners&apos; numbers, WhatsApp and exact addresses.</Text>
      </View>
      {offered.map((plan) => (
        <View key={plan.id} className="rounded-control border border-line p-3">
          <Text className="text-sm font-bold text-text">{plan.name}</Text>
          <Text className="mt-1 text-lg font-extrabold text-text">{applePrice(plan.id) ?? gstLine(plan.price)}</Text>
          <Text className="text-xs text-text-secondary">
            {plan.credits} {plan.credits === 1 ? "owner" : "owners"} {shop.active ? "" : `· valid ${plan.validity_days} days`}
          </Text>
        </View>
      ))}
      <Text className="text-xs text-text-secondary">To buy one, open a property and tap Contact Owner once your free contacts are used.</Text>
      <Link href="/stays" asChild>
        <Button>Find a property</Button>
      </Link>
    </View>
  );
}

function UnlockedCard({ unlock, onFlag }: { unlock: MyStayUnlock; onFlag: () => void }) {
  const { contact } = unlock;
  return (
    <View className="rounded-card border border-line bg-surface p-4">
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 shrink">
          <Text className="text-base font-bold text-text">{contact.property_name}</Text>
          <Text className="text-xs text-text-secondary">
            {unlock.public_title} · unlocked {dateText(unlock.created_at)}
          </Text>
        </View>
        {unlock.still_listed ? (
          <Link href={`/stays/${unlock.property_slug}`} className="shrink-0 text-xs font-bold text-text-link">
            View
          </Link>
        ) : (
          <Text className="shrink-0 text-xs font-semibold text-text-secondary">No longer listed</Text>
        )}
      </View>
      <Text className="mt-2 text-sm text-text">
        {contact.owner_name || "Owner"} ·{" "}
        <Text
          accessibilityRole="link"
          onPress={() => void Linking.openURL(`tel:${contact.phone}`)}
          className="font-bold text-action"
        >
          {formatPhone(contact.phone)}
        </Text>
      </Text>
      {contact.address ? <Text className="text-xs text-text-secondary">{contact.address}</Text> : null}
      <View className="mt-3 flex-row flex-wrap gap-2">
        <Pressable
          accessibilityRole="link"
          onPress={() => void Linking.openURL(`tel:${contact.phone}`)}
          className="flex-row min-h-11 items-center gap-2 rounded-control bg-action px-4 text-sm font-bold text-action-text"
        >
          <Phone size={16} />
          <Text className="text-sm font-semibold text-action-text">Call</Text>
        </Pressable>
        <Pressable
          accessibilityRole="link"
          onPress={() => void Linking.openURL(`https://wa.me/${contact.whatsapp.replace(/[^\d]/g, "")}`)}
          className="flex-row min-h-11 items-center gap-2 rounded-control border border-line px-4 text-sm font-bold text-text"
        >
          <MessageCircle size={16} />
          <Text className="text-sm font-semibold text-text">WhatsApp</Text>
        </Pressable>
        {unlock.flagged_at ? (
          <Text className="flex-row min-h-11 items-center text-xs font-semibold text-text-secondary">
            {unlock.credit_replaced_at ? "Credit returned" : "Reported, we're checking"}
          </Text>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={onFlag}
            className="flex-row min-h-11 items-center gap-1.5 px-2 text-xs font-bold text-text-secondary hover:text-text"
          >
            <Flag size={12} />
            <Text className="text-xs font-bold text-text-secondary">Wrong number?</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function FlagDialog({ unlock, onClose }: { unlock: MyStayUnlock | null; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const flag = useMutation({
    mutationFn: () => flagUnlock(unlock?.id ?? "", reason.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: MY_UNLOCKS_KEY });
      setReason("");
      onClose();
    },
  });
  return (
    <Dialog scrollable
      open={unlock !== null}
      onOpenChange={(open) => {
        if (!open && !flag.isPending) onClose();
      }}
      title="Report this contact"
      description="Tell us what went wrong. If the number is wrong or not the owner's, we'll give the contact back."
      footer={
        <View className="flex-row flex-wrap justify-end gap-2">
          <Button variant="secondary" onPress={onClose} disabled={flag.isPending}>
            Cancel
          </Button>
          <Button onPress={() => flag.mutate()} loading={flag.isPending}>
            Report
          </Button>
        </View>
      }
    >
      <Textarea
        value={reason}
        onChangeText={setReason}
        maxLength={240}
        rows={3}
        placeholder="e.g. Number not reachable, or it's a broker"
        accessibilityLabel="What went wrong"
      />
      {flag.isError ? (
        <Text accessibilityRole="alert" className="mt-2 text-sm font-semibold text-danger-text">
          {friendlyErrorMessage(flag.error, "Could not send the report. Try again.")}
        </Text>
      ) : null}
    </Dialog>
  );
}

function friendlyErrorMessage(error: unknown, fallback = "") {
  return describeError(error, "mutation").message || fallback;
}
