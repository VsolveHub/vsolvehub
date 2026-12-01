"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { SplitView } from "@vsolve/ui";
import { PartnerDirectory } from "@/features/partners/view/partner-directory";
import { PartnerRecord } from "@/features/partners/view/partner-record";
import type { PartnerDirectoryFilters } from "@/features/partners/queries";

export function PartnersWorkspace() {
  const [filters, setFilters] = useState<PartnerDirectoryFilters>({});
  // `?partner=` opens one record, from a link on the customer record.
  const params = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(() => params?.get("partner") ?? null);
  const selectedIdRef = useRef<string | null>(selectedId);
  // True only when this screen pushed the "detail open" history entry. A record opened from a
  // `?partner=` link has none, so Back must close the detail, not leave the page.
  const pushedRef = useRef(false);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    const onPopState = () => {
      if (selectedIdRef.current !== null) {
        pushedRef.current = false;
        setSelectedId(null);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const handleSelect = (id: string) => {
    // Outside the state updater: an updater must be pure. Pushing history from one updated the
    // Router mid-render ("Cannot update a component while rendering") and, as updaters can run
    // twice, could stack two entries so Back needed two presses.
    if (selectedIdRef.current === null) {
      window.history.pushState({ detailOpen: true }, "", window.location.href);
      pushedRef.current = true;
    }
    selectedIdRef.current = id;
    setSelectedId(id);
  };

  return (
    <SplitView
      className="min-h-0 flex-1"
      listPaneWidth="lg:w-[20rem] xl:w-[26rem]"
      listPane={
        <PartnerDirectory
          filters={filters}
          onFiltersChange={setFilters}
          selectedId={selectedId}
          onSelect={handleSelect}
        />
      }
      detailPane={<PartnerRecord partnerId={selectedId} />}
      showDetailOnMobile={selectedId !== null}
      onBack={() => {
        if (pushedRef.current) {
          window.history.back();
        } else {
          selectedIdRef.current = null;
          setSelectedId(null);
        }
      }}
      mobileDetailTitle="Partners"
    />
  );
}
