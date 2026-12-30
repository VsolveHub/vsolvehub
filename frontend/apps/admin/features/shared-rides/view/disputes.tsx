"use client";

import { usePagedList } from "@vsolve/query";
import { Badge, Button, EmptyState, LoadMore, Spinner, cn, formatMoney, useToast } from "@vsolve/ui";
import { CircleAlert, CircleCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { FilterGroup, Stacked, Table, Td, Th, Toolbar } from "@/features/rides/view/layout";

import {
  BOOKING_STATUS,
  DISPUTE_STATUS,
  PROBLEM,
  REFUND_STATE,
  dayText,
  many,
  metres,
  refundReason,
  timeText,
  whenText,
} from "../ops-model";
import {
  fetchDisputes,
  fetchNoShows,
  fetchRefunds,
  sharedKeys,
  useDecideDispute,
  useRetryRefund,
  useSharedDispute,
  type SharedDispute,
  type SharedRefund,
} from "../ops-queries";
import { CallButton, DecisionDialog, DetailHead, Line, LoadProblem, Section, StatusBadge } from "./parts";

const ROW_LINK = "font-semibold text-text-link after:absolute after:inset-0 hover:underline";

const VIEWS = [
  { key: "disputes", label: "Disputes" },
  { key: "no-shows", label: "No-shows" },
  { key: "refunds", label: "Refunds" },
] as const;
type ViewKey = (typeof VIEWS)[number]["key"];

const DISPUTE_FILTERS = [
  { key: "OPEN", label: "Open" },
  { key: "REFUNDED,KEPT", label: "Decided" },
] as const;
type DisputeFilter = (typeof DISPUTE_FILTERS)[number]["key"];

function DisputeList({ status }: { status: DisputeFilter }) {
  const list = usePagedList([...sharedKeys.disputes, status], (cursor) => fetchDisputes(status, cursor));
  if (list.isLoading) return <Spinner />;
  if (list.error) return <LoadProblem what="disputes" error={list.error} onRetry={list.refetch} />;
  if (list.items.length === 0) {
    return (
      <EmptyState
        title={status === "OPEN" ? "No open disputes" : "No decided disputes"}
        description="Charges that passengers question show up here."
      />
    );
  }
  return (
    <>
      <Table
        head={
          <>
            <Th>Dispute</Th>
            <Th>Passenger</Th>
            <Th>Driver</Th>
            <Th>Raised</Th>
            <Th>Status</Th>
            <Th numeric>Amount</Th>
          </>
        }
      >
        {list.items.map((dispute) => (
          <tr key={dispute.id} className="relative hover:bg-surface-sunken">
            <Td>
              <Stacked
                main={
                  <Link href={`/operations/rides/disputes/${dispute.id}`} className={ROW_LINK}>
                    {PROBLEM[dispute.kind]}
                  </Link>
                }
                sub={`${dispute.code} · ${dispute.ride_code}`}
              />
            </Td>
            <Td>{dispute.passenger_name}</Td>
            <Td>{dispute.driver_name}</Td>
            <Td className="whitespace-nowrap">{whenText(dispute.created_at)}</Td>
            <Td>
              <StatusBadge shown={DISPUTE_STATUS[dispute.status]} />
            </Td>
            <Td numeric>{formatMoney(dispute.refund_paise)}</Td>
          </tr>
        ))}
      </Table>
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} label="Load more disputes" />
    </>
  );
}

function NoShowList() {
  const list = usePagedList(sharedKeys.noShows, fetchNoShows);
  if (list.isLoading) return <Spinner />;
  if (list.error) return <LoadProblem what="no-shows" error={list.error} onRetry={list.refetch} />;
  if (list.items.length === 0) return <EmptyState title="No no-shows yet" />;
  return (
    <>
      <Table
        head={
          <>
            <Th>Passenger</Th>
            <Th>Trip</Th>
            <Th>Driver</Th>
            <Th>Dispute</Th>
            <Th numeric>Driver paid</Th>
          </>
        }
      >
        {list.items.map((row) => (
          <tr key={row.id} className="relative hover:bg-surface-sunken">
            <Td>
              <Stacked
                main={
                  <Link
                    href={
                      row.dispute_id
                        ? `/operations/rides/disputes/${row.dispute_id}`
                        : `/operations/rides/shared/${row.ride_id}`
                    }
                    className={ROW_LINK}
                  >
                    {row.passenger_name}
                  </Link>
                }
                sub={row.code}
              />
            </Td>
            <Td>
              <Stacked main={`${row.from_town} → ${row.to_town}`} sub={whenText(row.departs_at)} />
            </Td>
            <Td>{row.driver_name}</Td>
            <Td>{row.dispute_status ? <StatusBadge shown={DISPUTE_STATUS[row.dispute_status]} /> : "None"}</Td>
            <Td numeric>
              <Stacked
                main={formatMoney(row.driver_paid_paise)}
                sub={row.dispute_status === "OPEN" ? "Held" : undefined}
              />
            </Td>
          </tr>
        ))}
      </Table>
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} label="Load more no-shows" />
    </>
  );
}

function RetryRefund({ refund, onClose }: { refund: SharedRefund; onClose: () => void }) {
  const retry = useRetryRefund(refund.id);
  const { notify } = useToast();
  return (
    <DecisionDialog
      title="Send this refund again?"
      description={`${formatMoney(refund.amount_paise)} goes back to ${refund.passenger_name ?? "the passenger"}. The bank refused it the first time.`}
      confirmLabel="Send again"
      command={retry}
      onClose={onClose}
      onConfirm={() =>
        retry.mutate("", {
          onSuccess: () => {
            notify("Refund sent again.");
            onClose();
          },
        })
      }
    />
  );
}

function RefundList() {
  const list = usePagedList(sharedKeys.refunds, fetchRefunds);
  const [retrying, setRetrying] = useState<SharedRefund | null>(null);
  if (list.isLoading) return <Spinner />;
  if (list.error) return <LoadProblem what="refunds" error={list.error} onRetry={list.refetch} />;
  if (list.items.length === 0) return <EmptyState title="No refunds yet" />;
  return (
    <>
      <Table
        head={
          <>
            <Th>Passenger</Th>
            <Th>Reason</Th>
            <Th>Status</Th>
            <Th>Started</Th>
            <Th numeric>Amount</Th>
            <Th>
              <span className="sr-only">Actions</span>
            </Th>
          </>
        }
      >
        {list.items.map((refund) => (
          <tr key={refund.id}>
            <Td>
              <Stacked
                main={refund.passenger_name ?? "Unknown passenger"}
                sub={
                  <>
                    {refund.ride_id ? (
                      <>
                        <Link href={`/operations/rides/shared/${refund.ride_id}`} className="text-text-link hover:underline">
                          {refund.ride_code}
                        </Link>
                        {" · "}
                      </>
                    ) : null}
                    {refund.reference}
                  </>
                }
              />
            </Td>
            <Td>{refundReason(refund.reason_code)}</Td>
            <Td>
              <StatusBadge shown={REFUND_STATE[refund.state]} />
            </Td>
            <Td className="whitespace-nowrap">{whenText(refund.created_at)}</Td>
            <Td numeric>{formatMoney(refund.amount_paise)}</Td>
            <Td>
              {refund.can_retry ? (
                <Button size="sm" onClick={() => setRetrying(refund)}>
                  Try again
                </Button>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} label="Load more refunds" />
      {retrying ? <RetryRefund refund={retrying} onClose={() => setRetrying(null)} /> : null}
    </>
  );
}

/** Operations › Rides › Disputes: questioned charges, no-shows and refunds of shared trips. */
export function DisputesTab() {
  const [view, setView] = useState<ViewKey>("disputes");
  const [status, setStatus] = useState<DisputeFilter>("OPEN");
  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <FilterGroup label="Show" options={VIEWS} value={view} onChange={setView} />
        {view === "disputes" ? (
          <FilterGroup label="Status" options={DISPUTE_FILTERS} value={status} onChange={setStatus} />
        ) : null}
      </Toolbar>
      {view === "disputes" ? <DisputeList status={status} /> : null}
      {view === "no-shows" ? <NoShowList /> : null}
      {view === "refunds" ? <RefundList /> : null}
    </div>
  );
}

// One dispute -----------------------------------------------------------------------------------

function Fact({ good, main, sub }: { good: boolean; main: string; sub: string }) {
  const Icon = good ? CircleCheck : CircleAlert;
  return (
    <li className="flex items-start gap-2 text-sm">
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", good ? "text-success-text" : "text-warning-text")} />
      <div className="min-w-0">
        <Stacked main={main} sub={sub} />
      </div>
    </li>
  );
}

/** What the records show, so a decision never rests on one side's word. */
function Facts({ dispute }: { dispute: SharedDispute }) {
  const facts = dispute.facts;
  const near = facts.arrived_distance_m;
  const waited = facts.waited_minutes;
  const needed = facts.wait_needed_minutes;
  return (
    <ul className="flex flex-col gap-3">
      <Fact
        good={facts.arrived_at !== null}
        main={
          facts.arrived_at
            ? `${timeText(facts.arrived_at)}${near === null ? "" : ` · ${metres(near)} from the meeting point`}`
            : "No arrival recorded"
        }
        sub={`Driver arrived at ${facts.pickup_town}`}
      />
      <Fact
        good={waited !== null && waited >= needed}
        main={waited === null ? "Not recorded" : `${many(waited, "minute")}, ${needed} needed`}
        sub="Driver waited"
      />
      {facts.boarded_seats === null ? null : (
        <Fact
          good={facts.boarded_seats === facts.seats}
          main={`${facts.boarded_seats} of ${facts.seats}`}
          sub="Seats boarded with the PIN"
        />
      )}
      <Fact good={facts.wrong_pins === 0} main={facts.wrong_pins ? String(facts.wrong_pins) : "None"} sub="Wrong PINs typed" />
      <Fact
        good
        main={`${facts.messages_from_passenger} from the passenger, ${facts.messages_from_driver} from the driver`}
        sub="Messages"
      />
      <Fact good={facts.paid_paise > 0} main={formatMoney(facts.paid_paise)} sub="Payment received" />
    </ul>
  );
}

function Decide({ dispute, refund, onClose }: { dispute: SharedDispute; refund: boolean; onClose: () => void }) {
  const decide = useDecideDispute(dispute.id);
  const { notify } = useToast();
  return (
    <DecisionDialog
      title={refund ? `Refund ${formatMoney(dispute.refund_paise)}?` : "Keep the charge?"}
      description={
        refund
          ? `${dispute.passenger.name} gets the fare and the fee back. ${dispute.driver.name} is not paid for this booking.`
          : `${dispute.passenger.name} is not refunded. ${dispute.driver.name} is paid ${formatMoney(dispute.held_paise)}.`
      }
      noteLabel="Why you decided this"
      noteMax={500}
      confirmLabel={refund ? "Refund" : "Keep the charge"}
      command={decide}
      onClose={onClose}
      onConfirm={(note) =>
        decide.mutate(
          { refund, note },
          {
            onSuccess: () => {
              notify(refund ? "Refund sent. Both people have been told." : "Charge kept. Both people have been told.");
              onClose();
            },
          },
        )
      }
    />
  );
}

export function DisputeDetail({ disputeId }: { disputeId: string }) {
  const query = useSharedDispute(disputeId);
  const [deciding, setDeciding] = useState<"refund" | "keep" | null>(null);
  if (query.isPending) return <Spinner />;
  if (!query.data) return <LoadProblem what="this dispute" error={query.error} onRetry={query.refetch} />;
  const dispute = query.data;
  const open = dispute.status === "OPEN";
  return (
    <div className="flex flex-col gap-4">
      <DetailHead
        title={PROBLEM[dispute.kind]}
        badges={<StatusBadge shown={DISPUTE_STATUS[dispute.status]} />}
        sub={`${dispute.code} · Raised ${whenText(dispute.created_at)}`}
        actions={
          open ? (
            <>
              <Button variant="outline" onClick={() => setDeciding("keep")}>
                Keep the charge
              </Button>
              <Button onClick={() => setDeciding("refund")}>Refund {formatMoney(dispute.refund_paise)}</Button>
            </>
          ) : null
        }
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Section title="What the passenger said">
          <blockquote className="whitespace-pre-wrap break-words rounded-lg bg-surface-sunken p-3 text-sm text-text">
            {dispute.details}
          </blockquote>
          <dl>
            <Line label="Passenger">{dispute.passenger.name}</Line>
            <Line label="Booking">
              {dispute.booking_code} · {BOOKING_STATUS[dispute.booking_status].label}
            </Line>
            <Line label="Trip">
              <Link href={`/operations/rides/shared/${dispute.ride_id}`} className="text-text-link hover:underline">
                {dispute.ride_code}
              </Link>
            </Line>
            <Line label="Price">
              {formatMoney(dispute.fare_paise)} + {formatMoney(dispute.platform_fee_paise)} fee
            </Line>
          </dl>
          <div>
            <CallButton name={dispute.passenger.name} phone={dispute.passenger.phone_number} />
          </div>
        </Section>
        <Section title="What we know">
          <Facts dispute={dispute} />
          <dl>
            <Line label="Pickup planned">
              {dayText(dispute.facts.planned_at)}, {timeText(dispute.facts.planned_at)}
            </Line>
            <Line label="Meeting point">{dispute.facts.meeting_point}</Line>
            <Line label="Driver">{dispute.driver.name}</Line>
          </dl>
          <div>
            <CallButton name={dispute.driver.name} phone={dispute.driver.phone_number} />
          </div>
        </Section>
      </div>
      {open ? (
        <p className="rounded-lg bg-warning-surface px-3 py-2 text-sm text-warning-text">
          The driver&apos;s {formatMoney(dispute.held_paise)} is held until you decide.
        </p>
      ) : (
        <Section title="Decision">
          <dl>
            <Line label="Result">
              <Badge tone={DISPUTE_STATUS[dispute.status].tone}>{DISPUTE_STATUS[dispute.status].label}</Badge>
            </Line>
            <Line label="Reason">{dispute.decision_note}</Line>
            {dispute.decided_at ? (
              <Line label="Decided">
                {whenText(dispute.decided_at)}
                {dispute.decided_by_name ? ` · ${dispute.decided_by_name}` : ""}
              </Line>
            ) : null}
          </dl>
        </Section>
      )}
      {deciding ? (
        <Decide dispute={dispute} refund={deciding === "refund"} onClose={() => setDeciding(null)} />
      ) : null}
    </div>
  );
}
