// Ported from frontend/apps/customer/features/booking/view/address-stage.tsx
import type { Schemas } from "@vsolve/api-client";
import { COLOR_TOKENS, Badge, Button, Dialog, EmptyState, Field, Input, Spinner, Text, cn } from "@vsolve/mobile-ui";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { LocationPicker } from "@/features/addresses/view/location-picker";
import { AREA_PAUSED, AREA_PAUSED_MESSAGE } from "@/features/checkout/reasons";

import { AddressForm, EMPTY_DRAFT, FieldsDisclosure, draftFromLocated, type AddressFormHandle, type Draft } from "./address-form";
import { ChoiceCard } from "./choice-card";

/**
 * Where the work happens, and whether Vsolve Hub covers it.
 *
 * The booking page shows one compact address summary. The full list, adding a pinned address and
 * editing the selected one live in this dialog, so the service flow is about picking the service
 * and time rather than reading the whole address book on every booking.
 */

type Address = Schemas["Address"];
type AddressPatch = Schemas["PatchedAddressRequest"];

/** An address is geocoded when the server stored coordinates for it. */
export function isGeocoded(address: Address): boolean {
  return Boolean(address.latitude) && Boolean(address.longitude);
}

export interface AddressStageProps {
  addresses: readonly Address[];
  isLoading: boolean;
  /** Verdict for the selected address, or null while it is being checked. */
  serviceability: Schemas["ServiceabilityResponse"] | null;
  isCheckingServiceability: boolean;
  onSelect: (address: Address) => void;
  onUseCurrentLocation: () => void;
  isUsingCurrentLocation: boolean;
  locationError?: string | null;
  onUpdateAddress: (addressId: string, patch: AddressPatch) => void;
  isUpdatingAddress: boolean;
  updateError?: string | null;
  /** The chosen address, or null. */
  selectedAddressId: string | null;
  /**
   * How the chosen address is presented on the page. The dialog is identical.
   * `card` — a block with its own heading and two buttons. `row` — one promoted line that opens
   * the dialog. `none` — no trigger, only the dialog, for a caller with its own row; pair with
   * `openSignal`.
   */
  presentation?: "card" | "row" | "none";
  /** Opens the dialog from outside. A counter: every increment is a fresh request. */
  openSignal?: number;
  /** Supply to offer **add a new address** as a second mode inside this dialog. */
  addNew?: {
    /** Writes the address and returns it, or null if the write failed. */
    onCreate: (draft: Schemas["AddressRequest"]) => Promise<Address | null>;
    isCreating: boolean;
    createError: string | null;
    /** Coverage for the pincode being typed, which is not the selected one. */
    onPostalCodeChange: (postalCode: string) => void;
    draftServiceability: Schemas["ServiceabilityResponse"] | null;
    isCheckingDraftServiceability: boolean;
  };
}

function formatAddress(address: Address): string {
  return [address.line1, address.locality, address.city, address.postal_code].filter(Boolean).join(", ");
}

function toEditableAddress(address: Address | null): AddressPatch {
  if (!address) return {};

  return {
    label: address.label,
    line1: address.line1,
    line2: address.line2 ?? "",
    landmark: address.landmark ?? "",
    locality: address.locality,
    city: address.city,
    state: address.state,
    postal_code: address.postal_code,
  };
}

export function AddressStage({
  addresses,
  isLoading,
  serviceability,
  isCheckingServiceability,
  onSelect,
  onUseCurrentLocation,
  isUsingCurrentLocation,
  locationError = null,
  onUpdateAddress,
  isUpdatingAddress,
  updateError = null,
  selectedAddressId,
  presentation = "card",
  openSignal,
  addNew,
}: AddressStageProps) {
  const selectedAddress = addresses.find((address) => address.id === selectedAddressId) ?? null;
  const [pickerOpen, setPickerOpen] = useState(false);
  /** Which of the dialog's faces is showing. `pin` is the map; `add` is the form it fills. */
  const [mode, setMode] = useState<Mode>("list");
  /**
   * The row the Customer has highlighted, which is **not** yet their answer: the footer's "Use this
   * address" is the only thing that commits, and every dismissal is a genuine cancel.
   */
  const [pendingAddressId, setPendingAddressId] = useState<string | null>(null);
  const [editedDraft, setEditedDraft] = useState<{ addressId: string | null; value: AddressPatch }>({
    addressId: null,
    value: {},
  });
  /** Seed for the add form. A new `addFormKey` remounts it; Back to the list keeps a draft. */
  const [addDraft, setAddDraft] = useState<Draft>(EMPTY_DRAFT);
  const [addFormKey, setAddFormKey] = useState(0);
  /** Whether the map should ask the device as it opens (**Use my location**). */
  const [pinAutoLocate, setPinAutoLocate] = useState(false);
  /** A finger is on the map, so the dialog's scroll stands still while it drags. */
  const [mapTouching, setMapTouching] = useState(false);
  const addFormRef = useRef<AddressFormHandle>(null);
  const editingAddress = addresses.find((address) => address.id === pendingAddressId) ?? selectedAddress;
  const draft =
    editedDraft.addressId === editingAddress?.id ? editedDraft.value : toEditableAddress(editingAddress);

  // Opened from outside, for a caller whose trigger is its own row. Keyed on the counter's value
  // so a re-render cannot reopen a dialog the Customer has just dismissed.
  const [seenSignal, setSeenSignal] = useState(openSignal);
  if (openSignal !== undefined && openSignal !== seenSignal) {
    setSeenSignal(openSignal);
    setPendingAddressId(selectedAddressId);
    setMode("list");
    setPickerOpen(true);
  }

  function openPicker(next: "list" | "edit" = "list") {
    // Opening always starts from the committed answer.
    setPendingAddressId(selectedAddressId);
    setMode(next);
    setPickerOpen(true);
  }

  /** Every dismissal, and none of them commits. */
  function closePicker() {
    setPickerOpen(false);
    setMode("list");
    setPendingAddressId(null);
    setAddDraft(EMPTY_DRAFT);
    setAddFormKey((key) => key + 1);
    setPinAutoLocate(false);
    setMapTouching(false);
  }

  function openMap(autoLocate: boolean) {
    setPinAutoLocate(autoLocate);
    setMode("pin");
  }

  /** The confirmed pin → the add form, with street/city/pincode filled and the flat left empty. */
  function handlePinConfirmed(resolved: Schemas["ReverseGeocodeResponse"]) {
    setAddDraft(draftFromLocated(resolved));
    setAddFormKey((key) => key + 1);
    setMapTouching(false);
    setMode("add");
  }

  function commitSelection() {
    const chosen = addresses.find((address) => address.id === pendingAddressId) ?? null;
    if (chosen !== null && chosen.id !== selectedAddressId) onSelect(chosen);
    closePicker();
  }

  function updateDraft(field: keyof AddressPatch, value: string) {
    setEditedDraft((current) => ({
      addressId: editingAddress?.id ?? null,
      value: {
        ...(current.addressId === editingAddress?.id ? current.value : draft),
        [field]: value,
      },
    }));
  }

  function submitEdit() {
    if (!editingAddress) return;
    onUpdateAddress(editingAddress.id, draft);
  }

  /**
   * A newly saved address is chosen outright: somebody who has just typed an address into a dialog
   * headed "Where is the work?" has answered the question.
   */
  async function handleCreate(request: Schemas["AddressRequest"]) {
    const created = await addNew?.onCreate(request);
    if (created === null || created === undefined) return; // Error renders in the form.
    onSelect(created);
    closePicker();
  }

  const locationAction = (
    <View>
      <Button onPress={onUseCurrentLocation} loading={isUsingCurrentLocation} loadingLabel="Finding your location">
        Use my current location
      </Button>
      <Text className="mt-2 text-sm text-text-secondary">
        Your phone will ask for permission. We save the address only after the server
        reverse-geocodes the pinned location.
      </Text>
      {locationError ? (
        <Text accessibilityRole="alert" className="mt-2 text-sm font-medium text-danger-text">
          {locationError}
        </Text>
      ) : null}
    </View>
  );

  if (isLoading && presentation !== "none") {
    return (
      <View className="flex-row items-center gap-3 py-8">
        <Spinner />
        <Text className="text-text-secondary">Loading your saved addresses...</Text>
      </View>
    );
  }

  return (
    <View>
      {presentation === "none" ? null : presentation === "row" ? (
        <PromotedAddressRow address={selectedAddress} onOpen={() => openPicker()} />
      ) : selectedAddress === null ? (
        <NoSelectedAddress hasSavedAddresses={addresses.length > 0} onOpen={() => openPicker()} />
      ) : (
        <SelectedAddressCard
          address={selectedAddress}
          onChange={() => openPicker()}
          onEdit={() => openPicker("edit")}
        />
      )}

      <ServiceabilityStatus isCheckingServiceability={isCheckingServiceability} serviceability={serviceability} />

      <Dialog
        open={pickerOpen}
        // The back button, the backdrop and the close button all land here, and all are cancels.
        onOpenChange={(open) => {
          if (!open) closePicker();
        }}
        title={DIALOG_TITLES[mode]}
        description={DIALOG_DESCRIPTIONS[mode]}
        footer={
          mode === "pin" ? (
            <Button variant="ghost" onPress={() => setMode("list")}>
              Back to saved addresses
            </Button>
          ) : mode === "add" ? (
            // Wraps, as the website's footer does: two labels this long do not fit side by side
            // on a narrow phone.
            <View className="w-full flex-row flex-wrap justify-end gap-2">
              <Button variant="ghost" onPress={() => setMode("list")}>
                Back to saved addresses
              </Button>
              <Button
                onPress={() => addFormRef.current?.submit()}
                loading={addNew?.isCreating ?? false}
                loadingLabel="Saving address"
              >
                Save and use
              </Button>
            </View>
          ) : mode === "list" ? (
            <View className="w-full flex-row flex-wrap justify-end gap-2">
              <Button variant="ghost" onPress={closePicker}>
                Cancel
              </Button>
              <Button onPress={commitSelection} disabled={pendingAddressId === null}>
                Use this address
              </Button>
            </View>
          ) : null
        }
      >
        <ScrollView
          scrollEnabled={!mapTouching}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="py-2"
        >
          {isLoading ? (
            <View className="flex-row items-center gap-3 py-8">
              <Spinner />
              <Text className="text-text-secondary">Loading your saved addresses...</Text>
            </View>
          ) : mode === "pin" && addNew ? (
            <LocationPicker
              autoLocate={pinAutoLocate}
              onConfirm={handlePinConfirmed}
              onMapTouchingChange={setMapTouching}
            />
          ) : mode === "edit" && editingAddress ? (
            <SelectedAddressForm
              selectedAddress={editingAddress}
              draft={draft}
              updateDraft={updateDraft}
              submitEdit={submitEdit}
              updateError={updateError}
              isUpdatingAddress={isUpdatingAddress}
              onBack={() => setMode("list")}
            />
          ) : (
            <>
              <View style={{ display: mode === "add" || mode === "pin" ? "none" : "flex" }}>
                {addresses.length === 0 ? (
                  <EmptyState
                    compact
                    title="No saved addresses"
                    description={
                      addNew
                        ? "Use your location to fill the address, or add one by typing."
                        : "Use your current location to add a pinned address for this job."
                    }
                    action={
                      addNew ? (
                        <AddAddressActions onUseMyLocation={() => openMap(true)} onAddNew={() => openMap(false)} />
                      ) : (
                        locationAction
                      )
                    }
                  />
                ) : (
                  <AddressPickerDialogBody
                    addresses={addresses}
                    pendingAddressId={pendingAddressId}
                    locationAction={addNew ? null : locationAction}
                    onHighlight={setPendingAddressId}
                    onEdit={(address) => {
                      setPendingAddressId(address.id);
                      setMode("edit");
                    }}
                    addActions={
                      addNew ? { onUseMyLocation: () => openMap(true), onAddNew: () => openMap(false) } : null
                    }
                  />
                )}
              </View>
              {addNew ? (
                <View style={{ display: mode === "add" ? "flex" : "none" }}>
                  <AddressForm
                    key={addFormKey}
                    formRef={addFormRef}
                    initial={addDraft}
                    showPinnedBanner
                    onSubmit={(request) => void handleCreate(request)}
                    saveError={addNew.createError}
                    onPostalCodeChange={addNew.onPostalCodeChange}
                    serviceability={addNew.draftServiceability}
                    isCheckingServiceability={addNew.isCheckingDraftServiceability}
                  />
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      </Dialog>
    </View>
  );
}

/** The dialog's own copy, keyed by mode: the title asks the question the Customer opened it for. */
type Mode = "list" | "pin" | "add" | "edit";

const DIALOG_TITLES: Record<Mode, string> = {
  list: "Where is the work?",
  pin: "Set the location",
  add: "Add a new address",
  edit: "Edit this address",
};

const DIALOG_DESCRIPTIONS: Record<Mode, string> = {
  list: "Pick a saved address or add a new one.",
  pin: "Search, use your location, or drag the map so the pin sits on the door.",
  add: "Saved to your account, so you only type it once.",
  edit: "Text changes keep the existing pin. Re-pin if the location itself is wrong.",
};

/**
 * The address as one promoted line, for a form where it is the only dialog. One button, whose name
 * says what it does and what it currently holds.
 */
function PromotedAddressRow({ address, onOpen }: { address: Address | null; onOpen: () => void }) {
  const line = address === null ? "Choose where the work is" : formatAddress(address);
  const label = address === null ? "Where" : address.label || "Saved address";

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      accessibilityLabel={
        address === null ? "Choose the address for this job" : `Change address. Currently ${label}, ${line}`
      }
      className={cn(
        "w-full flex-row items-center gap-3.5 rounded-control border-[1.5px] border-action p-3.5",
        "bg-action-surface active:bg-signal-100",
      )}
    >
      <View className="h-10 w-10 shrink-0 items-center justify-center rounded-control border border-signal-200 bg-surface">
        <Svg width={17} height={17} viewBox="0 0 20 20" fill="none">
          <Path
            d="M10 17.5s5.5-4.9 5.5-9a5.5 5.5 0 0 0-11 0c0 4.1 5.5 9 5.5 9Z"
            stroke={COLOR_TOKENS.warningText}
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle cx={10} cy={8.5} r={1.9} stroke={COLOR_TOKENS.warningText} strokeWidth={1.7} />
        </Svg>
      </View>

      <View className="min-w-0 flex-1">
        <Text className="text-[0.6875rem] font-bold uppercase tracking-[0.9px] text-warning-text">{label}</Text>
        <Text className="mt-0.5 text-[0.9063rem] font-semibold text-text">
          {line}
        </Text>
      </View>

      <View className="h-9 shrink-0 items-center justify-center rounded-control border border-signal-200 bg-surface px-3.5">
        <Text className="text-[0.8125rem] font-bold text-warning-text">
          {address === null ? "Choose" : "Change address"}
        </Text>
      </View>
    </Pressable>
  );
}

function NoSelectedAddress({ hasSavedAddresses, onOpen }: { hasSavedAddresses: boolean; onOpen: () => void }) {
  return (
    <View className="rounded-card border border-line bg-surface p-4">
      <Text className="text-sm font-semibold text-text">No address selected</Text>
      <Text className="mt-1 text-sm leading-6 text-text-secondary">
        {hasSavedAddresses
          ? "Open your saved addresses or add a new pinned address for this service."
          : "Add an address so we can check coverage and send the professional to the right place."}
      </Text>
      <View className="mt-3 flex-row">
        <Button onPress={onOpen}>Add address</Button>
      </View>
    </View>
  );
}

function SelectedAddressCard({
  address,
  onChange,
  onEdit,
}: {
  address: Address;
  onChange: () => void;
  onEdit: () => void;
}) {
  return (
    <View className="rounded-card border border-action-line bg-action-surface p-4">
      <View className="flex-row flex-wrap items-start justify-between gap-3">
        <View className="min-w-0 flex-1">
          <Text className="text-xs font-semibold uppercase tracking-wide text-text-muted">Selected address</Text>
          <Text className="mt-1 text-base font-semibold text-text">{address.label || "Saved address"}</Text>
          <Text className="mt-1 text-sm leading-6 text-text-secondary">{formatAddress(address)}</Text>
        </View>
        {isGeocoded(address) ? <Badge tone="success">Pinned</Badge> : <Badge tone="warning">Pin missing</Badge>}
      </View>
      <View className="mt-4 flex-row flex-wrap gap-2">
        <Button variant="outline" onPress={onChange}>
          Change address
        </Button>
        <Button variant="ghost" onPress={onEdit}>
          Edit selected
        </Button>
      </View>
    </View>
  );
}

function ServiceabilityStatus({
  isCheckingServiceability,
  serviceability,
}: {
  isCheckingServiceability: boolean;
  serviceability: Schemas["ServiceabilityResponse"] | null;
}) {
  if (!isCheckingServiceability && serviceability === null) return null;

  return (
    <View className="mt-3" accessibilityLiveRegion="polite">
      {isCheckingServiceability ? (
        <View className="flex-row items-center gap-2">
          <Spinner />
          <Text className="text-sm text-text-secondary">Checking whether we cover this area...</Text>
        </View>
      ) : serviceability === null ? null : serviceability.is_serviceable ? (
        <Text className="text-sm font-medium text-success-text">We cover this area.</Text>
      ) : serviceability.reason_code === AREA_PAUSED ? (
        <View className="rounded-card border border-warning-line bg-warning-surface p-4">
          <Text className="font-semibold text-warning-text">Bookings are paused in this area</Text>
          <Text className="mt-1 text-sm text-text-secondary">{AREA_PAUSED_MESSAGE}</Text>
        </View>
      ) : (
        <View className="rounded-card border border-warning-line bg-warning-surface p-4">
          <Text className="font-semibold text-warning-text">We do not cover this address yet</Text>
          <Text className="mt-1 text-sm text-text-secondary">
            We are expanding across Hyderabad. Try another saved address, or check back soon.
          </Text>
        </View>
      )}
    </View>
  );
}

function AddAddressActions({ onUseMyLocation, onAddNew }: { onUseMyLocation: () => void; onAddNew: () => void }) {
  return (
    <View className="w-full min-w-[16rem] gap-2">
      <Button block onPress={onUseMyLocation}>
        Use my location
      </Button>
      <Button variant="outline" block onPress={onAddNew}>
        Add a new address
      </Button>
    </View>
  );
}

/**
 * The saved list. Highlighting a row stages it; the dialog's footer commits it. Each row carries
 * its own **Edit** beside the card, not inside it, so pressing Edit does not also select the row.
 */
function AddressPickerDialogBody({
  addresses,
  pendingAddressId,
  locationAction,
  onHighlight,
  onEdit,
  addActions,
}: {
  addresses: readonly Address[];
  pendingAddressId: string | null;
  locationAction: ReactNode;
  onHighlight: (addressId: string) => void;
  onEdit: (address: Address) => void;
  addActions: { onUseMyLocation: () => void; onAddNew: () => void } | null;
}) {
  return (
    <View className="gap-3">
      <View accessibilityRole="radiogroup" accessibilityLabel="Saved addresses" className="gap-3">
        {addresses.map((address) => (
          <View key={address.id} className="flex-row items-start gap-2">
            <ChoiceCard
              className="flex-1"
              name="address"
              value={address.id}
              checked={pendingAddressId === address.id}
              onSelect={() => onHighlight(address.id)}
              title={address.label || "Saved address"}
              description={formatAddress(address)}
              trailing={
                <View className="flex-row flex-wrap items-center justify-end gap-1.5">
                  {address.is_default ? <Badge tone="neutral">Default</Badge> : null}
                  {/* Never colour alone: the filled radio is the primary cue and this is the word. */}
                  {pendingAddressId === address.id ? <Badge tone="success">Selected</Badge> : null}
                  {isGeocoded(address) ? null : <Badge tone="warning">Not pinned on map</Badge>}
                </View>
              }
            >
              {address.landmark ? <Text className="mt-1 text-sm text-text-muted">{address.landmark}</Text> : null}
            </ChoiceCard>

            <Button
              variant="ghost"
              onPress={() => onEdit(address)}
              accessibilityLabel={`Edit ${address.label || "saved address"}`}
            >
              Edit
            </Button>
          </View>
        ))}
      </View>

      {addActions !== null ? (
        <AddAddressActions onUseMyLocation={addActions.onUseMyLocation} onAddNew={addActions.onAddNew} />
      ) : (
        <View className="rounded-card border border-line bg-surface p-4">
          <Text className="text-sm font-semibold text-text">Add another pinned address</Text>
          <View className="mt-3">{locationAction}</View>
        </View>
      )}

      <Text className="text-sm leading-5 text-text-muted">Changing the address re-checks who can reach it.</Text>
    </View>
  );
}

function SelectedAddressForm({
  selectedAddress,
  draft,
  updateDraft,
  submitEdit,
  updateError,
  isUpdatingAddress,
  onBack,
}: {
  selectedAddress: Address;
  draft: AddressPatch;
  updateDraft: (field: keyof AddressPatch, value: string) => void;
  submitEdit: () => void;
  updateError: string | null;
  isUpdatingAddress: boolean;
  onBack: () => void;
}) {
  const cityStatePin = (
    <View className="gap-4">
      <Field label="City" required>
        <Input value={draft.city ?? ""} onChangeText={(value) => updateDraft("city", value)} />
      </Field>
      <Field label="State" required>
        <Input value={draft.state ?? ""} onChangeText={(value) => updateDraft("state", value)} />
      </Field>
      <Field label="PIN code" required>
        <Input
          keyboardType="number-pad"
          value={draft.postal_code ?? ""}
          onChangeText={(value) => updateDraft("postal_code", value)}
        />
      </Field>
    </View>
  );

  return (
    <View>
      <View className="flex-row flex-wrap items-start justify-between gap-3">
        <View className="min-w-0 flex-1">
          <Text className="font-semibold text-text">{selectedAddress.label || "Saved address"}</Text>
          <Text className="mt-1 text-sm text-text-secondary">{formatAddress(selectedAddress)}</Text>
        </View>
        {isGeocoded(selectedAddress) ? <Badge tone="success">Pinned</Badge> : <Badge tone="warning">Pin missing</Badge>}
      </View>

      <View className="mt-4 gap-4">
        <Field label="Label" required>
          <Input value={draft.label ?? ""} onChangeText={(value) => updateDraft("label", value)} />
        </Field>
        <Field label="House, flat or building" required>
          <Input value={draft.line1 ?? ""} onChangeText={(value) => updateDraft("line1", value)} />
        </Field>
        <Field label="Locality" required>
          <Input value={draft.locality ?? ""} onChangeText={(value) => updateDraft("locality", value)} />
        </Field>
        <Field label="Landmark">
          <Input value={draft.landmark ?? ""} onChangeText={(value) => updateDraft("landmark", value)} />
        </Field>
        <Field label="Line 2">
          <Input value={draft.line2 ?? ""} onChangeText={(value) => updateDraft("line2", value)} />
        </Field>

        {isGeocoded(selectedAddress) && draft.city && draft.state && draft.postal_code ? (
          <FieldsDisclosure
            summary="Edit city, state or PIN code"
            hint={`${draft.city ?? ""}, ${draft.state ?? ""} ${draft.postal_code ?? ""}`}
          >
            {cityStatePin}
          </FieldsDisclosure>
        ) : (
          cityStatePin
        )}
      </View>

      {updateError ? (
        <Text accessibilityRole="alert" className="mt-4 text-sm font-medium text-danger-text">
          {updateError}
        </Text>
      ) : null}

      <View className="mt-4 flex-row flex-wrap justify-between gap-2">
        <Button variant="ghost" onPress={onBack}>
          Back to saved addresses
        </Button>
        <Button variant="secondary" onPress={submitEdit} loading={isUpdatingAddress} loadingLabel="Saving address">
          Save address
        </Button>
      </View>
    </View>
  );
}
