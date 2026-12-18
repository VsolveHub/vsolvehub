"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isApiRequestError } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Dialog, ErrorState, Skeleton } from "@vsolve/ui";
import {
  Check,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
} from "lucide-react";

import { completeOrOpenCheckout } from "@/features/payment/standalone-handoff";
import { useCustomerSession } from "@/features/session/queries";
import { openSignIn } from "@/features/session/view/sign-in-gate";

import {
  CONTACT_BALANCE_KEY,
  CONTACT_PLAN_REQUIRED,
  MY_UNLOCKS_KEY,
  buyContactPlan,
  fetchStayContact,
  stayContactKey,
  unlockStayContact,
  useContactPlans,
  useStayContact,
  type StayContactPlan,
  type StayOwnerContact,
  type StayUnlockState,
} from "../contact-queries";
import { formatPaise, formatPhone } from "../model";

const BUSINESS_NAME = "Vsolve Hub";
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

/** "₹99 + GST". The exact total is on the Pay button, so the tax is not broken down again. */
export function gstLine(price: {
  base_paise: number;
  gst_paise: number;
}): string {
  return `${formatPaise(price.base_paise)}${price.gst_paise > 0 ? " + GST" : ""}`;
}

/**
 * The owner's details. Guests see who the owner is, their number and the exact address only
 * after unlocking the property: a free contact first, then a plan. Everything here is decided
 * by the server (`GET /stays/{id}/contact`); this only shows it.
 *
 * `children` (Enquire / Visit) render under the details once unlocked: both need the contact.
 */
export function ContactOwnerCard({
  propertyId,
  children,
}: {
  propertyId: string;
  children?: ReactNode;
}) {
  const session = useCustomerSession();
  const contactQuery = useStayContact(propertyId, session.isAuthenticated);
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: stayContactKey(propertyId),
    });
    void queryClient.invalidateQueries({ queryKey: CONTACT_BALANCE_KEY });
    void queryClient.invalidateQueries({ queryKey: MY_UNLOCKS_KEY });
    // These show the owner's name and number once unlocked.
    void queryClient.invalidateQueries({ queryKey: ["my-stay-enquiries"] });
    void queryClient.invalidateQueries({ queryKey: ["my-stay-visits"] });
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

  if (contactQuery.isLoading || session.isResolving) {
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
      <div className="space-y-4">
        <OwnerDetails contact={contact} />
        {children}
      </div>
    );
  }

  if (state.next_action === "UNAVAILABLE") {
    return (
      <p className="rounded-control border border-line bg-surface-sunken p-4 text-sm text-text-secondary">
        This property isn&apos;t taking new contacts right now.
      </p>
    );
  }

  const onContact = () => {
    unlock.reset();
    if (state.next_action === "SIGN_IN") openSignIn();
    else if (state.next_action === "BUY_PLAN") setPlansOpen(true);
    else setConfirmOpen(true);
  };

  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-700">
          <Lock className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-base font-bold text-text">
            Owner details are hidden
          </p>
          <p className="mt-0.5 text-sm text-text-secondary">
            Unlock to see the property name, owner&apos;s number, WhatsApp and
            exact address. Then enquire or book a visit.
          </p>
        </div>
      </div>
      <Button className="mt-4 min-h-11 w-full" onClick={onContact}>
        <Phone className="size-4" aria-hidden />
        Contact Owner
      </Button>
      <p className="mt-2 text-center text-xs font-semibold text-text-secondary">
        {state.next_action === "SIGN_IN"
          ? "Sign in to continue"
          : balanceLine(state)}
      </p>

      <Dialog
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
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={unlock.isPending}
            >
              Not now
            </Button>
            <Button onClick={() => unlock.mutate()} loading={unlock.isPending}>
              Unlock
            </Button>
          </div>
        }
      >
        <p className="text-sm text-text-secondary">
          You keep this contact for good. Opening it again later is free.
        </p>
        {unlock.isError &&
        !(
          isApiRequestError(unlock.error) &&
          unlock.error.code === CONTACT_PLAN_REQUIRED
        ) ? (
          <p
            role="alert"
            className="mt-3 text-sm font-semibold text-danger-text"
          >
            {friendlyErrorMessage(
              unlock.error,
              "Could not unlock this contact. Try again.",
            )}
          </p>
        ) : null}
      </Dialog>

      <ContactPlansDialog
        open={plansOpen}
        onOpenChange={setPlansOpen}
        propertyId={propertyId}
        onUnlocked={refresh}
      />
    </div>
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
    <div className="rounded-[var(--radius-card)] border border-emerald-200 bg-emerald-50/50 p-5">
      <p className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-emerald-700">
        <Check className="size-3.5" aria-hidden />
        Contact unlocked
      </p>
      <p className="mt-2 text-lg font-extrabold text-text">
        {contact.property_name}
      </p>
      <p className="text-sm text-text-secondary">
        Owner:{" "}
        <strong className="text-text">
          {contact.owner_name || "Property owner"}
        </strong>
      </p>
      {contact.phone ? (
        <a
          href={`tel:${contact.phone}`}
          className="mt-1 block text-base font-extrabold tracking-wide text-action"
        >
          {formatPhone(contact.phone)}
        </a>
      ) : null}
      {contact.address ? (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-text-secondary">
          <MapPin className="mt-0.5 size-4 shrink-0 text-action" aria-hidden />
          {contact.address}
        </p>
      ) : null}
      <div className="mt-4 grid grid-cols-2 gap-2">
        {contact.phone ? (
          <a
            href={`tel:${contact.phone}`}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-action px-3 text-sm font-bold text-action-text hover:bg-action-hover"
          >
            <Phone className="size-4" aria-hidden />
            Call
          </a>
        ) : null}
        {contact.whatsapp ? (
          <a
            href={whatsappHref(contact.whatsapp)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-line bg-surface px-3 text-sm font-bold text-text hover:border-line-strong"
          >
            <MessageCircle className="size-4" aria-hidden />
            WhatsApp
          </a>
        ) : null}
        {directions ? (
          <a
            href={directions}
            target="_blank"
            rel="noopener noreferrer"
            className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-line bg-surface px-3 text-sm font-bold text-text hover:border-line-strong"
          >
            <Navigation className="size-4" aria-hidden />
            Get directions
          </a>
        ) : null}
      </div>
      <p className="mt-3 text-xs text-text-secondary">
        Vsolve Hub connects you with the owner. Visit before you pay any rent or
        advance.
      </p>
    </div>
  );
}

/**
 * The plans, shown when the free contacts are used up. Paying unlocks this property as soon as
 * the payment is captured; we re-read the contact until it shows as unlocked.
 */
export function ContactPlansDialog({
  open,
  onOpenChange,
  propertyId,
  onUnlocked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  propertyId: string;
  onUnlocked: () => Promise<void> | void;
}) {
  const plans = useContactPlans(open);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const waitForUnlock = async (): Promise<boolean> => {
    for (let i = 0; i < 10; i += 1) {
      const contact = await fetchStayContact(propertyId);
      if (contact.unlock_state.is_unlocked) return true;
      await sleep(1500);
    }
    return false;
  };

  const buy = async (plan: StayContactPlan) => {
    setMessage(null);
    setBusyPlan(plan.id);
    try {
      const contactPass = await buyContactPlan(plan.id, propertyId, newKey());
      if (!contactPass.payment_attempt_id)
        throw new Error("Payment could not start.");
      const result = await completeOrOpenCheckout(
        contactPass.payment_attempt_id,
        {
          businessName: BUSINESS_NAME,
        },
      );
      if (result.mode === "pending") {
        setMessage("Payment is still getting ready. Try again in a moment.");
        return;
      }
      if (await waitForUnlock()) {
        await onUnlocked();
        onOpenChange(false);
      } else {
        setMessage(
          "Payment not completed, so nothing was charged. If money left your account, the contact unlocks in a few minutes.",
        );
      }
    } catch (error) {
      setMessage(
        friendlyErrorMessage(error, "Payment could not start. Try again."),
      );
    } finally {
      setBusyPlan(null);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busyPlan) onOpenChange(next);
      }}
      title="Choose a plan"
      description="You've used your free contacts. Pick a plan to see this owner's number."
    >
      {plans.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : plans.isError ? (
        <ErrorState
          title="Could not load plans"
          message="Try again in a moment."
          actionLabel="Retry"
          onAction={() => plans.refetch()}
        />
      ) : (
        <ul className="space-y-3">
          {(plans.data ?? []).map((plan) => (
            <li
              key={plan.id}
              className="flex items-center justify-between gap-3 rounded-control border border-line p-4"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-text">{plan.name}</p>
                <p className="text-xs text-text-secondary">
                  {plan.credits === 1
                    ? "Unlock this owner"
                    : `${plan.credits} owner contacts · valid ${plan.validity_days} days`}
                </p>
                {plan.price.gst_paise > 0 ? (
                  <p className="text-xs text-text-secondary">
                    {gstLine(plan.price)}
                  </p>
                ) : null}
              </div>
              <Button
                className="min-h-11 shrink-0"
                onClick={() => buy(plan)}
                loading={busyPlan === plan.id}
                disabled={busyPlan !== null && busyPlan !== plan.id}
              >
                Pay {formatPaise(plan.price.total_paise)}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-text-secondary">
        Unlocked contacts stay yours after the plan ends. Unused contacts end
        with the plan. Asking the owner a question or booking a visit is
        always free.
      </p>
      {message ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-danger-text">
          {message}
        </p>
      ) : null}
    </Dialog>
  );
}
