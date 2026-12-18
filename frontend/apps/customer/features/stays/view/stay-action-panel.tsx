"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";

import type { StayProperty } from "../model";
import { ContactOwnerCard } from "./contact-owner-card";
import { StayQuotePanel } from "./stay-quote-panel";
import { StayVisitPanel } from "./stay-visit-panel";

type Mode = "enquire" | "visit";

/**
 * The right-hand panel on a stay. Until the guest unlocks the owner's contact it shows only
 * "Contact Owner"; after that the owner's details, then "Enquire" or, when the owner offers
 * visiting times, "Schedule a visit".
 */
export function StayActionPanel({
  property,
  onSelectUnit,
  onViewProperty,
  initialUnitId,
  initialLookId,
  embedded = false,
  initialMode = "enquire",
}: {
  property: StayProperty;
  onSelectUnit?: (unitId: string) => void;
  onViewProperty?: () => void;
  /** The room the guest opened from search; enquiries and visits start with it chosen. */
  initialUnitId?: string;
  /** Its look, when the room type has several. */
  initialLookId?: string;
  embedded?: boolean;
  initialMode?: Mode;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const visits = Boolean(property.visits_offered);
  const frame = embedded
    ? "space-y-4"
    : "rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-raised";

  return (
    <div className={frame}>
      {embedded ? null : (
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-bold text-text">Contact the owner</h2>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
            <ShieldCheck className="size-3.5" aria-hidden />
            Verified host
          </span>
        </div>
      )}

      <div className={embedded ? "" : "mt-4"}>
        <ContactOwnerCard propertyId={property.id}>
          {visits ? (
            <div
              role="tablist"
              aria-label="How to get in touch"
              className="mt-4 grid grid-cols-2 gap-1 rounded-control border border-line bg-surface-sunken p-1"
            >
              {(
                [
                  ["enquire", "Enquire"],
                  ["visit", "Visit"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={mode === value}
                  onClick={() => setMode(value)}
                  className={`min-h-11 rounded-[calc(var(--radius-control)-2px)] px-3 py-2 text-xs font-bold transition ${
                    mode === value
                      ? "bg-surface text-text shadow-xs"
                      : "text-text-secondary hover:text-text"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}

          <div className="mt-4">
            {mode === "visit" && visits ? (
              <StayVisitPanel
                property={property}
                initialUnitId={initialUnitId}
                initialLookId={initialLookId}
              />
            ) : (
              <StayQuotePanel
                property={property}
                onSelectUnit={onSelectUnit}
                onViewProperty={onViewProperty}
                onBookVisit={visits ? () => setMode("visit") : undefined}
                initialUnitId={initialUnitId}
                lookId={initialLookId}
                embedded
              />
            )}
          </div>
        </ContactOwnerCard>
      </div>
    </div>
  );
}
