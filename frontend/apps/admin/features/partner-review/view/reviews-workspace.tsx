"use client";

import { useState, useEffect, useRef } from "react";

import { SplitView } from "@vsolve/ui";
import { ReviewDetail } from "@/features/partner-review/view/review-detail";
import { ReviewQueue } from "@/features/partner-review/view/review-queue";

export function ReviewsWorkspace() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // True only while the "detail open" history entry this screen pushed is still on the stack.
  const pushedRef = useRef(false);

  useEffect(() => {
    const onPopState = () => {
      if (selectedId) {
        pushedRef.current = false;
        setSelectedId(null);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [selectedId]);

  const handleSelect = (id: string) => {
    // One entry for "a detail is open", not one per application: switching between applications
    // used to stack entries, so Back stepped through them before it would close the detail.
    if (selectedId === null) {
      window.history.pushState({ detailOpen: true }, "", window.location.href);
      pushedRef.current = true;
    }
    setSelectedId(id);
  };

  return (
    <SplitView
      className="min-h-0 flex-1"
      listPaneWidth="lg:w-84 xl:w-[26rem]"
      listPane={<ReviewQueue selectedId={selectedId} onSelect={handleSelect} />}
      detailPane={<ReviewDetail applicationId={selectedId} />}
      showDetailOnMobile={!!selectedId}
      onBack={() => {
        if (pushedRef.current) {
          // popstate closes the detail and clears the flag.
          window.history.back();
        } else {
          setSelectedId(null);
        }
      }}
      mobileDetailTitle="Partner application"
    />
  );
}

