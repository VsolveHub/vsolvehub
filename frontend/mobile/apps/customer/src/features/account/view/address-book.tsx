import { describeError } from "@vsolve/query/native";
import {
  COLOR_TOKENS,
  PALETTE,
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Skeleton,
  Text,
  ErrorScrollScope,
  useScrollToError,
} from "@vsolve/mobile-ui";
import { Home, MapPin, MoreVertical, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react-native";
import { useState, useRef, type ComponentRef } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

import {
  formatAddressLine,
  isGeocoded,
  useAddresses,
  useArchiveAddress,
  useCreateAddress,
  useUpdateAddress,
  type Address,
  type ResolvedLocation,
} from "@/features/addresses/queries";
import { LocationPicker } from "@/features/addresses/view/location-picker";

import {
  AccountAddressForm,
  EMPTY_DRAFT,
  draftFromAddress,
  patchFromDraft,
  type AddressDraft,
} from "./account-address-form";
import { AccountPageShell, AccountSection } from "./account-page-shell";
import { SITE_COLORS } from "@/lib/site-colors";

/**
 * The saved address book, the website's `address-book.tsx`: list, add, edit, delete.
 *
 * Adding starts on the map, because an address needs a pin: the fields then arrive filled in.
 * Deleting is confirmed, then verified (`useArchiveAddress` re-reads the list before it
 * resolves). Address text is rendered and nothing else: not stored, logged or put in a URL.
 */

type Editing = { mode: "closed" } | { mode: "create" } | { mode: "edit"; address: Address };

interface Pin {
  latitude: string;
  longitude: string;
}

function AddressBookHeader({ onAdd }: { onAdd: () => void }) {
  return (
    <View className="mb-4 gap-3 md:hidden min-[380px]:flex-row min-[380px]:items-start min-[380px]:justify-between">
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center gap-2.5">
          <View className="size-9 shrink-0 items-center justify-center rounded-full bg-signal-50">
            <MapPin size={16} strokeWidth={2.2} color={SITE_COLORS.accent} />
          </View>
          <Text className="text-lg font-extrabold text-navy-900">Saved addresses</Text>
        </View>
        <Text className="mt-2 text-sm leading-relaxed text-text-secondary">
          Where we send someone when you book. Pick one at checkout instead of typing it again.
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onAdd}
        className="h-11 shrink-0 flex-row items-center justify-center gap-1 self-start rounded-full border border-site-accent bg-white px-3.5 shadow-xs active:bg-signal-50"
      >
        <Plus size={16} strokeWidth={2.4} color={SITE_COLORS.accent} />
        <Text className="text-sm font-bold text-site-accent">Add address</Text>
      </Pressable>
    </View>
  );
}

function AddressRow({
  address,
  onEdit,
  onDelete,
  isOnlyAddress,
}: {
  address: Address;
  onEdit: () => void;
  onDelete: () => void;
  isOnlyAddress: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <View className="rounded-2xl border border-site-edge bg-white shadow-xs" style={{ zIndex: menuOpen ? 10 : 0 }}>
      <View className="flex-row items-start gap-3 p-4">
        <View className="mt-0.5 size-11 shrink-0 items-center justify-center rounded-full bg-signal-50">
          <Home size={20} strokeWidth={2} color={SITE_COLORS.accent} />
        </View>
        <View className="min-w-0 flex-1">
          <View className="flex-row items-start gap-2">
            <View className="min-w-0 flex-1">
              <View className="flex-row flex-wrap items-center gap-2">
                <Text className="text-base font-extrabold text-navy-900">{address.label || "Saved address"}</Text>
                {address.is_default ? <Badge tone="info">Default</Badge> : null}
                {isGeocoded(address) ? null : <Badge tone="warning">Not pinned</Badge>}
              </View>
              <Text className="mt-1 text-sm leading-relaxed text-text-secondary">{formatAddressLine(address)}</Text>
              {address.landmark ? <Text className="mt-0.5 text-sm text-text-muted">Near {address.landmark}</Text> : null}
            </View>
            <View className="relative shrink-0">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`More actions for ${address.label || "saved address"}`}
                accessibilityState={{ expanded: menuOpen }}
                onPress={() => setMenuOpen((open) => !open)}
                className="size-11 items-center justify-center rounded-full active:bg-site-page"
              >
                <MoreVertical size={20} strokeWidth={2} color={SITE_COLORS.icon} />
              </Pressable>
              {menuOpen ? (
                <View className="absolute right-0 top-12 z-10 min-w-[9.5rem] overflow-hidden rounded-xl border border-line bg-white py-1 shadow-md">
                  <Pressable
                    accessibilityRole="menuitem"
                    onPress={() => {
                      setMenuOpen(false);
                      onEdit();
                    }}
                    className="flex-row items-center gap-2 px-3 py-2.5 active:bg-site-page"
                  >
                    <Pencil size={14} strokeWidth={2} color={SITE_COLORS.night} />
                    <Text className="text-sm font-semibold text-navy-900">Edit</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="menuitem"
                    onPress={() => {
                      setMenuOpen(false);
                      onDelete();
                    }}
                    className="flex-row items-center gap-2 px-3 py-2.5 active:bg-red-50"
                  >
                    <Trash2 size={14} strokeWidth={2} color={SITE_COLORS.delete} />
                    <Text className="text-sm font-semibold text-red-600">Delete</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </View>

      <View className="flex-row border-t border-site-edge">
        <Pressable
          accessibilityRole="button"
          onPress={onEdit}
          className="min-h-11 flex-1 flex-row items-center justify-center gap-1.5 border-r border-site-edge active:bg-site-page"
        >
          <Pencil size={14} strokeWidth={2.2} color={COLOR_TOKENS.textLink} />
          <Text className="text-sm font-bold text-navy-800">Edit</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={onDelete}
          className="min-h-11 flex-1 flex-row items-center justify-center gap-1.5 active:bg-red-50"
        >
          <Trash2 size={14} strokeWidth={2.2} color={SITE_COLORS.delete} />
          <Text className="text-sm font-bold text-red-600">Delete</Text>
        </Pressable>
      </View>

      {isOnlyAddress && !isGeocoded(address) ? (
        <Text className="border-t border-site-edge px-4 py-3 text-sm text-warning-text">
          Pin this address before you book — we cannot send anyone to an address without one.
        </Text>
      ) : null}
    </View>
  );
}

function AddressPromoArt() {
  return (
    <Svg viewBox="0 0 88 72" width={80} height={64}>
      <Rect x={18} y={28} width={48} height={32} rx={4} fill={PALETTE.signal[100]} />
      <Path d="M14 32 42 12l28 20" fill={PALETTE.signal[200]} />
      <Rect x={36} y={42} width={12} height={18} rx={1.5} fill={SITE_COLORS.accent} />
      <Circle cx={64} cy={18} r={12} fill={SITE_COLORS.accent} />
      <Path d="M64 11.5c-3.2 0-5.8 2.5-5.8 5.6 0 4.2 5.8 10.4 5.8 10.4s5.8-6.2 5.8-10.4c0-3.1-2.6-5.6-5.8-5.6Z" fill="white" />
      <Circle cx={64} cy={17.1} r={2.1} fill={SITE_COLORS.accent} />
    </Svg>
  );
}

export function AddressBook({ embedded = false }: { embedded?: boolean } = {}) {
  const addressesQuery = useAddresses();
  const createAddress = useCreateAddress();
  const updateAddress = useUpdateAddress();
  const archiveAddress = useArchiveAddress();

  const [status, setStatus] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>({ mode: "closed" });
  const [draft, setDraft] = useState<AddressDraft>(EMPTY_DRAFT);
  const [pin, setPin] = useState<Pin | null>(null);
  const [repinned, setRepinned] = useState(false);
  const [formattedAddress, setFormattedAddress] = useState("");
  const [step, setStep] = useState<"pin" | "form">("form");
  const [pendingDelete, setPendingDelete] = useState<Address | null>(null);
  const [mapTouching, setMapTouching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const errorScroll = useScrollToError(scrollRef);

  const addresses = addressesQuery.data ?? [];
  const saveError = editing.mode === "create" ? createAddress.error : updateAddress.error;
  const isSaving = createAddress.isPending || updateAddress.isPending;

  const onRefresh = async () => {
    setRefreshing(true);
    await addressesQuery.refetch();
    setRefreshing(false);
  };

  function closeEditor() {
    setEditing({ mode: "closed" });
    setDraft(EMPTY_DRAFT);
    setPin(null);
    setFormattedAddress("");
    setRepinned(false);
    setStep("form");
    createAddress.reset();
    updateAddress.reset();
  }

  function startCreate() {
    setEditing({ mode: "create" });
    setDraft({ ...EMPTY_DRAFT, is_default: addresses.length === 0 });
    setPin(null);
    setFormattedAddress("");
    setRepinned(false);
    setStep("pin");
  }

  function startEdit(address: Address) {
    setEditing({ mode: "edit", address });
    setDraft(draftFromAddress(address));
    setPin(isGeocoded(address) ? { latitude: address.latitude, longitude: address.longitude } : null);
    setFormattedAddress(formatAddressLine(address));
    setRepinned(false);
    setStep("form");
    updateAddress.reset();
  }

  function onPinConfirmed(resolved: ResolvedLocation) {
    setPin({ latitude: resolved.latitude, longitude: resolved.longitude });
    if (editing.mode === "edit") setRepinned(true);
    setFormattedAddress(resolved.formatted_address || "");
    setDraft((current) => ({
      ...current,
      ...(editing.mode === "create" ? { line1: resolved.line1 } : {}),
      locality: resolved.locality || current.locality,
      city: resolved.city || current.city,
      state: resolved.state || current.state,
      postal_code: resolved.postal_code || current.postal_code,
    }));
    setStep("form");
  }

  async function save() {
    const patch = patchFromDraft(draft);
    try {
      if (editing.mode === "create") {
        if (!pin) return;
        await createAddress.mutateAsync({
          label: patch.label!,
          line1: patch.line1!,
          line2: patch.line2,
          landmark: patch.landmark,
          locality: patch.locality!,
          city: patch.city!,
          state: patch.state!,
          postal_code: patch.postal_code!,
          country_code: "IN",
          latitude: pin.latitude,
          longitude: pin.longitude,
          source: "REVERSE_GEOCODED",
          is_default: draft.is_default,
        });
        setStatus("Address saved.");
      } else if (editing.mode === "edit") {
        await updateAddress.mutateAsync({
          addressId: editing.address.id,
          patch:
            pin && (repinned || !isGeocoded(editing.address))
              ? { ...patch, latitude: pin.latitude, longitude: pin.longitude, source: "REVERSE_GEOCODED" }
              : patch,
        });
        setStatus("Address updated.");
      }
      closeEditor();
    } catch {
      // Kept open with the draft intact; the form renders the mutation's own error.
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const label = pendingDelete.label || "Saved address";
    try {
      await archiveAddress.mutateAsync(pendingDelete.id);
      setPendingDelete(null);
      setStatus(`${label} deleted.`);
    } catch {
      // The dialog stays open and shows why.
    }
  }

  let body;
  if (addressesQuery.isPending) {
    body = (
      <View className="gap-3">
        {Array.from({ length: 2 }, (_, index) => (
          <Skeleton key={index} className="h-28 w-full" />
        ))}
      </View>
    );
  } else if (addressesQuery.isError) {
    body = (
      <ErrorState
        title="We could not load your addresses"
        message={describeError(addressesQuery.error, "read").message}
        actionLabel="Try again"
        onAction={() => void addressesQuery.refetch()}
        reference={describeError(addressesQuery.error, "read").reference}
      />
    );
  } else {
    body = (
      <View>
        <Text accessibilityLiveRegion="polite" className="sr-only h-0 w-0">
          {status ?? ""}
        </Text>

        {addresses.length === 0 ? (
          <View className="rounded-[1.25rem] border border-site-edge bg-white p-4 shadow-xs md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none">
            <AddressBookHeader onAdd={startCreate} />
            <EmptyState
              title="No saved addresses"
              description="Save an address and we can send someone to the right door, and check that we cover your area before you book."
              action={<Button onPress={startCreate}>Add an address</Button>}
            />
          </View>
        ) : (
          <View className="rounded-[1.25rem] border border-site-edge bg-white p-4 shadow-xs md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none">
            <AddressBookHeader onAdd={startCreate} />
            <View className="gap-3">
              {addresses.map((address) => (
                <AddressRow
                  key={address.id}
                  address={address}
                  isOnlyAddress={addresses.length === 1}
                  onEdit={() => startEdit(address)}
                  onDelete={() => setPendingDelete(address)}
                />
              ))}
            </View>

            <View className="mt-4 flex-row items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-3.5 py-3 md:hidden">
              <View className="mt-0.5 size-8 shrink-0 items-center justify-center rounded-full bg-white">
                <ShieldCheck size={16} strokeWidth={2.1} color={COLOR_TOKENS.settingsProfile} />
              </View>
              <Text className="min-w-0 flex-1 text-sm leading-relaxed text-blue-800">
                Your default address will be used for faster checkout.
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add another address"
              onPress={startCreate}
              className="mt-4 flex-row items-center gap-3 rounded-2xl border border-signal-100 bg-signal-50 px-4 py-3.5 active:bg-site-tint md:hidden"
            >
              <View className="size-10 shrink-0 items-center justify-center rounded-full bg-white shadow-xs">
                <MapPin size={20} strokeWidth={2.1} color={SITE_COLORS.accent} />
              </View>
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-extrabold text-navy-900">Add more addresses</Text>
                <Text className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                  Save multiple addresses and choose the one that works best for you.
                </Text>
              </View>
              <AddressPromoArt />
            </Pressable>

            <View className="mt-4 hidden md:flex">
              <Button variant="outline" onPress={startCreate}>
                Add another address
              </Button>
            </View>
          </View>
        )}

        <Dialog
          open={editing.mode !== "closed"}
          onOpenChange={(open) => {
            if (!open && !isSaving) closeEditor();
          }}
          title={step === "pin" ? "Set the location" : editing.mode === "edit" ? "Edit address" : "Add an address"}
          description={
            step === "pin"
              ? "Search, use your location, or drag the map so the pin sits on the door."
              : editing.mode === "edit"
                ? "Correct the details. The pin stays where it is unless you pin again."
                : "We filled this in from the pin. Correct anything we got wrong."
          }
        >
          <ScrollView
            ref={scrollRef}
            scrollEnabled={!mapTouching}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {step === "pin" ? (
              <>
                <LocationPicker
                  initial={pin}
                  autoLocate={editing.mode === "create" && pin === null}
                  onConfirm={onPinConfirmed}
                  onMapTouchingChange={setMapTouching}
                />
                <View className="mt-2">
                  <Button
                    variant="ghost"
                    block
                    onPress={editing.mode === "create" && pin === null ? closeEditor : () => setStep("form")}
                  >
                    {editing.mode === "create" && pin === null
                      ? "Cancel"
                      : pin === null
                        ? "Back to the details"
                        : "Keep the current pin"}
                  </Button>
                </View>
              </>
            ) : null}

            {step === "form" && editing.mode === "create" && !pin ? (
              <Text className="mb-4 text-sm text-text-secondary">
                An address needs a map pin before it can be saved. Pin your location to continue.
              </Text>
            ) : null}

            {step === "form" ? (
              <ErrorScrollScope scroll={errorScroll}>
                <AccountAddressForm
                  draft={draft}
                  onChange={setDraft}
                  onSubmit={() => void save()}
                  error={saveError}
                  isSaving={isSaving}
                  submitLabel={editing.mode === "edit" ? "Save changes" : "Save address"}
                  onCancel={closeEditor}
                  hasPin={pin !== null}
                  onRepin={() => setStep("pin")}
                  showDefaultToggle={addresses.length > 0}
                  formattedAddress={formattedAddress}
                />
              </ErrorScrollScope>
            ) : null}
          </ScrollView>
        </Dialog>

        <Dialog
          open={pendingDelete !== null}
          onOpenChange={(open) => {
            if (!open && !archiveAddress.isPending) {
              setPendingDelete(null);
              archiveAddress.reset();
            }
          }}
          title="Delete this address?"
          description="It will no longer be offered when you book. Bookings that already use it keep it."
          dismissable={!archiveAddress.isPending}
          footer={
            <View className="flex-row items-center justify-end gap-2">
              <Button
                variant="ghost"
                onPress={() => {
                  setPendingDelete(null);
                  archiveAddress.reset();
                }}
                disabled={archiveAddress.isPending}
              >
                Keep it
              </Button>
              <Button
                variant="danger"
                onPress={() => void confirmDelete()}
                loading={archiveAddress.isPending}
                loadingLabel="Deleting address"
              >
                Delete address
              </Button>
            </View>
          }
        >
          {pendingDelete ? (
            <View className="rounded-control border border-line bg-surface-sunken px-3 py-2.5">
              <Text className="text-sm font-semibold text-text">{pendingDelete.label || "Saved address"}</Text>
              <Text className="mt-0.5 text-sm text-text-secondary">{formatAddressLine(pendingDelete)}</Text>
            </View>
          ) : null}
          {archiveAddress.isError ? (
            <Text accessibilityRole="alert" className="mt-3 text-sm font-medium text-danger-text">
              {describeError(archiveAddress.error, "mutation").message}
            </Text>
          ) : null}
        </Dialog>
      </View>
    );
  }

  const section = (
    <AccountSection
      title="Saved addresses"
      description="Where we send someone when you book. Pick one at checkout instead of typing it again."
      collapseHeaderOnMobile
    >
      {body}
    </AccountSection>
  );

  if (embedded) return section;
  return (
    <AccountPageShell activeTab="addresses" onRefresh={onRefresh} refreshing={refreshing}>
      {section}
    </AccountPageShell>
  );
}
