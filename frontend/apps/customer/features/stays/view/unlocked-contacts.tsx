"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  LoadMore,
  Skeleton,
  Textarea,
} from "@vsolve/ui";
import { Flag, MessageCircle, Phone } from "lucide-react";

import {
  MY_UNLOCKS_KEY,
  fetchMyUnlocksPage,
  flagUnlock,
  useContactBalance,
  useContactPlans,
  type MyStayUnlock,
} from "../contact-queries";
import { formatPhone } from "../model";
import { ContactPackages } from "./contact-packages";
import { gstLine } from "./contact-owner-card";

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
    <div className="space-y-4">
      <ContactPackages enabled={enabled} />
      {balance.data ? (
        <div className="rounded-control border border-line bg-surface-sunken p-4 text-sm">
          <p className="font-bold text-text">
            {balance.data.plan_credits_remaining > 0
              ? `${balance.data.plan_name || "Your plan"}: ${balance.data.plan_credits_remaining} contacts left`
              : `${balance.data.free_remaining} free ${balance.data.free_remaining === 1 ? "contact" : "contacts"} left`}
          </p>
          {balance.data.plan_ends_at &&
          balance.data.plan_credits_remaining > 0 ? (
            <p className="text-xs text-text-secondary">
              Valid till {dateText(balance.data.plan_ends_at)}. Unused contacts
              end with the plan.
            </p>
          ) : (
            <p className="text-xs text-text-secondary">
              {balance.data.free_remaining > 0
                ? "Your free contacts are used first. After that, pick a plan."
                : "Pick a plan to see more owners' numbers."}
            </p>
          )}
        </div>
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
          title="No unlocked owners yet"
          description="Tap Contact Owner on a property to see the owner's number."
        />
      ) : (
        list.items.map((unlock) => (
          <UnlockedCard
            key={unlock.id}
            unlock={unlock}
            onFlag={() => setFlagging(unlock)}
          />
        ))
      )}
      {list.items.length > 0 ? (
        <LoadMore
          hasMore={list.hasMore}
          loading={list.loadingMore}
          onLoadMore={list.loadMore}
          label="Show more"
        />
      ) : null}
      {hasPlan ? plans : null}
      <FlagDialog unlock={flagging} onClose={() => setFlagging(null)} />
    </div>
  );
}

/**
 * What each plan costs, before anyone runs out of free contacts. A plan is bought while unlocking
 * an owner, so there is one way on from here: choose a property.
 */
function ContactPlans({ enabled }: { enabled: boolean }) {
  const plans = useContactPlans(enabled);
  if (plans.isLoading) return <Skeleton className="h-40 w-full" />;
  if (plans.isError) {
    return (
      <ErrorState
        title="Could not load the contact plans"
        message="Try again in a moment."
        actionLabel="Retry"
        onAction={() => plans.refetch()}
      />
    );
  }
  if (!plans.data?.length) return null;
  return (
    <section
      aria-labelledby="contact-plans-heading"
      className="rounded-[var(--radius-card)] border border-line bg-surface p-4"
    >
      <h2
        id="contact-plans-heading"
        className="text-base font-bold text-text"
      >
        Contact plans
      </h2>
      <p className="mt-0.5 text-sm text-text-secondary">
        See more owners&apos; numbers, WhatsApp and exact addresses.
      </p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-3">
        {plans.data.map((plan) => (
          <li key={plan.id} className="rounded-control border border-line p-3">
            <p className="text-sm font-bold text-text">{plan.name}</p>
            <p className="mt-1 text-lg font-extrabold text-text">
              {gstLine(plan.price)}
            </p>
            <p className="text-xs text-text-secondary">
              {plan.credits} {plan.credits === 1 ? "owner" : "owners"} · valid{" "}
              {plan.validity_days} days
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-text-secondary">
        To buy one, open a property and tap Contact Owner once your free
        contacts are used.
      </p>
      <Link
        href="/stays"
        className="mt-2 inline-flex min-h-11 items-center rounded-control bg-action px-4 text-sm font-bold text-action-text"
      >
        Find a property
      </Link>
    </section>
  );
}

function UnlockedCard({
  unlock,
  onFlag,
}: {
  unlock: MyStayUnlock;
  onFlag: () => void;
}) {
  const { contact } = unlock;
  return (
    <article className="rounded-[var(--radius-card)] border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base font-bold text-text">
            {contact.property_name}
          </p>
          <p className="text-xs text-text-secondary">
            {unlock.public_title} · unlocked {dateText(unlock.created_at)}
          </p>
        </div>
        {unlock.still_listed ? (
          <Link
            href={`/stays/${unlock.property_slug}`}
            className="shrink-0 text-xs font-bold text-text-link"
          >
            View
          </Link>
        ) : (
          <span className="shrink-0 text-xs font-semibold text-text-secondary">
            No longer listed
          </span>
        )}
      </div>
      <p className="mt-2 text-sm text-text">
        {contact.owner_name || "Owner"} ·{" "}
        <a href={`tel:${contact.phone}`} className="font-bold text-action">
          {formatPhone(contact.phone)}
        </a>
      </p>
      {contact.address ? (
        <p className="text-xs text-text-secondary">{contact.address}</p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={`tel:${contact.phone}`}
          className="inline-flex min-h-11 items-center gap-2 rounded-control bg-action px-4 text-sm font-bold text-action-text"
        >
          <Phone className="size-4" aria-hidden />
          Call
        </a>
        <a
          href={`https://wa.me/${contact.whatsapp.replace(/[^\d]/g, "")}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line px-4 text-sm font-bold text-text"
        >
          <MessageCircle className="size-4" aria-hidden />
          WhatsApp
        </a>
        {unlock.flagged_at ? (
          <span className="inline-flex min-h-11 items-center text-xs font-semibold text-text-secondary">
            {unlock.credit_replaced_at
              ? "Credit returned"
              : "Reported, we're checking"}
          </span>
        ) : (
          <button
            type="button"
            onClick={onFlag}
            className="inline-flex min-h-11 items-center gap-1.5 px-2 text-xs font-bold text-text-secondary hover:text-text"
          >
            <Flag className="size-3.5" aria-hidden />
            Wrong number?
          </button>
        )}
      </div>
    </article>
  );
}

function FlagDialog({
  unlock,
  onClose,
}: {
  unlock: MyStayUnlock | null;
  onClose: () => void;
}) {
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
    <Dialog
      open={unlock !== null}
      onOpenChange={(open) => {
        if (!open && !flag.isPending) onClose();
      }}
      title="Report this contact"
      description="Tell us what went wrong. If the number is wrong or not the owner's, we'll give the contact back."
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={flag.isPending}
          >
            Cancel
          </Button>
          <Button onClick={() => flag.mutate()} loading={flag.isPending}>
            Report
          </Button>
        </div>
      }
    >
      <Textarea
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        maxLength={240}
        rows={3}
        placeholder="e.g. Number not reachable, or it's a broker"
        aria-label="What went wrong"
      />
      {flag.isError ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-danger-text">
          {friendlyErrorMessage(
            flag.error,
            "Could not send the report. Try again.",
          )}
        </p>
      ) : null}
    </Dialog>
  );
}
