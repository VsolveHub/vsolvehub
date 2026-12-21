"use client";

import type { Schemas } from "@vsolve/api-client";
import { Badge, Button, Input } from "@vsolve/ui";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useDismissAreaRequest } from "@/features/area-requests/queries";
import {
  useRemoveApplicationArea,
  useServiceAreas,
} from "@/features/partner-review/queries";

import { EmployerDetailsSection } from "./employer-sections";
import { formatIstShort } from "../../model/unified-meta";

type ApplicationDetail = Schemas["OperationsPartnerApplicationDetail"];
type PartnerRecord = Schemas["OperationsPartnerDetail"];

export interface OverviewTradeTabProps {
  application: ApplicationDetail | undefined;
  partner: PartnerRecord | undefined;
  isMine: boolean;
  onPrefillRequestChanges: (prefillMessage: string) => void;
}

function ChipList({
  items,
  empty,
}: {
  items: { code: string; name: string }[];
  empty: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");
  if (items.length === 0) return <p className="text-sm text-text-muted">{empty}</p>;
  const filtered = items.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()));
  const visible = expanded ? filtered : items.slice(0, 6);
  return (
    <div className="space-y-3">
      {expanded && items.length > 6 ? <Input type="search" aria-label="Search items in this section" placeholder="Search this list" value={search} onChange={(event) => setSearch(event.target.value)} /> : null}
      <ul className="divide-y divide-line">
        {visible.map((item, index) => <li key={`${item.code}:${index}`} className="break-words py-2 text-sm leading-relaxed text-text">{item.name}</li>)}
      </ul>
      {visible.length === 0 ? <p className="text-sm text-text-secondary">No matches. Try another search.</p> : null}
      {items.length > 6 ? <Button size="sm" variant="ghost" onClick={() => { setExpanded(!expanded); setSearch(""); }}>{expanded ? "Show fewer" : `View all ${items.length}`}</Button> : null}
    </div>
  );
}

function pinStatusTone(status: string): string {
  if (status === "READY" || status === "DONE") {
    return "border-success-line bg-success-surface text-success-text";
  }
  if (status === "NOT_VALID") return "border-danger-line bg-danger-surface text-danger-text";
  return "border-line bg-surface-sunken text-text-secondary";
}

export function OverviewTradeTab({
  application,
  partner,
  isMine,
  onPrefillRequestChanges,
}: OverviewTradeTabProps) {
  const serviceAreasQuery = useServiceAreas();
  const removeArea = useRemoveApplicationArea();
  const dismissAreaRequest = useDismissAreaRequest();

  const areaNameMap = useMemo(() => {
    const list = Array.isArray(serviceAreasQuery.data) ? serviceAreasQuery.data : [];
    return new Map<string, string>(
      list.map((area: { id: string; name: string }) => [area.id, area.name]),
    );
  }, [serviceAreasQuery.data]);

  const changeRequestMessage =
    application?.change_request_message || partner?.change_request_message || "";
  const biography = application?.biography || partner?.biography || "";
  const status = application?.status ?? partner?.application_status ?? "";

  const readyPin = (application?.area_requests ?? []).find((req) => req.status === "READY");

  const skillItems = partner?.skills?.length
    ? partner.skills
    : (application?.skill_codes ?? []).map((code) => ({
        code,
        name: code.replace(/_/g, " "),
      }));

  const serviceItems = partner?.services ?? [];
  const track = application?.track;

  return (
    <div className="min-w-0 space-y-5">
      {(application?.services_not_offered?.length ?? 0) > 0 ? (
        <details className="rounded-card border border-warning-line bg-warning-surface p-4 text-sm text-warning-text">
          <summary className="cursor-pointer font-semibold">Service configuration needs attention: {application!.services_not_offered!.length} services have coverage mismatches</summary>
          <p className="mt-2 leading-relaxed">Review these services against the selected areas before making a decision.</p>
          <ul className="mt-3 list-disc space-y-1 pl-5">{application!.services_not_offered!.map((name, index) => <li key={index}>{name}</li>)}</ul>
        </details>
      ) : null}
      {changeRequestMessage ? (
        <div className="space-y-1 rounded-card border border-warning-line bg-warning-surface p-3.5 text-xs text-warning-text">
          <p className="font-bold uppercase tracking-wider">Changes requested from partner</p>
          <p>&ldquo;{changeRequestMessage}&rdquo;</p>
        </div>
      ) : null}

      {readyPin && isMine && status === "UNDER_REVIEW" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-success-line bg-success-surface p-3.5 text-xs text-success-text">
          <div>
            <p className="font-bold">
              Requested PIN {readyPin.postal_code} is now live in{" "}
              {readyPin.covering_area_name ?? "an active area"}
            </p>
            <p className="mt-0.5 opacity-90">
              Pre-fill a change request so the partner can add this area and resubmit.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() =>
              onPrefillRequestChanges(
                `PIN ${readyPin.postal_code} is now covered by ${readyPin.covering_area_name ?? "an active area"}. Please add this area to your application and resubmit.`,
              )
            }
          >
            Send back to add PIN
          </Button>
        </div>
      ) : null}

      {biography ? (
        <div className="rounded-card border border-line bg-canvas p-3.5 text-xs leading-relaxed text-text sm:text-sm">
          &ldquo;{biography}&rdquo;
        </div>
      ) : null}

      {application ? <EmployerDetailsSection application={application} /> : null}

      <div className="grid grid-cols-1 items-start gap-4 2xl:grid-cols-2">
        <div className="min-w-0 space-y-2 rounded-card border border-line bg-surface p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-text-secondary">
            Skills ({skillItems.length})
          </h3>
          <ChipList items={skillItems} empty="No skills recorded." />
        </div>

        <div className="min-w-0 space-y-2 rounded-card border border-line bg-surface p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-text-secondary">
            Enabled services (
            {serviceItems.length || application?.service_variant_ids?.length || 0})
          </h3>
          {serviceItems.length > 0 ? (
            <ChipList items={serviceItems} empty="No services enabled." />
          ) : application && application.service_variant_ids.length > 0 ? (
            <p className="text-xs text-text-secondary">
              {application.service_variant_ids.length} service
              {application.service_variant_ids.length === 1 ? "" : "s"} enabled
            </p>
          ) : (
            <p className="text-xs text-text-muted">No services enabled.</p>
          )}
        </div>
      </div>

      {track === "SERVICES" ? (
        <div className="space-y-3 rounded-card border border-line bg-canvas p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-text-secondary">
              Service areas &amp; requested PINs
            </h3>
            {application && application.service_area_ids.length > 0 ? (
              (application.services_not_offered ?? []).length === 0 ? (
                <span className="text-xs font-semibold text-success-text">
                  ✓ All selected services offered here
                </span>
              ) : (
                <span className="text-xs font-semibold text-warning-text">
                  {application.services_not_offered?.length} service mismatches; see the notice above
                </span>
              )
            ) : (
              <span className="text-xs font-semibold text-warning-text">
                No active service area selected
              </span>
            )}
          </div>

          {application && application.service_area_ids.length > 0 ? (
            <div className="grid gap-2">
              {application.service_area_ids.map((areaId) => {
                const detail = (application.area_details ?? []).find(
                  (item) => item.service_area_id === areaId,
                );
                const name = detail?.name ?? areaNameMap.get(areaId) ?? areaId.slice(0, 8);
                const mismatch = detail ? !detail.offers_partner_trades : false;

                return (
                  <div
                    key={areaId}
                    className={[
                      "inline-flex flex-wrap items-center gap-2 rounded-control border bg-surface px-3 py-1.5 text-xs",
                      mismatch ? "border-warning-line" : "border-line",
                    ].join(" ")}
                  >
                    <span className="font-bold text-text">{name}</span>
                    {detail?.zone ? (
                      <span className="rounded border border-line bg-surface-sunken px-1.5 py-0.5 text-xs text-text-secondary">
                        {detail.zone}
                      </span>
                    ) : null}
                    {detail ? (
                      <span
                        className={
                          detail.hours_set
                            ? "font-semibold text-success-text"
                            : "font-semibold text-danger-text"
                        }
                      >
                        {detail.hours_set ? "Hours ✓" : "No hours"}
                      </span>
                    ) : null}
                    {mismatch ? <Badge tone="warning">No matching services</Badge> : null}
                    {detail?.added_by_partner_at ? (
                      <Badge tone="info">Added by partner · {formatIstShort(detail.added_by_partner_at)}</Badge>
                    ) : null}
                    {isMine ? (
                      <button
                        type="button"
                        disabled={removeArea.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Remove ${name} from this application? The area will be converted to a requested PIN and associated working hours will be removed.`,
                            )
                          ) {
                            removeArea.mutate({
                              applicationId: application.id,
                              serviceAreaId: areaId,
                              expectedVersion: application.version,
                            });
                          }
                        }}
                        className="font-semibold text-danger-text hover:underline"
                      >
                        {mismatch ? `Approve without ${name}` : "Remove"}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : !application && partner ? (
            <ChipList items={partner.service_areas} empty="No service areas assigned." />
          ) : null}

          {application && (application.area_requests?.length ?? 0) > 0 ? (
            <div className="overflow-x-auto pt-2">
              <table className="w-full overflow-hidden rounded-control border border-line text-left text-xs">
                <thead className="bg-surface-sunken text-text-secondary">
                  <tr>
                    <th className="p-2.5 font-semibold">Requested PIN</th>
                    <th className="p-2.5 font-semibold">Live status</th>
                    <th className="p-2.5 font-semibold">Place</th>
                    <th className="p-2.5 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {application.area_requests!.map((req) => (
                    <tr key={req.id}>
                      <td className="p-2.5 font-mono font-bold text-text">{req.postal_code}</td>
                      <td className="p-2.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${pinStatusTone(req.status)}`}
                        >
                          {req.status === "READY"
                            ? `Ready · ${req.covering_area_name ?? "area"}`
                            : req.status}
                        </span>
                      </td>
                      <td className="p-2.5 text-text-secondary">{req.place || "—"}</td>
                      <td className="p-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/operations/areas?pin=${req.postal_code}`}
                            className="font-semibold text-text-link hover:underline"
                          >
                            Link PIN to area ↗
                          </Link>
                          {req.status !== "NOT_VALID" && req.status !== "DONE" && isMine ? (
                            <button
                              type="button"
                              disabled={dismissAreaRequest.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Mark requested PIN ${req.postal_code} as not valid / dismissed?`,
                                  )
                                ) {
                                  dismissAreaRequest.mutate({
                                    postalCode: req.postal_code,
                                    applicationId: application.id,
                                    reason: "Marked not valid during application review",
                                  });
                                }
                              }}
                              className="font-semibold text-danger-text hover:underline"
                            >
                              Mark not valid
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
