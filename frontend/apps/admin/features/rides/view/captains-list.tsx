"use client";

import { friendlyErrorMessage, usePagedList } from "@vsolve/query";
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, LoadMore, Select, Spinner, formatMoney } from "@vsolve/ui";
import { Ban, Pencil, Star } from "lucide-react";
import { useState } from "react";

import { VEHICLE_TYPES, canChangeVehicleType } from "../model";
import { captainsKey, fetchCaptainsPage, useSetVehicleType, type OpsCaptain, type VehicleType } from "../queries";
import { Table, Td, Th, approvalTone, codeText, vehicleLabel } from "./layout";

/** Operations corrects the vehicle type during the review (Taxi brief D4); the server refuses it after approval. */
function ChangeVehicleType({ captain, onClose }: { captain: OpsCaptain; onClose: () => void }) {
  const save = useSetVehicleType();
  const [type, setType] = useState<VehicleType>(captain.vehicle?.vehicle_type ?? "BIKE");

  return (
    <Dialog
      open
      closeButtonOnly
      onOpenChange={(next) => {
        if (!next && !save.isPending) onClose();
      }}
      title={`Change ${captain.name}'s vehicle type?`}
      description="Only while the application is in review. Check the vehicle's papers match the new type."
      footer={
        <Button
          loading={save.isPending}
          loadingLabel="Saving"
          disabled={type === captain.vehicle?.vehicle_type}
          onClick={() => save.mutate({ partnerId: captain.partner_id, vehicleType: type }, { onSuccess: onClose })}
        >
          Save type
        </Button>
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

/** Captains with vehicle, approval, duty, daily fee due, rating and cancels. Approval stays in Applications. */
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
            <Th numeric>Fee due</Th>
            <Th numeric>Rides</Th>
            <Th numeric>Rating</Th>
            <Th numeric>Cancels</Th>
          </>
        }
      >
        {list.items.map((captain) => (
          <tr key={captain.partner_id} className="hover:bg-surface-sunken">
            <Td>
              <div className="whitespace-nowrap font-semibold text-text">{captain.name}</div>
              <div className="whitespace-nowrap text-xs text-text-secondary">{captain.phone_number}</div>
            </Td>
            <Td className="w-full">
              {captain.vehicle ? (
                <>
                  <div className="flex items-center gap-1">
                    <span className="font-medium text-text">
                      {`${vehicleLabel(captain.vehicle.vehicle_type)} · ${captain.vehicle.registration_number}`}
                    </span>
                    {canChangeVehicleType(captain.approval) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="-my-2"
                        aria-label="Change type"
                        title="Change type"
                        onClick={() => setChanging(captain)}
                      >
                        <Pencil className="size-4" aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                  <div className="text-xs text-text-secondary">{`${captain.vehicle.make_model}, ${captain.vehicle.colour}`}</div>
                </>
              ) : (
                <span className="text-text-secondary">No vehicle added</span>
              )}
            </Td>
            <Td className="whitespace-nowrap">
              <Badge tone={approvalTone(captain.approval)}>{codeText(captain.approval)}</Badge>
            </Td>
            <Td className="whitespace-nowrap">
              <span className="flex items-center gap-2 text-text-secondary">
                <span
                  aria-hidden
                  className={`size-2 rounded-full ${captain.on_duty ? "bg-success-text" : "bg-line-strong"}`}
                />
                {captain.on_duty ? "On duty" : "Off duty"}
              </span>
            </Td>
            <Td numeric>
              {captain.fee_due_paise > 0 ? (
                <span className="font-semibold text-danger-text">{formatMoney(captain.fee_due_paise)}</span>
              ) : (
                <span className="text-text-muted" title="Nothing due">
                  —<span className="sr-only">Nothing due</span>
                </span>
              )}
            </Td>
            <Td numeric>{captain.rides_completed}</Td>
            <Td numeric>
              {captain.rating != null ? (
                <span className="inline-flex items-center gap-1">
                  <Star className="size-3.5 fill-current text-action" aria-hidden />
                  {captain.rating.toFixed(1)}
                </span>
              ) : (
                <span className="text-text-muted" title="No ratings yet">
                  —<span className="sr-only">No ratings yet</span>
                </span>
              )}
            </Td>
            <Td numeric>
              <span className="inline-flex items-center gap-1">
                <Ban className="size-3.5 text-text-muted" aria-hidden />
                {captain.cancels}
              </span>
            </Td>
          </tr>
        ))}
      </Table>
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onLoadMore={list.loadMore} label="Load more captains" />
      {changing ? <ChangeVehicleType captain={changing} onClose={() => setChanging(null)} /> : null}
    </div>
  );
}
