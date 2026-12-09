// Ported from the web checkout's <AddressStage presentation="none">
import { useState } from "react";

import { CrewAddressPicker } from "@/features/crew/view/crew-address-picker";

/**
 * The address dialog behind checkout's and a rental's **Add address** / **Edit**: the website's
 * list, location step, add form and edit form, with nothing drawn on the page itself.
 */
export interface AddressSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedAddressId: string | null;
  onSelect: (addressId: string) => void;
}

export function AddressSheet({ open, onOpenChange, selectedAddressId, onSelect }: AddressSheetProps) {
  // The dialog opens on a counter: each time the caller's flag turns on is a fresh request.
  const [openSignal, setOpenSignal] = useState(0);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpenSignal(openSignal + 1);
  }

  return (
    <CrewAddressPicker
      presentation="none"
      variantId={null}
      showCoverage={false}
      openSignal={openSignal}
      onClose={() => onOpenChange(false)}
      selectedAddressId={selectedAddressId}
      onSelect={onSelect}
    />
  );
}
