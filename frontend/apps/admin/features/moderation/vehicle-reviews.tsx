"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyErrorMessage } from "@vsolve/query";
import type { OpsReview } from "@vsolve/query/vehicle-after";
import { Button, Card, EmptyState, Field, Input } from "@vsolve/ui";
import { useState } from "react";

import { fetchOpsReviews, setOpsReviewHidden } from "./queries";

const KEY = ["ops-vehicle-reviews"];

function Review({ review }: { review: OpsReview }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const change = useMutation({
    mutationFn: (hidden: boolean) => setOpsReviewHidden(review.id, hidden, reason.trim()),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: KEY }),
  });
  return (
    <Card padding="md" className="flex flex-col gap-2">
      <p className="font-semibold text-navy-900">{`${review.score} of 5 · ${review.vehicle_title}`}</p>
      <p className="text-sm text-text-secondary">{`${review.name} about ${review.partner_name}`}</p>
      {review.comment ? <p className="text-sm text-text">{review.comment}</p> : <p className="text-sm text-text-secondary">No comment.</p>}
      {review.reply ? <p className="text-sm text-text-secondary">{`Partner replied: ${review.reply}`}</p> : null}
      {review.hidden ? (
        <>
          <p className="text-sm text-danger-text">{`Hidden: ${review.hidden_reason}`}</p>
          <div>
            <Button variant="secondary" disabled={change.isPending} onClick={() => change.mutate(false)}>
              Show again
            </Button>
          </div>
        </>
      ) : (
        <>
          <Field label="Why hide it" error={missing ? "Say why it is hidden." : undefined}>
            <Input
              maxLength={240}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setMissing(false);
              }}
            />
          </Field>
          <div>
            <Button
              variant="danger"
              disabled={change.isPending}
              onClick={() => (reason.trim() ? change.mutate(true) : setMissing(true))}
            >
              Hide review
            </Button>
          </div>
        </>
      )}
      {change.error ? (
        <p role="alert" className="text-sm text-danger-text">
          {friendlyErrorMessage(change.error)}
        </p>
      ) : null}
    </Card>
  );
}

export function VehicleReviews() {
  const list = useQuery({ queryKey: KEY, queryFn: fetchOpsReviews });
  const rows = list.data ?? [];
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h1 className="text-xl font-bold text-navy-900">Vehicle reviews</h1>
        <p className="text-sm text-text-secondary">The newest 100. Hide one only if it is abusive.</p>
      </div>
      {list.isLoading ? <p className="text-sm text-text-secondary">Loading reviews…</p> : null}
      {list.error ? <p className="text-sm text-danger-text">{friendlyErrorMessage(list.error)}</p> : null}
      {list.data && rows.length === 0 ? (
        <EmptyState title="No reviews yet" description="Reviews appear after completed rentals." />
      ) : null}
      <ul className="flex flex-col gap-3">
        {rows.map((review) => (
          <li key={review.id}>
            <Review review={review} />
          </li>
        ))}
      </ul>
    </section>
  );
}
