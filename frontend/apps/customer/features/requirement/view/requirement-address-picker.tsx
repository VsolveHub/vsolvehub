"use client";

import { describeError } from "@vsolve/query";
import { useEffect, useState } from "react";

import type { RequirementAddress, RequirementAddressRequest } from "../adapters";

import {
  useAddresses,
  preferredAddressId,
  useCreateAddress,
  useReverseGeocode,
  useUpdateAddress,
} from "@/features/addresses/queries";
import { AddressStage } from "@/features/booking/view/address-stage";
import { useServiceability } from "@/features/booking/queries";

import { useRequirement } from "./requirement-context";

/**
 * Screen 2's address control.
 *
 * `WhereWhenScreen` takes the picker as a slot rather than owning it, so the
 * screen stays free of a second data dependency. This is what fills the slot,
 * and it is the M1 `AddressStage` with M1's own queries behind it — the address
 * book is a published surface with one implementation, and a second picker
 * would be a second place a Customer can create an address that behaves
 * slightly differently.
 *
 * ## Serviceability is shown here, and the flow stops on a clear "no"
 *
 * The same `POST /serviceability/check/` the cart runs, against this variant.
 * `AddressStage` renders the verdict. Owner decision, 21 Dec 2026: an address
 * Django says it does not cover stops Continue on this step (`RequirementFlow`
 * adds the `ADDRESS_NOT_COVERED` block), instead of letting the Customer reach
 * step 3 and be told to check their connection. The submit command still
 * re-checks it, and `_assert_submittable` is where a genuine refusal comes from.
 */

export interface RequirementAddressPickerProps {
  /** The variant serviceability is checked against. */
  variantId: string;
  /** See `AddressStage`. The phone flow supplies its own trigger row. */
  presentation?: "card" | "row" | "none";
  /** Opens the dialog from outside, for a caller with its own trigger. */
  openSignal?: number;
}

export function RequirementAddressPicker({
  variantId,
  presentation = "card",
  openSignal,
}: RequirementAddressPickerProps) {
  const { state, dispatch } = useRequirement();
  const [locationError, setLocationError] = useState<string | null>(null);

  const addressesQuery = useAddresses();
  const addresses = addressesQuery.data ?? [];
  const effectiveAddressId = preferredAddressId(addresses, state.addressId);
  const selected = addresses.find((address) => address.id === effectiveAddressId) ?? null;

  useEffect(() => {
    if (effectiveAddressId === null || state.addressId === effectiveAddressId) return;
    dispatch({ type: "SET_ADDRESS", addressId: effectiveAddressId });
  }, [dispatch, effectiveAddressId, state.addressId]);

  const reverseGeocode = useReverseGeocode();
  const createAddress = useCreateAddress();
  const updateAddress = useUpdateAddress();

  const serviceabilityQuery = useServiceability({
    postalCode: selected?.postal_code ?? null,
    serviceVariantId: variantId,
  });

  /** Coverage for the pincode being typed in the add form. See `CrewAddressPicker`. */
  const [draftPostalCode, setDraftPostalCode] = useState("");
  const draftServiceabilityQuery = useServiceability({
    postalCode: draftPostalCode.trim().length === 6 ? draftPostalCode.trim() : null,
    serviceVariantId: variantId,
  });

  /** Writes the address the Customer checked on the form. Null keeps the form open. */
  async function create(
    request: RequirementAddressRequest,
  ): Promise<RequirementAddress | null> {
    try {
      return await createAddress.mutateAsync({
        ...request,
        is_default: addresses.length === 0,
      });
    } catch {
      return null; // `createError` renders inside the form.
    }
  }

  /** Turns a device fix into a saved address, then selects it. */
  async function handleUseCurrentLocation() {
    setLocationError(null);
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        if (typeof navigator === "undefined" || !navigator.geolocation) {
          reject(new Error("Location permission is not available on this device."));
          return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          maximumAge: 30_000,
          timeout: 12_000,
        });
      });
      const resolved = await reverseGeocode.mutateAsync({
        latitude: position.coords.latitude.toFixed(6),
        longitude: position.coords.longitude.toFixed(6),
      });
      const created = await createAddress.mutateAsync({
        label: addresses.length === 0 ? "Home" : "Saved address",
        line1: resolved.line1,
        locality: resolved.locality,
        city: resolved.city,
        state: resolved.state,
        postal_code: resolved.postal_code,
        country_code: resolved.country_code,
        latitude: resolved.latitude,
        longitude: resolved.longitude,
        source: "REVERSE_GEOCODED",
        is_default: addresses.length === 0,
      });
      dispatch({ type: "SET_ADDRESS", addressId: created.id });
    } catch {
      // Denied permission, a timeout and an unreachable geocoder all land here
      // and all mean the same thing to the Customer: type it instead. The
      // address form below is already on screen, so this is a notice rather
      // than a recovery path.
      setLocationError("We could not find you. Please choose or add an address below.");
    }
  }

  return (
    <AddressStage
      addresses={addresses}
      isLoading={addressesQuery.isPending}
      serviceability={serviceabilityQuery.data ?? null}
      isCheckingServiceability={serviceabilityQuery.isFetching}
      selectedAddressId={effectiveAddressId}
      onSelect={(address) => dispatch({ type: "SET_ADDRESS", addressId: address.id })}
      onUseCurrentLocation={() => void handleUseCurrentLocation()}
      isUsingCurrentLocation={reverseGeocode.isPending || createAddress.isPending}
      locationError={locationError}
      onUpdateAddress={(id, patch) =>
        updateAddress.mutateAsync({ addressId: id, patch }).then(
          () => true,
          () => false,
        )
      }
      updateError={
        updateAddress.error === null
          ? null
          : describeError(updateAddress.error, "mutation").message
      }
      isUpdatingAddress={updateAddress.isPending}
      presentation={presentation}
      openSignal={openSignal}
      addNew={{
        onCreate: create,
        isCreating: createAddress.isPending,
        createError:
          createAddress.error === null
            ? null
            : describeError(createAddress.error, "mutation").message,
        onPostalCodeChange: setDraftPostalCode,
        draftServiceability: draftServiceabilityQuery.data ?? null,
        isCheckingDraftServiceability: draftServiceabilityQuery.isFetching,
      }}
    />
  );
}
