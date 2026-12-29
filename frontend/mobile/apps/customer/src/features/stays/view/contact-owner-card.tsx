import { View, Linking, Pressable } from "react-native";

import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isApiRequestError } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import { Button, COLOR_TOKENS, Dialog, ErrorState, Skeleton, Text } from "@vsolve/mobile-ui";
import { Check, Lock, MapPin, MessageCircle, Navigation, Phone } from "lucide-react-native";

import {
  buyFromAppStore,
  restoreAppStorePurchases,
  useAppStoreShop,
  useAuthStore,
  useCompleteOrOpenCheckout,
} from "@vsolve/mobile-core";
import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";
import { SITE_COLORS } from "@/lib/site-colors";

import {
  CONTACT_BALANCE_KEY,
  CONTACT_PACKAGES_KEY,
  CONTACT_PLAN_REQUIRED,
  MY_UNLOCKS_KEY,
  buyContactPlan,
  fetchStayContact,
  unlockStayContact,
  useContactPlans,
  useStayContact,
  type StayContactPlan,
  type StayOwnerContact,
  type StayUnlockState,
} from "../contact-queries";
import { formatPaise, formatPhone } from "../model";

/** Marks the restore button as the busy one, beside the plan ids. */
const RESTORING = "restore";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

function balanceLine(state: StayUnlockState): string {
  if (state.free_remaining > 0) {
    return `${state.free_remaining} free ${state.free_remaining === 1 ? "contact" : "contacts"} left`;
  }
  if (state.plan_credits_remaining > 0) {
    return `${state.plan_credits_remaining} ${state.plan_credits_remaining === 1 ? "contact" : "contacts"} left in your plan`;
  }
  return "Choose a plan to see the owner's number";
}

function whatsappHref(phone: string): string {
  return `https://wa.me/${phone.replace(/[^\d]/g, "")}`;
}

import { gstLine } from "../model";

export { gstLine };

/**
 * The owner's details. Guests see who the owner is, their number and the exact address only
 * after unlocking the property: a free contact first, then a plan. Everything here is decided
 * by the server (`GET /stays/{id}/contact`); this only shows it.
 *
 * `children` (Enquire / Visit) render under the details once unlocked: both need the contact.
 */
export function ContactOwnerCard({ propertyId, children }: { propertyId: string; children?: ReactNode }) {
  const status = useAuthStore((s) => s.status);
  const [login, setLogin] = useState(false);
  const contactQuery = useStayContact(status === "loading" ? undefined : propertyId, status === "signedIn");
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: ["stay-contact"],
    });
    void queryClient.invalidateQueries({ queryKey: CONTACT_BALANCE_KEY });
    void queryClient.invalidateQueries({ queryKey: MY_UNLOCKS_KEY });
    void queryClient.invalidateQueries({ queryKey: CONTACT_PACKAGES_KEY });
  };

  const unlock = useMutation({
    mutationFn: () => unlockStayContact(propertyId),
    onSuccess: async () => {
      setConfirmOpen(false);
      await refresh();
    },
    onError: (error) => {
      if (isApiRequestError(error) && error.code === CONTACT_PLAN_REQUIRED) {
        setConfirmOpen(false);
        setPlansOpen(true);
      }
    },
  });

  if (status === "loading" || contactQuery.isLoading) {
    return <Skeleton className="h-40 w-full" />;
  }
  if (contactQuery.isError || !contactQuery.data) {
    return (
      <ErrorState
        title="Could not load the owner's details"
        message="Try again in a moment."
        actionLabel="Retry"
        onAction={() => contactQuery.refetch()}
      />
    );
  }

  const { unlock_state: state, contact } = contactQuery.data;

  if (state.is_unlocked && contact) {
    return (
      <View className="gap-4">
        <OwnerDetails contact={contact} />
        {children}
      </View>
    );
  }

  if (state.next_action === "UNAVAILABLE") {
    return (
      <Text className="rounded-control border border-line bg-surface-sunken p-4 text-sm text-text-secondary">
        This property isn&apos;t taking new contacts right now.
      </Text>
    );
  }

  const onContact = () => {
    unlock.reset();
    if (state.next_action === "SIGN_IN") setLogin(true);
    else if (state.next_action === "BUY_PLAN") setPlansOpen(true);
    else setConfirmOpen(true);
  };

  return (
    <View className="rounded-card border border-line bg-surface p-5">
      <View className="flex-row items-start gap-3">
        <View className="size-10 shrink-0 items-center justify-center rounded-full bg-navy-50">
          <Lock size={20} color={COLOR_TOKENS.textLink} />
        </View>
        <View className="min-w-0 shrink">
          <Text className="text-base font-bold text-text">Owner details are hidden</Text>
          <Text className="mt-0.5 text-sm text-text-secondary">
            Unlock to see the property name, owner&apos;s number, WhatsApp and exact address. Then enquire or book a
            visit.
          </Text>
        </View>
      </View>
      <Button className="mt-4 min-h-11 w-full" disabled={busyPlan !== null} loading={busyPlan !== null && !plansOpen} icon={<Phone size={16} color={COLOR_TOKENS.actionText} />} onPress={onContact}>
        Contact Owner
      </Button>
      <Text className="mt-2 text-center text-xs font-semibold text-text-secondary">
        {state.next_action === "SIGN_IN" ? "Sign in to continue" : balanceLine(state)}
      </Text>

      <Dialog
        scrollable
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!unlock.isPending) setConfirmOpen(open);
        }}
        title="Unlock owner's contact?"
        description={
          state.next_action === "USE_FREE"
            ? `This uses 1 of your ${state.free_remaining} free contacts. It also shows this owner's number on their other listings.`
            : `This uses 1 of the ${state.plan_credits_remaining} contacts left in your ${state.plan_name || "plan"}. It also shows this owner's number on their other listings.`
        }
        footer={
          <View className="flex-row flex-wrap justify-end gap-2">
            <Button variant="secondary" onPress={() => setConfirmOpen(false)} disabled={unlock.isPending}>
              Not now
            </Button>
            <Button onPress={() => unlock.mutate()} loading={unlock.isPending}>
              Unlock
            </Button>
          </View>
        }
      >
        <Text className="text-sm text-text-secondary">
          You keep this contact for good. Opening it again later is free.
        </Text>
        {unlock.isError && !(isApiRequestError(unlock.error) && unlock.error.code === CONTACT_PLAN_REQUIRED) ? (
          <Text accessibilityRole="alert" className="mt-3 text-sm font-semibold text-danger-text">
            {friendlyErrorMessage(unlock.error, "Could not unlock this contact. Try again.")}
          </Text>
        ) : null}
      </Dialog>

      <CustomerLoginSheet open={login} onOpenChange={setLogin} />
      <ContactPlansDialog
        open={plansOpen}
        onOpenChange={setPlansOpen}
        propertyId={propertyId}
        onUnlocked={refresh}
        busyPlan={busyPlan}
        setBusyPlan={setBusyPlan}
      />
    </View>
  );
}

function OwnerDetails({ contact }: { contact: StayOwnerContact }) {
  const directions =
    contact.latitude && contact.longitude
      ? `https://www.google.com/maps/dir/?api=1&destination=${contact.latitude},${contact.longitude}`
      : contact.address
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(contact.address)}`
        : null;
  return (
    <View className="rounded-card border border-site-unlocked-line bg-site-unlocked-bg/50 p-5">
      <View className="flex-row items-center gap-1">
        <Check size={14} color={SITE_COLORS["unlocked-ink"]} />
        <Text className="shrink text-xs font-bold uppercase tracking-wide text-site-unlocked-ink">Contact unlocked</Text>
      </View>
      <Text className="mt-2 text-lg font-extrabold text-text">{contact.property_name}</Text>
      <Text className="text-sm text-text-secondary">
        Owner: <Text className="font-bold text-text">{contact.owner_name || "Property owner"}</Text>
      </Text>
      {contact.phone ? (
        <Text
          accessibilityRole="link"
          onPress={() => void Linking.openURL(`tel:${contact.phone}`)}
          className="mt-1 block text-base font-extrabold tracking-wide text-action"
        >
          {formatPhone(contact.phone)}
        </Text>
      ) : null}
      {contact.address ? (
        <View className="mt-2 flex-row items-start gap-1.5">
          <MapPin size={16} color={COLOR_TOKENS.action} style={{ marginTop: 2 }} />
          <Text className="flex-1 text-sm text-text-secondary">{contact.address}</Text>
        </View>
      ) : null}
      <View className="mt-4 gap-2">
        {contact.phone || contact.whatsapp ? (
          <View className="flex-row gap-2">
            {contact.phone ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => void Linking.openURL(`tel:${contact.phone}`)}
                className="min-h-11 min-w-0 flex-1 flex-row items-center justify-center gap-2 rounded-control bg-action px-3 hover:bg-action-hover"
              >
                <Phone size={16} color={COLOR_TOKENS.actionText} />
                <Text className="text-sm font-bold text-action-text">Call</Text>
              </Pressable>
            ) : null}
            {contact.whatsapp ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => void Linking.openURL(whatsappHref(contact.whatsapp))}
                className="min-h-11 min-w-0 flex-1 flex-row items-center justify-center gap-2 rounded-control border border-line bg-surface px-3 hover:border-line-strong"
              >
                <MessageCircle size={16} color={COLOR_TOKENS.text} />
                <Text className="text-sm font-bold text-text">WhatsApp</Text>
              </Pressable>
            ) : null}
            {Boolean(contact.phone) !== Boolean(contact.whatsapp) ? <View className="min-w-0 flex-1" /> : null}
          </View>
        ) : null}
        {directions ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => void Linking.openURL(directions)}
            className="w-full flex-row min-h-11 items-center justify-center gap-2 rounded-control border border-line bg-surface px-3 hover:border-line-strong"
          >
            <Navigation size={16} color={COLOR_TOKENS.text} />
            <Text className="text-sm font-bold text-text">Get directions</Text>
          </Pressable>
        ) : null}
      </View>
      <Text className="mt-3 text-xs text-text-secondary">
        Vsolve Hub connects you with the owner. Visit before you pay any rent or advance.
      </Text>
    </View>
  );
}

/**
 * The plans, shown when the free contacts are used up. Paying unlocks this property as soon as
 * the payment is captured; we re-read the contact until it shows as unlocked.
 */
function ContactPlansDialog({
  busyPlan,
  setBusyPlan,
  open,
  onOpenChange,
  propertyId,
  onUnlocked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  propertyId: string;
  onUnlocked: () => Promise<void> | void;
  busyPlan: string | null;
  setBusyPlan: (id: string | null) => void;
}) {
  const completeOrOpenCheckout = useCompleteOrOpenCheckout();
  const plans = useContactPlans(open);
  const shop = useAppStoreShop(open);
  const appleProduct = (planId: string) => shop.find({ kind: "CONTACT_PLAN", plan_id: planId });
  // On iPhone a plan is offered only when Apple sells it.
  const offered = (plans.data ?? []).filter((plan) => !shop.active || appleProduct(plan.id));
  const [message, setMessage] = useState<string | null>(null);

  const waitForUnlock = async (): Promise<boolean> => {
    for (let i = 0; i < 10; i += 1) {
      const contact = await fetchStayContact(propertyId);
      if (contact.unlock_state.is_unlocked) return true;
      await sleep(1500);
    }
    return false;
  };

  const buyApple = async (plan: StayContactPlan) => {
    const product = appleProduct(plan.id);
    if (!product) return;
    setMessage(null);
    setBusyPlan(plan.id);
    try {
      const outcome = await buyFromAppStore(product, { propertyId });
      if (outcome === "delivered") {
        await onUnlocked();
        onOpenChange(false);
      } else if (outcome === "pending") {
        setMessage("Waiting for approval in the App Store. The contact unlocks when it is approved.");
      } else if (outcome === "processing") {
        setMessage("Payment received. The contact unlocks in a few minutes. Do not pay again.");
      }
    } catch (error) {
      setMessage(friendlyErrorMessage(error, "Payment could not start. Try again."));
    } finally {
      setBusyPlan(null);
    }
  };

  const restore = async () => {
    setMessage(null);
    setBusyPlan(RESTORING);
    try {
      const count = await restoreAppStorePurchases();
      await onUnlocked();
      setMessage(
        count > 0
          ? "Your purchase is back on."
          : "Nothing to restore. Contacts you bought are already on your account.",
      );
    } catch {
      setMessage("Could not reach the App Store. Try again.");
    } finally {
      setBusyPlan(null);
    }
  };

  const buy = async (plan: StayContactPlan) => {
    setMessage(null);
    setBusyPlan(plan.id);
    try {
      const contactPass = await buyContactPlan(plan.id, propertyId, newKey());
      if (!contactPass.payment_attempt_id) throw new Error("Payment could not start.");
      onOpenChange(false);
      const result = await completeOrOpenCheckout(contactPass.payment_attempt_id);
      if (result.mode === "pending") {
        onOpenChange(true);
        setMessage("Payment is still getting ready. Try again in a moment.");
        return;
      }
      if (await waitForUnlock()) {
        await onUnlocked();
        onOpenChange(false);
      } else {
        onOpenChange(true);
        setMessage(
          "Payment not completed, so nothing was charged. If money left your account, the contact unlocks in a few minutes.",
        );
      }
    } catch (error) {
      onOpenChange(true);
      setMessage(friendlyErrorMessage(error, "Payment could not start. Try again."));
    } finally {
      setBusyPlan(null);
    }
  };

  return (
    <Dialog
      scrollable
      open={open}
      onOpenChange={(next) => {
        if (!busyPlan) onOpenChange(next);
      }}
      title="Choose a plan"
      description="You've used your free contacts. Pick a plan to see this owner's number."
    >
      {plans.isLoading || shop.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : plans.isError ? (
        <ErrorState
          title="Could not load plans"
          message="Try again in a moment."
          actionLabel="Retry"
          onAction={() => plans.refetch()}
        />
      ) : (
        <View className="gap-3">
          {shop.active && offered.length === 0 ? (
            <Text className="text-sm text-text-secondary">Contact plans are not available right now. Try again later.</Text>
          ) : null}
          {offered.map((plan) => (
            <View
              key={plan.id}
              className="flex-row flex-wrap items-center justify-between gap-3 rounded-control border border-line p-4"
            >
              <View className="min-w-[120px] flex-1">
                <Text className="text-sm font-bold text-text">{plan.name}</Text>
                <Text className="text-xs text-text-secondary">
                  {plan.credits === 1
                    ? "Unlock this owner"
                    : shop.active
                      ? `${plan.credits} owner contacts`
                      : `${plan.credits} owner contacts · valid ${plan.validity_days} days`}
                </Text>
                {!shop.active && plan.price.gst_paise > 0 ? (
                  <Text className="text-xs text-text-secondary">{gstLine(plan.price)}</Text>
                ) : null}
              </View>
              <Button
                className="min-h-11 shrink-0"
                onPress={() => (shop.active ? buyApple(plan) : buy(plan))}
                loading={busyPlan === plan.id}
                disabled={busyPlan !== null && busyPlan !== plan.id}
              >
                Pay {appleProduct(plan.id)?.displayPrice ?? formatPaise(plan.price.total_paise)}
              </Button>
            </View>
          ))}
        </View>
      )}
      <Text className="mt-3 text-xs text-text-secondary">
        {shop.active
          ? "Contacts you buy do not expire. Unlock an owner to see their number, enquire and book a visit."
          : "Unlocked contacts stay yours after the plan ends. Unused contacts end with the plan. Unlock an owner to see their number, enquire and book a visit."}
      </Text>
      {shop.active ? (
        <Button
          className="mt-3 min-h-11"
          variant="outline"
          onPress={() => void restore()}
          loading={busyPlan === RESTORING}
          disabled={busyPlan !== null}
        >
          Restore purchases
        </Button>
      ) : null}
      {message ? (
        <Text accessibilityRole="alert" className="mt-3 text-sm font-semibold text-danger-text">
          {message}
        </Text>
      ) : null}
    </Dialog>
  );
}

function friendlyErrorMessage(error: unknown, fallback = "") {
  return describeError(error, "mutation").message || fallback;
}
