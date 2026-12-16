"use client";

import { Badge, Button, Card, DataTable, Field, Input, LoadMore, type Column } from "@vsolve/ui";
import Link from "next/link";
import { useState } from "react";

import { isStepUpRequired, type StepUpSession } from "@/features/finance/queries";
import { CompactStepUpGate } from "@/features/finance/view/step-up-gate";
import { CHIP_STRIP_STYLES, filterChipStyles } from "@/features/money/service-tabs";
import { useDebounced } from "@/features/shared/use-debounced";

import {
  useReferralAttributions,
  useReferralSummary,
  useReviewReferral,
  type OpsReferralAttribution,
  type ReferralAttributionStatus,
  type ReferralSummary,
} from "../queries";
import { rewardText } from "../referral-offer";
import { ReferralPayRule } from "./money-rules";
import { FormDialog, SummaryTiles, type SummaryTile } from "./panel-parts";
import { ReferralOffer } from "./referral-offer-card";

const number = (value: number) => value.toLocaleString("en-IN");
const WHEN = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const day = (value: string) => WHEN.format(new Date(value));

const STATUS: Record<
  ReferralAttributionStatus,
  { label: string; tone: "warning" | "info" | "success" | "neutral" }
> = {
  PENDING: { label: "Waiting for first booking", tone: "warning" },
  QUALIFIED: { label: "Reward on the way", tone: "info" },
  REWARDED: { label: "Paid", tone: "success" },
  INELIGIBLE: { label: "Rejected", tone: "neutral" },
  REVERSED: { label: "Reversed", tone: "neutral" },
  EXPIRED: { label: "Expired", tone: "neutral" },
};
/** Nothing sets EXPIRED today, so it has a label but no filter. */
const FILTERS: ("" | ReferralAttributionStatus)[] = [
  "",
  "PENDING",
  "QUALIFIED",
  "REWARDED",
  "INELIGIBLE",
  "REVERSED",
];

function tiles(summary: ReferralSummary): SummaryTile[] {
  return [
    { label: "Friends joined", value: number(summary.joined), note: "Signed up with a referral code" },
    { label: "Waiting", value: number(summary.waiting), note: "No completed booking yet" },
    { label: "Reward on the way", value: number(summary.on_the_way), note: "Booked, not paid yet" },
    {
      label: "Paid",
      value: number(summary.paid),
      note: summary.paid
        ? `${rewardText(summary.paid_coins, summary.paid_wallet_paise)} in all`
        : "No rewards paid yet",
    },
    { label: "Rejected", value: number(summary.rejected), note: "Stopped before paying" },
    { label: "Reversed", value: number(summary.reversed), note: "Taken back after paying" },
  ];
}

function Person({ id, name, phone }: { id: string; name: string; phone: string }) {
  return (
    <Link href={`/operations/customers/${id}`} className="block min-w-32 hover:underline">
      <span className="block font-semibold text-text-link">{name || "No name given"}</span>
      <span className="block text-xs text-text-secondary">{phone}</span>
    </Link>
  );
}

function rewardDate(row: OpsReferralAttribution): string | null {
  if (row.status === "QUALIFIED" && row.reward_available_at) return `Pays from ${day(row.reward_available_at)}`;
  return row.rewarded_at ? `Paid ${day(row.rewarded_at)}` : null;
}

type ReviewAction = "reject" | "reverse";

function reviewAction(status: OpsReferralAttribution["status"]): ReviewAction | null {
  if (status === "REWARDED") return "reverse";
  return status === "PENDING" || status === "QUALIFIED" ? "reject" : null;
}

function columns(onReview: (row: OpsReferralAttribution) => void): Column<OpsReferralAttribution>[] {
  return [
    {
      id: "referrer",
      header: "Invited by",
      cell: (row) => <Person id={row.referrer_id} name={row.referrer_name} phone={row.referrer_phone} />,
    },
    {
      id: "friend",
      header: "Friend",
      cell: (row) => (
        <>
          <Person id={row.referee_id} name={row.referee_name} phone={row.referee_phone} />
          <span className="block text-xs text-text-secondary">Joined {day(row.attributed_at)}</span>
        </>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => {
        const status = STATUS[row.status ?? "PENDING"];
        return (
          <div className="min-w-36">
            <Badge tone={status.tone}>{status.label}</Badge>
            {row.review_reason ? (
              <p className="mt-1 text-xs text-text-secondary">
                {row.review_reason} (by {row.reviewed_by_phone ?? "Operations"})
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "reward",
      header: "Reward",
      cell: (row) => {
        const date = rewardDate(row);
        return (
          <div className="min-w-40 text-xs text-text-secondary">
            {row.rewards.map((reward) => (
              <p key={reward.reward_side}>
                {reward.reward_side === "REFERRER" ? "Inviter" : "Friend"}:{" "}
                <span className="font-semibold text-text">
                  {rewardText(reward.coins_amount, reward.wallet_paise)}
                </span>
              </p>
            ))}
            {date ? <p>{date}</p> : row.rewards.length === 0 ? <p>Not paid</p> : null}
          </div>
        );
      },
    },
    {
      id: "action",
      header: <span className="sr-only">Action</span>,
      cell: (row) => {
        const action = reviewAction(row.status);
        if (!action) return null;
        return (
          <Button
            size="sm"
            variant="outline"
            aria-label={`${action === "reject" ? "Reject" : "Reverse"} the referral of ${row.referee_phone}`}
            onClick={() => onReview(row)}
          >
            {action === "reject" ? "Reject" : "Reverse"}
          </Button>
        );
      },
    },
  ];
}

/** Who invited whom, where each reward stands, and what the offer pays. */
export function ReferralsPanel() {
  const [status, setStatus] = useState<(typeof FILTERS)[number]>("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const summary = useReferralSummary();
  const referrals = useReferralAttributions(status, q);
  const [reviewing, setReviewing] = useState<OpsReferralAttribution | null>(null);
  const [session, setSession] = useState<StepUpSession | null>(null);

  return (
    <section className="flex flex-col gap-5">
      <SummaryTiles
        tiles={summary.data ? tiles(summary.data) : undefined}
        error={summary.error}
        onRetry={() => void summary.refetch()}
      />

      <div className="flex flex-col gap-4">
        <h2 className="text-base font-semibold text-navy-900">Who invited whom</h2>
        <Field label="Search" showOptional={false} className="w-full sm:max-w-sm">
          <Input
            type="search"
            inputMode="search"
            value={search}
            placeholder="Either person's mobile number or name"
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <div role="group" aria-label="Filter referrals" className={CHIP_STRIP_STYLES}>
          {FILTERS.map((key) => (
            <button
              key={key || "all"}
              type="button"
              aria-pressed={status === key}
              className={filterChipStyles(status === key)}
              onClick={() => setStatus(key)}
            >
              {key === "" ? "All referrals" : STATUS[key].label}
            </button>
          ))}
        </div>
        <DataTable
          caption="Referrals, newest first"
          data={referrals.items}
          columns={columns(setReviewing)}
          keyExtractor={(row) => row.id}
          isLoading={referrals.isLoading}
          isError={Boolean(referrals.error)}
          onRetry={() => void referrals.refetch()}
          emptyMessage={q || status ? "No referral matches." : "Nobody has joined with a referral code yet."}
        />
        <LoadMore hasMore={referrals.hasMore} loading={referrals.loadingMore} onLoadMore={referrals.loadMore} />
      </div>

      <Card padding="md">
        <h2 className="mb-3 text-base font-semibold text-navy-900">Current offer</h2>
        <div className="divide-y divide-line">
          <ReferralOffer />
          <ReferralPayRule />
        </div>
      </Card>

      {reviewing ? (
        <ReviewDialog
          row={reviewing}
          session={session}
          onSteppedUp={setSession}
          onClose={() => setReviewing(null)}
        />
      ) : null}
    </section>
  );
}

/** Reject or reverse moves value, so the server also wants a fresh code from the person doing it. */
function ReviewDialog({
  row,
  session,
  onSteppedUp,
  onClose,
}: {
  row: OpsReferralAttribution;
  session: StepUpSession | null;
  onSteppedUp: (session: StepUpSession) => void;
  onClose: () => void;
}) {
  const review = useReviewReferral();
  const [reason, setReason] = useState("");
  const needsCode = isStepUpRequired(review.error);
  const action = reviewAction(row.status) ?? "reject";
  const rejecting = action === "reject";
  return (
    <FormDialog
      title={rejecting ? "Reject this referral?" : "Take this reward back?"}
      description={
        rejecting
          ? "Neither person gets a reward. This cannot be undone."
          : "Unused coins and wallet money still available are taken back from both people. What they already spent stays spent. This cannot be undone."
      }
      onClose={onClose}
      canSave={reason.trim() !== ""}
      saving={review.isPending}
      saveLabel={rejecting ? "Reject referral" : "Reverse reward"}
      error={needsCode ? null : review.error}
      onSave={() => review.mutate({ id: row.id, action, reason: reason.trim() }, { onSuccess: onClose })}
    >
      <p className="text-sm">
        <strong>{row.referrer_name || row.referrer_phone}</strong> invited{" "}
        <strong>{row.referee_name || row.referee_phone}</strong>.
      </p>
      <Field label="Reason" description="Saved with your number." showOptional={false}>
        <Input value={reason} maxLength={240} onChange={(event) => setReason(event.target.value)} />
      </Field>
      <CompactStepUpGate
        session={session}
        reason={needsCode ? "Nothing was changed. Confirm it is you, then try again." : undefined}
        onSteppedUp={(stepped) => {
          review.reset();
          onSteppedUp(stepped);
        }}
      />
    </FormDialog>
  );
}
