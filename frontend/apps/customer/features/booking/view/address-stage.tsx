"use client";

import type { Schemas } from "@vsolve/api-client";
import { Badge, Button, Dialog, Disclosure, EmptyState, Field, Input, Spinner, cn } from "@vsolve/ui";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { LocationPicker } from "@/features/addresses/view/location-picker";

import { AddressForm, EMPTY_DRAFT, draftFromLocated, type Draft } from "./address-form";
import { AREA_PAUSED, AREA_PAUSED_MESSAGE } from "@/features/checkout/reasons";

/**
 * Where the work happens, and whether Vsolve Hub covers it.
 *
 * The booking page now shows one compact address summary. The full list, adding
 * a pinned address and editing the selected one live in this dialog, so the
 * service flow is about picking the service and time rather than reading the
 * whole address book on every booking.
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
  /** Resolve `true` once saved: the dialog then returns to the list. */
  onUpdateAddress: (addressId: string, patch: AddressPatch) => void | Promise<boolean>;
  isUpdatingAddress: boolean;
  updateError?: string | null;
  /**
   * The chosen address, or null.
   *
   * A prop rather than a reducer read. The address is now confirmed once for a
   * whole Booking Group instead of once per configured service, so this
   * component is used from two places with different owners of that state.
   */
  selectedAddressId: string | null;
  /**
   * How the chosen address is presented on the page. The dialog is identical.
   *
   * `card` — a bordered block with its own heading and two buttons. The booking
   * workspace's stage, where the address *is* the step.
   *
   * `row` — one promoted line that opens the dialog. For a form where the
   * address is one field among several and every other control answers in
   * place: it is the only input that opens a dialog, so it is drawn to look
   * like a door rather than like a field.
   *
   * A prop rather than a second component. The address book is a published
   * surface with one implementation, and the moment there are two pickers there
   * are two places a Customer can create an address that behaves slightly
   * differently — which is the bug this file's own header was written to
   * prevent.
   *
   * `none` — no trigger at all, only the dialog. For a caller that already has
   * its own row and wants this to be the picker behind it; pair with
   * `openSignal`. The phone job form does this: its trigger is a `PickerRow`
   * sitting beside the date, so a second promoted card here would be the same
   * control twice.
   */
  presentation?: "card" | "row" | "none";
  /**
   * Opens the dialog from outside, when there is no trigger of our own.
   *
   * A counter rather than a boolean, and the difference matters: a boolean that
   * is already `true` cannot request a second open after the customer dismisses
   * the dialog, so the row would work once and then appear dead. Every increment
   * is a fresh request.
   */
  openSignal?: number;
  /**
   * Supply to offer **add a new address** as a second mode inside this dialog.
   *
   * Optional, and omitting it leaves the dialog as a saved list plus "use my
   * current location". Callers that pass it get **Use my location** and **Add a
   * new address**; both open the map picker (the first also asks the device),
   * and the confirmed pin fills the form.
   */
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
  return [address.line1, address.locality, address.city, address.postal_code]
    .filter(Boolean)
    .join(", ");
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
  const selectedAddress =
    addresses.find((address) => address.id === selectedAddressId) ?? null;
  const [pickerOpen, setPickerOpen] = useState(false);
  /**
   * Which of the dialog's faces is showing.
   *
   * One piece of state rather than several booleans, because they are mutually
   * exclusive and a set of flags can represent states that mean nothing.
   * `pin` is the map; `add` is the form the confirmed pin fills.
   */
  const [mode, setMode] = useState<Mode>("list");
  /**
   * The row the Customer has highlighted, which is **not** yet their answer.
   *
   * The dialog used to call `onSelect` the moment a radio changed and close
   * itself from an effect, which made Escape and a backdrop click into commits:
   * touch a row, change your mind, press Escape, and the address had already
   * changed underneath you. Staging it here is what makes the footer's "Use this
   * address" the only thing that commits, and every dismissal a genuine cancel.
   */
  const [pendingAddressId, setPendingAddressId] = useState<string | null>(null);
  const [editedDraft, setEditedDraft] = useState<{
    addressId: string | null;
    value: AddressPatch;
  }>({ addressId: null, value: {} });
  /**
   * Seed for the add form. Changing `addFormKey` remounts it (fresh GPS fill).
   * Leaving the key alone and switching `mode` back to `list` is what preserves
   * an in-progress draft when the Customer presses Back.
   */
  const [addDraft, setAddDraft] = useState<Draft>(EMPTY_DRAFT);
  const [addFormKey, setAddFormKey] = useState(0);
  /** Whether the map should ask the device as it opens (**Use my location**). */
  const [pinAutoLocate, setPinAutoLocate] = useState(false);
  const editingAddress =
    addresses.find((address) => address.id === pendingAddressId) ?? selectedAddress;
  const draft =
    editedDraft.addressId === editingAddress?.id
      ? editedDraft.value
      : toEditableAddress(editingAddress);

  // Opened from outside, for a caller whose trigger is its own row. Keyed on
  // the counter's value so a re-render cannot reopen a dialog the customer has
  // just dismissed.
  const lastSignal = useRef(openSignal);
  useEffect(() => {
    if (openSignal === undefined || lastSignal.current === openSignal) return;
    lastSignal.current = openSignal;
    setPendingAddressId(selectedAddressId);
    setMode("list");
    setPickerOpen(true);
  }, [openSignal, selectedAddressId]);

  function openPicker(next: "list" | "edit" = "list") {
    // Opening always starts from the committed answer, so a dialog reopened
    // after a cancel does not remember the row that was abandoned.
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
  }

  function openMap(autoLocate: boolean) {
    setPinAutoLocate(autoLocate);
    setMode("pin");
  }

  /**
   * The confirmed pin → the add form, with street/city/pincode filled and the
   * flat left empty. A fresh key, because a new pin is a new draft.
   */
  function handlePinConfirmed(resolved: Schemas["ReverseGeocodeResponse"]) {
    setAddDraft(draftFromLocated(resolved));
    setAddFormKey((key) => key + 1);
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

  /** The address last sent, so its failure is not shown on another one's form. */
  const [submittedEditId, setSubmittedEditId] = useState<string | null>(null);
  const visibleUpdateError =
    submittedEditId === null || submittedEditId === editingAddress?.id ? updateError : null;

  async function submitEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingAddress) return;
    setSubmittedEditId(editingAddress.id);
    const saved = await onUpdateAddress(editingAddress.id, draft);
    if (saved !== true) return; // The error renders in the form.
    setEditedDraft({ addressId: null, value: {} });
    setMode((current) => (current === "edit" ? "list" : current));
  }

  /**
   * A newly saved address is chosen outright.
   *
   * The one place the staged-selection rule bends, and deliberately: somebody
   * who has just typed an address into a dialog headed "Where is the work?" has
   * answered the question. Making them then find it in a list and press "Use
   * this address" is asking them to confirm a decision they have already made
   * twice over.
   */
  async function handleCreate(request: Schemas["AddressRequest"]) {
    const created = await addNew?.onCreate(request);
    if (created === null || created === undefined) return; // Error renders in the form.
    onSelect(created);
    closePicker();
  }

  const locationAction = (
    <div>
      <Button
        type="button"
        onClick={onUseCurrentLocation}
        loading={isUsingCurrentLocation}
        loadingLabel="Finding your location"
      >
        Use my current location
      </Button>
      <p className="mt-2 text-sm text-text-secondary">
        Your browser will ask for permission. We save the address only after the
        server reverse-geocodes the pinned location.
      </p>
      {locationError ? (
        <p role="alert" className="mt-2 text-sm font-medium text-danger-text">
          {locationError}
        </p>
      ) : null}
    </div>
  );

  if (isLoading && presentation !== "none") {
    return (
      <div className="flex items-center gap-3 py-8 text-text-secondary">
        <Spinner />
        <span>Loading your saved addresses...</span>
      </div>
    );
  }

  return (
    <div>
      {presentation === "none" ? null : presentation === "row" ? (
        <PromotedAddressRow address={selectedAddress} onOpen={() => openPicker()} />
      ) : selectedAddress === null ? (
        <NoSelectedAddress
          hasSavedAddresses={addresses.length > 0}
          onOpen={() => openPicker()}
        />
      ) : (
        <SelectedAddressCard
          address={selectedAddress}
          onChange={() => openPicker()}
          onEdit={() => openPicker("edit")}
        />
      )}

      <ServiceabilityStatus
        isCheckingServiceability={isCheckingServiceability}
        serviceability={serviceability}
      />

      <Dialog
        open={pickerOpen}
        // Escape, the backdrop and the close button all land here, and all three
        // are cancels. `closePicker` writes nothing.
        onOpenChange={(open) => {
          if (!open) closePicker();
        }}
        title={DIALOG_TITLES[mode]}
        description={DIALOG_DESCRIPTIONS[mode]}
        footer={
          mode === "pin" ? (
            <Button variant="ghost" onClick={() => setMode("list")}>
              Back to saved addresses
            </Button>
          ) : mode === "add" ? (
            <>
              <Button variant="ghost" onClick={() => setMode("list")}>
                Back to saved addresses
              </Button>
              <Button
                type="submit"
                form={ADD_FORM_ID}
                loading={addNew?.isCreating ?? false}
                loadingLabel="Saving address"
              >
                Save and use
              </Button>
            </>
          ) : mode === "list" ? (
            <>
              <Button variant="ghost" onClick={closePicker}>
                Cancel
              </Button>
              <Button onClick={commitSelection} disabled={pendingAddressId === null}>
                Use this address
              </Button>
            </>
          ) : null
        }
      >
        {isLoading ? (
          <div className="flex items-center gap-3 py-8 text-text-secondary">
            <Spinner />
            <span>Loading your saved addresses...</span>
          </div>
        ) : mode === "pin" && addNew ? (
          <LocationPicker autoLocate={pinAutoLocate} onConfirm={handlePinConfirmed} />
        ) : mode === "edit" && editingAddress ? (
          <SelectedAddressForm
            selectedAddress={editingAddress}
            draft={draft}
            updateDraft={updateDraft}
            submitEdit={submitEdit}
            updateError={visibleUpdateError}
            isUpdatingAddress={isUpdatingAddress}
            onBack={() => setMode("list")}
          />
        ) : (
          <>
            <div hidden={mode === "add" || mode === "pin"}>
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
                      <AddAddressActions centred
                        onUseMyLocation={() => openMap(true)}
                        onAddNew={() => openMap(false)}
                      />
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
                    addNew
                      ? {
                          onUseMyLocation: () => openMap(true),
                          onAddNew: () => openMap(false),
                        }
                      : null
                  }
                />
              )}
            </div>
            {addNew ? (
              <div hidden={mode !== "add"}>
                <AddressForm
                  key={addFormKey}
                  formId={ADD_FORM_ID}
                  initial={addDraft}
                  showPinnedBanner
                  onSubmit={(request) => void handleCreate(request)}
                  saveError={addNew.createError}
                  onPostalCodeChange={addNew.onPostalCodeChange}
                  serviceability={addNew.draftServiceability}
                  isCheckingServiceability={addNew.isCheckingDraftServiceability}
                />
              </div>
            ) : null}
          </>
        )}
      </Dialog>
    </div>
  );
}

/**
 * The dialog's own copy, keyed by mode.
 *
 * "Where is the work?" rather than "Choose address": the title asks the question
 * the Customer opened it to answer, which is also what a screen reader announces
 * when focus lands inside.
 */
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
  edit: "Text changes keep the existing pin.",
};

/** Ties the footer's submit button to the form in the scrolling body. */
const ADD_FORM_ID = "address-add-form";

/**
 * The address as one promoted line, for a form where it is the only dialog.
 *
 * Accent-bordered on purpose. Everything else on the crew form answers in place
 * — a chip, a stepper, a date — and this one opens something. Marking it is the
 * difference between a control people find and a control people hunt for.
 *
 * ## It is one button, not a row with a button in it
 *
 * The whole line is the target, so the hit area is the width of the column
 * rather than the width of the words "Change address". That trailing pill is
 * `aria-hidden` decoration inside the same button — a nested `<button>` is
 * invalid markup, and two focus stops that do the same thing is worse
 * navigation, not better.
 *
 * The accessible name says what the control does *and* what it currently holds,
 * because "Change address" alone leaves a screen-reader user to go looking for
 * the value somewhere else on the page.
 */
function PromotedAddressRow({
  address,
  onOpen,
}: {
  address: Address | null;
  onOpen: () => void;
}) {
  const line = address === null ? "Choose where the work is" : formatAddress(address);
  const label = address === null ? "Where" : address.label || "Saved address";

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={
        address === null
          ? "Choose the address for this job"
          : `Change address. Currently ${label}, ${line}`
      }
      className={cn(
        "flex w-full items-center gap-3.5 rounded-control border-[1.5px] border-action p-3.5 text-left",
        "bg-action-surface transition-colors duration-fast",
        "hover:bg-signal-100",
      )}
    >
      <span
        aria-hidden
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-signal-200 bg-surface text-warning-text"
      >
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-[17px] w-[17px]"
        >
          <path d="M10 17.5s5.5-4.9 5.5-9a5.5 5.5 0 0 0-11 0c0 4.1 5.5 9 5.5 9Z" />
          <circle cx="10" cy="8.5" r="1.9" />
        </svg>
      </span>

      <span aria-hidden className="min-w-0 flex-1">
        <span className="block text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-warning-text">
          {label}
        </span>
        {/* `truncate` needs a min-width-0 flex parent, which the span above it
            provides. A long Hyderabad address is the normal case, not the edge. */}
        <span className="mt-0.5 block truncate text-[0.9063rem] font-semibold text-text">
          {line}
        </span>
      </span>

      <span
        aria-hidden
        className="inline-flex h-9 shrink-0 items-center rounded-control border border-signal-200 bg-surface px-3.5 text-[0.8125rem] font-bold text-warning-text"
      >
        {address === null ? "Choose" : "Change address"}
      </span>
    </button>
  );
}

function NoSelectedAddress({
  hasSavedAddresses,
  onOpen,
}: {
  hasSavedAddresses: boolean;
  onOpen: () => void;
}) {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <p className="text-sm font-semibold text-text">No address selected</p>
      <p className="mt-1 text-sm leading-6 text-text-secondary">
        {hasSavedAddresses
          ? "Open your saved addresses or add a new pinned address for this service."
          : "Add an address so we can check coverage and send the professional to the right place."}
      </p>
      <div className="mt-3">
        <Button type="button" onClick={onOpen}>
          Add address
        </Button>
      </div>
    </div>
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
    <div className="rounded-card border border-action-line bg-action-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Selected address
          </p>
          <p className="mt-1 text-base font-semibold text-text">
            {address.label || "Saved address"}
          </p>
          <p className="mt-1 text-sm leading-6 text-text-secondary">
            {formatAddress(address)}
          </p>
        </div>
        {isGeocoded(address) ? (
          <Badge tone="success">Pinned</Badge>
        ) : (
          <Badge tone="warning">Pin missing</Badge>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onChange}>
          Change address
        </Button>
        <Button type="button" variant="ghost" onClick={onEdit}>
          Edit selected
        </Button>
      </div>
    </div>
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
    <div className="mt-3" aria-live="polite">
      {isCheckingServiceability ? (
        <p className="flex items-center gap-2 text-sm text-text-secondary">
          <Spinner />
          Checking whether we cover this area...
        </p>
      ) : serviceability === null ? null : serviceability.is_serviceable ? (
        <p className="text-sm font-medium text-success-text">We cover this area.</p>
      ) : serviceability.reason_code === AREA_PAUSED ? (
        <div className="rounded-card border border-warning-line bg-warning-surface p-4">
          <p className="font-semibold text-warning-text">Bookings are paused in this area</p>
          <p className="mt-1 text-sm text-text-secondary">{AREA_PAUSED_MESSAGE}</p>
        </div>
      ) : (
        <div className="rounded-card border border-warning-line bg-warning-surface p-4">
          <p className="font-semibold text-warning-text">We do not cover this address yet</p>
          <p className="mt-1 text-sm text-text-secondary">
            We are expanding across Hyderabad. Try another saved address, or check back soon.
          </p>
        </div>
      )}
    </div>
  );
}

function AddAddressActions({
  onUseMyLocation,
  onAddNew,
  centred = false,
}: {
  onUseMyLocation: () => void;
  onAddNew: () => void;
  centred?: boolean;
}) {
  return (
    <div className={centred ? "flex w-48 flex-col gap-2 min-[375px]:w-64" : "flex w-full flex-col gap-2"}>
      <Button type="button" block onClick={onUseMyLocation}>
        Use my location
      </Button>
      <Button type="button" variant="outline" block onClick={onAddNew}>
        Add a new address
      </Button>
    </div>
  );
}

/**
 * The saved list.
 *
 * Highlighting a row stages it; the dialog's footer commits it. Each row also
 * carries its own **Edit**, which is a `<button>` sitting *beside* the radio's
 * label rather than inside it — nesting an interactive control inside a
 * `<label>` makes the label's own click target ambiguous, and pressing Edit
 * would also select the row.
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
  addActions: {
    onUseMyLocation: () => void;
    onAddNew: () => void;
  } | null;
}) {
  return (
    <div className="flex flex-col gap-3">
      <fieldset className="border-0 p-0">
        <legend className="sr-only">Saved addresses</legend>
        <div className="flex flex-col gap-2">
          {addresses.map((address) => {
            const isChosen = pendingAddressId === address.id;
            return (
              // The card is the radio's label; Edit sits inside it but beside that label, so
              // pressing Edit never selects the row.
              <div
                key={address.id}
                className={cn(
                  "flex items-start rounded-2xl border transition-colors duration-fast",
                  "has-[input:focus-visible]:outline has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-action",
                  isChosen ? "border-action bg-action-surface" : "border-line bg-surface hover:border-line-strong",
                )}
              >
                <label className="min-w-0 flex-1 cursor-pointer p-4 pr-1">
                  <input
                    type="radio"
                    name="address"
                    value={address.id}
                    checked={isChosen}
                    onChange={() => onHighlight(address.id)}
                    className="sr-only"
                  />
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-text">{address.label || "Saved address"}</span>
                    {address.is_default ? <Badge tone="neutral">Default</Badge> : null}
                    {/* Never colour alone: the border marks the choice, and this says it. */}
                    {isChosen ? <Badge tone="success">Selected</Badge> : null}
                    {isGeocoded(address) ? null : <Badge tone="warning">Not pinned on map</Badge>}
                  </span>
                  <span className="mt-1 block break-words text-sm text-text-secondary">
                    {[address.line1, address.locality].filter(Boolean).join(", ")}
                  </span>
                  {address.landmark ? (
                    <span className="block text-sm text-text-muted">{address.landmark}</span>
                  ) : null}
                  <span className="mt-0.5 block text-xs font-semibold text-text-muted">
                    PIN {address.postal_code}
                  </span>
                </label>

                <Button
                  variant="ghost"
                  className="mr-1 mt-1.5 shrink-0"
                  onClick={() => onEdit(address)}
                  aria-label={`Edit ${address.label || "saved address"}`}
                >
                  Edit
                </Button>
              </div>
            );
          })}
        </div>
      </fieldset>

      {addActions !== null ? (
        <AddAddressActions
          onUseMyLocation={addActions.onUseMyLocation}
          onAddNew={addActions.onAddNew}
        />
      ) : (
        <div className="rounded-card border border-line bg-surface p-4">
          <h3 className="text-sm font-semibold text-text">Add another pinned address</h3>
          <div className="mt-3">{locationAction}</div>
        </div>
      )}

      <p className="text-sm leading-5 text-text-muted">
        Changing the address re-checks who can reach it.
      </p>
    </div>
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
  submitEdit: (event: FormEvent<HTMLFormElement>) => void;
  updateError: string | null;
  isUpdatingAddress: boolean;
  onBack: () => void;
}) {
  return (
    <form onSubmit={submitEdit}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-text">{selectedAddress.label || "Saved address"}</h3>
          <p className="mt-1 text-sm text-text-secondary">{formatAddress(selectedAddress)}</p>
        </div>
        {isGeocoded(selectedAddress) ? (
          <Badge tone="success">Pinned</Badge>
        ) : (
          <Badge tone="warning">Pin missing</Badge>
        )}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Label" required>
          <Input
            value={draft.label ?? ""}
            onChange={(event) => updateDraft("label", event.target.value)}
          />
        </Field>
        <Field label="House, flat or building" required>
          <Input
            value={draft.line1 ?? ""}
            onChange={(event) => updateDraft("line1", event.target.value)}
          />
        </Field>
        <Field label="Locality" required>
          <Input
            value={draft.locality ?? ""}
            onChange={(event) => updateDraft("locality", event.target.value)}
          />
        </Field>
        <Field label="Landmark">
          <Input
            value={draft.landmark ?? ""}
            onChange={(event) => updateDraft("landmark", event.target.value)}
          />
        </Field>
        <Field label="Line 2" className="sm:col-span-2">
          <Input
            value={draft.line2 ?? ""}
            onChange={(event) => updateDraft("line2", event.target.value)}
          />
        </Field>

        {isGeocoded(selectedAddress) && draft.city && draft.state && draft.postal_code ? (
          <div className="sm:col-span-2">
            <Disclosure
              summary="Edit city, state or PIN code"
              hint={`${draft.city ?? ""}, ${draft.state ?? ""} ${draft.postal_code ?? ""}`}
            >
              <div className="grid gap-4 pt-1 sm:grid-cols-3">
                <Field label="City" required>
                  <Input
                    value={draft.city ?? ""}
                    onChange={(event) => updateDraft("city", event.target.value)}
                  />
                </Field>
                <Field label="State" required>
                  <Input
                    value={draft.state ?? ""}
                    onChange={(event) => updateDraft("state", event.target.value)}
                  />
                </Field>
                <Field label="PIN code" required>
                  <Input
                    inputMode="numeric"
                    value={draft.postal_code ?? ""}
                    onChange={(event) => updateDraft("postal_code", event.target.value)}
                  />
                </Field>
              </div>
            </Disclosure>
          </div>
        ) : (
          <>
            <Field label="City" required>
              <Input
                value={draft.city ?? ""}
                onChange={(event) => updateDraft("city", event.target.value)}
              />
            </Field>
            <Field label="State" required>
              <Input
                value={draft.state ?? ""}
                onChange={(event) => updateDraft("state", event.target.value)}
              />
            </Field>
            <Field label="PIN code" required>
              <Input
                inputMode="numeric"
                value={draft.postal_code ?? ""}
                onChange={(event) => updateDraft("postal_code", event.target.value)}
              />
            </Field>
          </>
        )}
      </div>

      {updateError ? (
        <p role="alert" className="mt-4 text-sm font-medium text-danger-text">
          {updateError}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap justify-between gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>
          Back to saved addresses
        </Button>
        <Button
          type="submit"
          variant="secondary"
          loading={isUpdatingAddress}
          loadingLabel="Saving address"
        >
          Save address
        </Button>
      </div>
    </form>
  );
}
