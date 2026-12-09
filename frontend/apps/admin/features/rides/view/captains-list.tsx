"use client";

import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, LoadMore, Select, Spinner } from "@vsolve/ui";
import { useState } from "react";

import { VEHICLE_TYPES, canChangeVehicleType } from "../model";
import { captainsKey, fetchCaptainsPage, useSetVehicleType, type OpsCaptain, type VehicleType } from "../queries";
import { Stacked, Table, Td, Th, approvalTone, codeText, vehicleLabel } from "./layout";

const WHEN = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** Operations corrects the vehicle type during the review (Taxi brief D4); the server refuses it after approval. */
function ChangeVehicleType({ captain, onClose }: { captain: OpsCaptain; onClose: () => void }) {
  const save = useSetVehicleType();
  const [type, setType] = useState<VehicleType>(captain.vehicle?.vehicle_type ?? "BIKE");

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !save.isPending) onClose();
      }}
      title={`Change ${captain.name}'s vehicle type?`}
      description="Only while the application is in review. Check the vehicle's papers match the new type."
      footer={
        <>
          <Button variant="outline" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            loadingLabel="Saving"
            disabled={type === captain.vehicle?.vehicle_type}
            onClick={() => save.mutate({ partnerId: captain.partner_id, vehicleType: type }, { onSuccess: onClose })}
          >
            Save type
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Vehicle type" required>
          <Select value={type} onChange={(e) => setType(e.target.value as VehicleType)}>
            {VEHICLE_TYPES.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        {save.error ? (
          <p role="alert" className="rounded-lg bg-danger-surface px-3 py-2 text-sm text-danger-text">
            {friendlyErrorMessage(save.error)}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

/** Captains with vehicle, approval, pass, duty, rating and cancels. Approval stays in Applications. */
export function CaptainsList() {
  const list = usePagedList(captainsKey, (cursor) => fetchCaptainsPage(cursor));
  const [changing, setChanging] = useState<OpsCaptain | null>(null);

  if (list.isLoading) return <Spinner />;
  if (list.error) {
    return (
      <ErrorState
        title="We couldn't load captains"
        message={friendlyErrorMessage(list.error)}
        actionLabel="Try again"
        onAction={() => void list.refetch()}
      />
    );
  }
  if (list.items.length === 0) {
    return <EmptyState title="No captains yet" description="Partners who apply to give rides show up here." />;
  }

  return (
    <div className="flex flex-col gap-4">
      <Table
        head={
          <>
            <Th>Captain</Th>
            <Th>Vehicle</Th>
            <Th>Application</Th>
            <Th>Duty</Th>
            <Th>Pass ends</Th>
            <Th numeric>Rides completed</Th>
            <Th numeric>Rating</Th>
            <Th numeric>Cancellations</Th>
          </>
        }
      >
        {list.items.map((captain) => (
          <tr key={captain.partner_id} className="hover:bg-surface-sunken">
            <Td>
              <Stacked main={captain.name} sub={captain.phone_number} />
            </Td>
            <Td>
              {captain.vehicle ? (
                <>
                  <Stacked
                    main={`${vehicleLabel(captain.vehicle.vehicle_type)} · ${captain.vehicle.registration_number}`}
                    sub={`${captain.vehicle.make_model}, ${captain.vehicle.colour}`}
                  />
                  {canChangeVehicleType(captain.approval) ? (
                    <Button size="sm" variant="outline" className="mt-2" onClick={() => setChanging(captain)}>
                      Change type
                    </Button>
                  ) : null}
                </>
              ) : (
                <span className="text-text-secondary">No vehicle added</span>
              )}
            </Td>
            <Td>
              <Badge tone={approvalTone(captain.approval)}>{codeText(captain.approval)}</Badge>
            </Td>
            <Td>
              {captain.on_duty ? <Badge tone="success">On duty</Badge> : <Badge tone="neutral">Off duty</Badge>}
            </Td>
            <Td className="whitespace-nowrap">
              {captain.pass_ends_at ? (
                WHEN.format(new Date(captain.pass_ends_at))
              ) : (
                <span className="text-text-secondary">No pass</span>
              )}
            </Td>
            <Td numeric>{captain.rides_completed}</Td>
            <Td numeric>{captain.rating != null ? `★ ${captain.rating.toFixed(1)}` : "No ratings yet"}</Td>
            <Td numeric>{captain.cancels}</Td>
          </tr>
        ))}
      </Table>
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} label="Load more captains" />
      {changing ? <ChangeVehicleType captain={changing} onClose={() => setChanging(null)} /> : null}
    </div>
  );
}
