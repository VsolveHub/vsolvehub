"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Badge, Button, Card, Spinner } from "@vsolve/ui";

import { useCarOwner, useWomanCheck } from "../queries";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1 text-sm">
      <span className="text-text-secondary">{label}</span>
      <span className="text-right font-medium text-text">{children}</span>
    </div>
  );
}

/** A car owner's car and agreement beside their papers, with the women-only verification. */
export function CarOwnerPanel({ partnerId }: { partnerId: string }) {
  const car = useCarOwner(partnerId);
  const verify = useWomanCheck(partnerId);
  const data = car.data;
  const verified = Boolean(data?.woman_verified_at);

  return (
    <Card className="p-4">
      <h3 className="mb-2 font-semibold text-text">Car and agreement</h3>
      {car.isPending ? <Spinner /> : null}
      {car.isError ? <p className="text-sm text-text-secondary">{friendlyErrorMessage(car.error)}</p> : null}
      {data ? (
        <>
          <Row label="Car">
            {data.colour} {data.make_model} · {data.registration_number}
          </Row>
          <Row label="Passenger seats">{data.passenger_seats}</Row>
          <Row label="Owner agreement">
            <Badge tone={data.terms_accepted_at ? "success" : "danger"}>
              {data.terms_accepted_at ? "Accepted" : "Not accepted"}
            </Badge>
          </Row>
          <Row label="Women-only rides">
            {verified ? (
              <Badge tone="success">Verified woman driver</Badge>
            ) : data.wants_women_only ? (
              <Badge tone="warning">Asked to offer</Badge>
            ) : (
              "Not asked"
            )}
          </Row>
          {verified || data.wants_women_only ? (
            <div className="mt-3 flex flex-col gap-2">
              {!verified ? (
                <p className="text-xs text-text-secondary">Confirm only after checking the ID and selfie show a woman.</p>
              ) : null}
              <div>
                <Button
                  size="sm"
                  variant={verified ? "outline" : "primary"}
                  loading={verify.isPending}
                  loadingLabel="Saving"
                  onClick={() => verify.mutate(!verified)}
                >
                  {verified ? "Remove verification" : "Verify as a woman driver"}
                </Button>
              </div>
            </div>
          ) : null}
          {verify.error ? <p role="alert" className="mt-2 text-sm text-danger-text">{friendlyErrorMessage(verify.error)}</p> : null}
        </>
      ) : null}
    </Card>
  );
}
