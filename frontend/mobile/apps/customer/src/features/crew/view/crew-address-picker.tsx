// Ported from frontend/apps/customer/features/crew/view/crew-address-picker.tsx
import type { Schemas } from "@vsolve/api-client";
import { describeError } from "@vsolve/query/native";
import { useEffect, useRef, useState } from "react";

import { coordsOnlyAddress, getDevicePosition, locateErrorMessage } from "@/features/addresses/locate-device";
import { useAddresses, useCreateAddress, useReverseGeocode, useUpdateAddress } from "@/features/addresses/queries";
import { useServiceability } from "@/features/booking/queries";
import { AddressStage } from "@/features/booking/view/address-stage";

/**
 * The address control for checkout, rentals, crew booking and the request flow: the website's
 * `AddressStage` with the address book's own queries behind it, so there is one place a Customer
 * creates an address and it behaves the same everywhere.
 *
 * Serviceability is checked and never blocks — the same `POST /serviceability/check/` the cart
 * runs. What refuses is the server: the rate card for a crew, the submit command for a request.
 */

type Address = Schemas["Address"];

export interface CrewAddressPickerProps {
  /** Narrows the coverage check to one service, or null for the address alone. */
  variantId: string | null;
  selectedAddressId: string | null;
  onSelect: (addressId: string) => void;
  /** See `AddressStage`'s own prop. The phone flows use their own row and pass `none`. */
  presentation?: "card" | "row" | "none";
  /** Opens the dialog from outside, for a caller with its own trigger row. */
  openSignal?: number;
  onClose?: () => void;
  /** False when the screen already states coverage for the chosen address itself. */
  showCoverage?: boolean;
  /** Called whenever the resolved address changes, including on first load. */
  onResolved?: (address: Address | null) => void;
}

export function CrewAddressPicker({
  variantId,
  selectedAddressId,
  onSelect,
  presentation = "card",
  openSignal,
  onClose,
  showCoverage = true,
  onResolved,
}: CrewAddressPickerProps) {
  const [locationError, setLocationError] = useState<string | null>(null);

  const addressesQuery = useAddresses();
  const addresses = addressesQuery.data ?? [];
  const selected = addresses.find((address) => address.id === selectedAddressId) ?? null;

  const reverseGeocode = useReverseGeocode();
  const createAddress = useCreateAddress();
  const updateAddress = useUpdateAddress();

  const serviceabilityQuery = useServiceability({
    postalCode: showCoverage ? (selected?.postal_code ?? null) : null,
    serviceVariantId: variantId,
  });

  /**
   * Coverage for the pincode being *typed*, a different question from coverage for the chosen
   * address. Six characters or nothing, so a half-typed pincode does not send a request per key.
   */
  const [draftPostalCode, setDraftPostalCode] = useState("");
  const draftServiceabilityQuery = useServiceability({
    postalCode: draftPostalCode.trim().length === 6 ? draftPostalCode.trim() : null,
    serviceVariantId: variantId,
  });

  // Reported from an effect because the address list arrives asynchronously. Keyed on the id so a
  // refetch that returns an equal-but-new object does not re-notify on every poll.
  const reportedId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (onResolved === undefined) return;
    const resolvedId = selected?.id ?? null;
    if (reportedId.current === resolvedId) return;
    reportedId.current = resolvedId;
    onResolved(selected);
  }, [onResolved, selected]);

  /** The device's position, resolved into address fields. **Saves nothing.** */
  async function locate(): Promise<Schemas["ReverseGeocodeResponse"] | null> {
    setLocationError(null);
    try {
      const position = await getDevicePosition();
      const latitude = position.coords.latitude.toFixed(6);
      const longitude = position.coords.longitude.toFixed(6);
      try {
        return await reverseGeocode.mutateAsync({ latitude, longitude });
      } catch {
        return coordsOnlyAddress(latitude, longitude);
      }
    } catch (error) {
      setLocationError(locateErrorMessage(error));
      return null;
    }
  }

  /** Writes the address the Customer checked. Returns null so the form can stay open. */
  async function create(request: Schemas["AddressRequest"]): Promise<Schemas["Address"] | null> {
    try {
      return await createAddress.mutateAsync({
        ...request,
        // The first address a Customer saves becomes their default.
        is_default: addresses.length === 0,
      });
    } catch {
      return null; // `createError` renders inside the form.
    }
  }

  return (
    <AddressStage
      addresses={addresses}
      isLoading={addressesQuery.isPending}
      serviceability={serviceabilityQuery.data ?? null}
      isCheckingServiceability={serviceabilityQuery.isFetching}
      selectedAddressId={selectedAddressId}
      onSelect={(address) => onSelect(address.id)}
      // Retained for the empty-state path in callers that have not adopted the form. With `addNew`
      // supplied the dialog offers the map and form instead.
      onUseCurrentLocation={() => void locate()}
      isUsingCurrentLocation={reverseGeocode.isPending}
      locationError={locationError}
      onUpdateAddress={(id, patch) =>
        updateAddress.mutateAsync({ addressId: id, patch }).then(
          () => true,
          () => false,
        )
      }
      isUpdatingAddress={updateAddress.isPending}
      updateError={updateAddress.error === null ? null : describeError(updateAddress.error, "mutation").message}
      presentation={presentation}
      openSignal={openSignal}
      onClose={onClose}
      addNew={{
        onCreate: create,
        isCreating: createAddress.isPending,
        createError: createAddress.error === null ? null : describeError(createAddress.error, "mutation").message,
        onPostalCodeChange: setDraftPostalCode,
        draftServiceability: draftServiceabilityQuery.data ?? null,
        isCheckingDraftServiceability: draftServiceabilityQuery.isFetching,
      }}
    />
  );
}
