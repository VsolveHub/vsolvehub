"use client";

import { useMemo, useState } from "react";
import { Badge, Button, EmptyState, ErrorState, Input, PageHeader, Select, Spinner } from "@vsolve/ui";
import { describeError } from "@vsolve/query";
import { MapPin, Plus, Search, Settings2, Upload } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useServiceAreas } from "../queries";
import { AreaDetailDrawer } from "./area-detail-drawer";
import { BulkPinDialog } from "./bulk-pin-dialog";
import { NewAreaDialog } from "./new-area-dialog";

export function AreasPage() {
  const searchParams = useSearchParams();
  const initialPin = searchParams?.get("pin") ?? "";

  const { data: areas = [], isLoading, error, refetch } = useServiceAreas();

  // "Link PIN to an area…" arrives with ?pin=. That PIN is usually in no area yet, so it is not a
  // search filter: the list stays whole, and the PIN is prefilled in whichever area is opened.
  const [search, setSearch] = useState("");
  const [selectedZone, setSelectedZone] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACCEPTING" | "PAUSED">("ALL");

  const [activeAreaId, setActiveAreaId] = useState<string | null>(null);
  const [isNewAreaOpen, setIsNewAreaOpen] = useState(false);
  const [isBulkPinOpen, setIsBulkPinOpen] = useState(false);

  // Extract unique zones
  const zones = useMemo(() => {
    const set = new Set<string>();
    areas.forEach((a) => {
      if (a.zone?.trim()) set.add(a.zone.trim());
    });
    return Array.from(set).sort();
  }, [areas]);

  // Filtered areas
  const filteredAreas = useMemo(() => {
    return areas.filter((area) => {
      if (selectedZone !== "ALL" && area.zone !== selectedZone) {
        return false;
      }
      if (statusFilter === "ACCEPTING" && !area.is_accepting_partners) {
        return false;
      }
      if (statusFilter === "PAUSED" && area.is_accepting_partners) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        const matchesName = area.name.toLowerCase().includes(q);
        const matchesSlug = area.slug.toLowerCase().includes(q);
        const matchesZone = (area.zone || "").toLowerCase().includes(q);
        const matchesPin = area.postal_codes.some((p) => p.includes(q));
        if (!matchesName && !matchesSlug && !matchesZone && !matchesPin) {
          return false;
        }
      }
      return true;
    });
  }, [areas, selectedZone, statusFilter, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Service Areas"
        description="Manage geographic operational areas, PIN code coverage, and trade capabilities."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => setIsBulkPinOpen(true)}
              className="text-xs"
            >
              <Upload className="w-3.5 h-3.5 mr-1.5" />
              Bulk PINs
            </Button>
            <Button
              variant="primary"
              onClick={() => setIsNewAreaOpen(true)}
              className="text-xs"
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              New Service Area
            </Button>
          </div>
        }
      />

      {initialPin ? (
        <div className="rounded border border-info-line bg-info-surface p-3 text-xs text-info-text">
          Open the area that should cover PIN <span className="font-mono font-bold">{initialPin}</span>,
          then choose Add PIN. If we have not loaded this PIN yet, you will be asked for its city and
          state.
        </div>
      ) : null}

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface p-3">
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-text-muted" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by name, slug, zone, PIN..."
              className="pl-8 text-xs"
            />
          </div>

          <div className="flex w-full items-center gap-2 text-xs text-text-secondary sm:w-auto">
            <span className="shrink-0 font-medium">Zone:</span>
            <Select
              aria-label="Zone"
              value={selectedZone}
              onChange={(e) => setSelectedZone(e.target.value)}
              className="w-full py-2 text-sm sm:w-40 sm:text-xs"
            >
              <option value="ALL">All Zones ({zones.length})</option>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex w-full items-center gap-2 text-xs text-text-secondary sm:w-auto">
            <span className="shrink-0 font-medium">Status:</span>
            <Select
              aria-label="Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="w-full py-2 text-sm sm:w-44 sm:text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACCEPTING">Accepting Partners</option>
              <option value="PAUSED">Paused</option>
            </Select>
          </div>
        </div>

        <div className="text-xs text-text-muted font-medium">
          Showing {filteredAreas.length} of {areas.length} areas
        </div>
      </div>

      {/* Main Content Table */}
      {isLoading ? (
        <div className="flex justify-center p-12">
          <Spinner />
        </div>
      ) : error ? (
        <ErrorState
          title="Could not load service areas"
          message={describeError(error).message}
          actionLabel="Try Again"
          onAction={() => refetch()}
        />
      ) : filteredAreas.length === 0 ? (
        <EmptyState
          icon={<MapPin className="h-8 w-8 text-text-muted" />}
          title="No service areas found"
          description={
            search || selectedZone !== "ALL" || statusFilter !== "ALL"
              ? "No areas match your current filter criteria."
              : "No service areas have been created yet."
          }
        />
      ) : (
        <div className="lg:overflow-x-auto lg:rounded-control lg:border lg:border-line lg:bg-surface">
          <table className="block w-full text-left text-xs lg:table lg:divide-y lg:divide-line">
            <thead className="hidden bg-surface-sunken font-semibold text-text-secondary lg:table-header-group">
              <tr>
                <th className="p-3 lg:px-3 xl:px-4">Service Area</th>
                <th className="p-3 lg:px-3 xl:px-4">Accepting</th>
                <th className="p-3 text-right lg:px-3 xl:px-4">PINs</th>
                <th className="p-3 text-right lg:px-3 xl:px-4">Services</th>
                <th className="p-3 text-right lg:px-3 xl:px-4">Partners</th>
                <th className="p-3 text-right lg:px-3 xl:px-4">Action</th>
              </tr>
            </thead>
            <tbody className="block space-y-3 lg:table-row-group lg:space-y-0 lg:divide-y lg:divide-line">
              {filteredAreas.map((area) => (
                <tr
                  key={area.id}
                  onClick={() => setActiveAreaId(area.id)}
                  className="block cursor-pointer space-y-1.5 rounded-control border border-line bg-surface p-3.5 transition-colors hover:bg-surface-hover/60 lg:table-row lg:space-y-0 lg:rounded-none lg:border-0 lg:p-0"
                >
                  <td className="block pb-2 border-b border-line/60 lg:table-cell lg:border-b-0 lg:px-3 lg:py-3 xl:px-4">
                    <span className="block text-sm font-bold text-text">{area.name}</span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs text-text-muted">{area.slug}</span>
                      <span className="hidden items-center gap-1.5 lg:inline-flex">
                        {area.zone ? (
                          <Badge tone="neutral" className="whitespace-nowrap">
                            {area.zone}
                          </Badge>
                        ) : null}
                        <span className="font-mono text-xs font-medium text-text-secondary">
                          {area.state_code}
                        </span>
                      </span>
                    </div>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 lg:hidden">
                    <span className="font-medium text-text-secondary">Zone</span>
                    {area.zone ? (
                      <Badge tone="neutral">{area.zone}</Badge>
                    ) : (
                      <span className="text-text-muted italic">—</span>
                    )}
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 font-mono text-text-secondary lg:hidden">
                    <span className="font-sans font-medium text-text-secondary">State</span>
                    <span>{area.state_code}</span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 lg:table-cell lg:px-3 lg:py-3 xl:px-4">
                    <span className="font-medium text-text-secondary lg:hidden">Accepting</span>
                    <Badge
                      tone={area.is_accepting_partners ? "success" : "warning"}
                      className="whitespace-nowrap"
                    >
                      {area.is_accepting_partners ? "Accepting" : "Paused"}
                    </Badge>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 font-mono font-semibold text-text tabular-nums lg:table-cell lg:px-3 lg:py-3 xl:px-4 lg:text-right">
                    <span className="font-sans font-medium text-text-secondary lg:hidden">PIN Codes</span>
                    <span>{area.postal_code_count ?? area.postal_codes?.length ?? 0}</span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 text-text-secondary tabular-nums lg:table-cell lg:px-3 lg:py-3 xl:px-4 lg:text-right">
                    <span className="font-medium text-text-secondary lg:hidden">Active Services</span>
                    <span>
                      {typeof area.services_active_count === "number" &&
                      typeof area.services_total_count === "number"
                        ? `${area.services_active_count} / ${area.services_total_count}`
                        : "—"}
                    </span>
                  </td>
                  <td className="flex items-center justify-between gap-3 py-1 font-extrabold text-success-text tabular-nums lg:table-cell lg:px-3 lg:py-3 xl:px-4 lg:text-right">
                    <span className="font-medium text-text-secondary lg:hidden">Partners</span>
                    <span>{area.partner_count}</span>
                  </td>
                  <td
                    className="flex justify-end pt-2 border-t border-line/60 lg:table-cell lg:border-t-0 lg:px-3 lg:py-3 xl:px-4 lg:text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setActiveAreaId(area.id)}
                      className="min-h-8 px-2.5 py-1 text-xs font-medium whitespace-nowrap hover:border-action-secondary hover:text-action-secondary inline-flex items-center"
                    >
                      <Settings2 className="w-3.5 h-3.5 mr-1 text-text-muted shrink-0" />
                      Configure
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modals and Drawers */}
      <NewAreaDialog
        open={isNewAreaOpen}
        onOpenChange={setIsNewAreaOpen}
        onSuccess={(id) => setActiveAreaId(id)}
      />

      <BulkPinDialog
        open={isBulkPinOpen}
        onOpenChange={setIsBulkPinOpen}
        areas={areas}
        initialAreaId={activeAreaId ?? undefined}
      />

      <AreaDetailDrawer
        initialPin={initialPin}
        areaId={activeAreaId}
        onClose={() => setActiveAreaId(null)}
      />
    </div>
  );
}
