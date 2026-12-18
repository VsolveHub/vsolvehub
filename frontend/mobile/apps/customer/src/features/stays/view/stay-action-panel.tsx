// Ported from frontend/apps/customer/features/stays/view/stay-action-panel.tsx
import { ProviderCheckoutHost } from "@vsolve/mobile-core";
import { Sheet, Text, useScrollToError } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Pressable, View } from "react-native";

import type { StayProperty } from "../model";
import { ContactOwnerCard } from "./contact-owner-card";
import { StayQuotePanel } from "./stay-quote-panel";
import { StayVisitPanel } from "./stay-visit-panel";

export type StayActionMode = "enquire" | "visit";

/**
 * "Enquire" or, when the owner offers visiting times, "Visit": one panel with two tabs, shared
 * by the stay page and the list's Enquire sheet.
 */
export function StayActionPanel({
  property,
  mode,
  onModeChange,
  onSelectUnit,
  onViewProperty,
  initialUnitId,
  initialLookId,
}: {
  property: StayProperty;
  mode: StayActionMode;
  onModeChange: (mode: StayActionMode) => void;
  onSelectUnit?: (unitId: string) => void;
  onViewProperty?: () => void;
  /** The room the guest opened from search; enquiries and visits start with it chosen. */
  initialUnitId?: string;
  /** Its look, when the room type has several. */
  initialLookId?: string;
}) {
  const visits = Boolean(property.visits_offered);

  return (
    <ProviderCheckoutHost>
      <ContactOwnerCard key={property.id} propertyId={property.id}>
        {visits ? (
          <View
            accessibilityRole="tablist"
            accessibilityLabel="How to get in touch"
            className="flex-row gap-1 rounded-control border border-line bg-surface-sunken p-1"
          >
            {(
              [
                ["enquire", "Enquire"],
                ["visit", "Visit"],
              ] as const
            ).map(([value, label]) => (
              <Pressable
                key={value}
                accessibilityRole="tab"
                accessibilityState={{ selected: mode === value }}
                onPress={() => onModeChange(value)}
                className={`min-h-11 flex-1 items-center justify-center rounded-control px-3 py-2 ${
                  mode === value ? "bg-surface shadow-xs" : ""
                }`}
              >
                <Text className={`text-xs font-bold ${mode === value ? "text-text" : "text-text-secondary"}`}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {mode === "visit" && visits ? (
          <StayVisitPanel key={initialUnitId} property={property} initialUnitId={initialUnitId} initialLookId={initialLookId} />
        ) : (
          <StayQuotePanel
            key={initialUnitId}
            property={property}
            onSelectUnit={onSelectUnit}
            onViewProperty={onViewProperty}
            onBookVisit={visits ? () => onModeChange("visit") : undefined}
            initialUnitId={initialUnitId}
            lookId={initialLookId}
          />
        )}
      </ContactOwnerCard>
    </ProviderCheckoutHost>
  );
}

/** The panel in a bottom sheet, titled for what the guest is doing. */
export function StayActionSheet({
  open,
  onOpenChange,
  initialMode = "enquire",
  ...panel
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Which tab to show each time the sheet opens. */
  initialMode?: StayActionMode;
  property: StayProperty;
  onSelectUnit?: (unitId: string) => void;
  onViewProperty?: () => void;
  initialUnitId?: string;
  initialLookId?: string;
}) {
  const [mode, setMode] = useState<StayActionMode>(initialMode);
  const [wasOpen, setWasOpen] = useState(open);
  // Opening the sheet starts on the tab that was asked for; closing it keeps what was there.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setMode(initialMode);
  }

  const errorScroll = useScrollToError();
  // As on the website, the title says how the sheet was opened; the tabs inside do not change it.
  return (
    <Sheet webParity errorScroll={errorScroll} open={open} onOpenChange={onOpenChange} title={initialMode === "visit" ? "Book a visit" : "Contact the owner"}>
      <StayActionPanel {...panel} mode={mode} onModeChange={setMode} />
    </Sheet>
  );
}
