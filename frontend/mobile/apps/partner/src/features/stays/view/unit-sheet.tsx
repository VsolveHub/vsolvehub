import { Button, Dialog, Input, QuantityStepper, Text, useT } from "@vsolve/mobile-ui";
import { useState } from "react";
import { Alert, Image, Pressable, ScrollView, View } from "react-native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { Camera, Plus, Trash2, X } from "lucide-react-native";

import {
  type StayProperty,
  type StayRoom,
  type StayUnit,
  byRoomNumber,
} from "../model";
import {
  addPartnerStayRoom,
  addPartnerStayUnitMedia,
  createPartnerStayUnit,
  deletePartnerStayRoom,
  deletePartnerStayUnitMedia,
  partnerStayRoomAction,
  updatePartnerStayRoom,
  updatePartnerStayUnit,
  uploadPartnerStayPhoto,
} from "../queries";
import { THEME_COLORS } from "../theme-colors";
import { AddRoomSheet } from "./add-room-sheet";
import { GuestPreview } from "./guest-preview";

export const FALLBACK_ROOM_NAMES = [
  "Single Room",
  "Double Sharing",
  "Triple Sharing",
  "Deluxe Room",
  "Dormitory Bed",
  "Studio",
  "Executive Room",
];

/** "101, 102 103" or one per line -> ["101", "102", "103"]. */
export function splitRoomNumbers(input: string): string[] {
  return input
    .split(/[,\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function UnitSheet({
  open,
  onOpenChange,
  property,
  editingUnit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  property?: StayProperty | null;
  editingUnit?: StayUnit | null;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editingUnit ? `Edit ${editingUnit.name}` : "Add room type"}
      description={
        property
          ? `Configure pricing and availability for ${property.title}`
          : "Configure room type and numbers"
      }
    >
      {open ? (
        <UnitSheetContent
          key={editingUnit?.id ?? "new"}
          property={property}
          editingUnit={editingUnit}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function UnitSheetContent({
  property,
  editingUnit,
  onOpenChange,
}: {
  property?: StayProperty | null;
  editingUnit?: StayUnit | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const isEditing = Boolean(editingUnit);
  const style = property?.room_style ?? "MIXED";
  const pricePeriod = property?.price_period ?? "MONTH";

  // Basic fields
  const [name, setName] = useState(editingUnit?.name ?? "");
  const [rateRupees, setRateRupees] = useState(
    editingUnit ? String(Math.round(editingUnit.nightly_rate_paise / 100)) : "",
  );
  const [sharingCount, setSharingCount] = useState(
    editingUnit?.sharing_count ?? (style === "PRIVATE" ? 1 : 2),
  );
  const [maxGuests, setMaxGuests] = useState(
    editingUnit?.max_guests ?? (style === "SHARED" ? 1 : 2),
  );
  const [quantity, setQuantity] = useState(editingUnit?.quantity ?? 1);
  const [roomNumbersText, setRoomNumbersText] = useState("");

  // Photos
  const [draftPhotos, setDraftPhotos] = useState<string[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);

  // Sub-dialogs for room management
  const [bookingRoom, setBookingRoom] = useState<StayRoom | null>(null);
  const [occupantName, setOccupantName] = useState("");
  const [releaseRoom, setReleaseRoom] = useState<StayRoom | null>(null);
  const [offRoom, setOffRoom] = useState<StayRoom | null>(null);
  const [newRoomNumber, setNewRoomNumber] = useState("");
  const [addingRoomNum, setAddingRoomNum] = useState(false);
  const [addRoomOpen, setAddRoomOpen] = useState(false);

  // Error & Status
  const [error, setError] = useState<string | null>(null);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["partner-stay-properties"] });
    void qc.invalidateQueries({ queryKey: ["partner-stays"] });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!property) throw new Error("Property not selected");
      const ratePaise = Math.round(Number(rateRupees) * 100);
      const roomNumbers = splitRoomNumbers(roomNumbersText);
      const computedQuantity = roomNumbers.length > 0 ? roomNumbers.length : quantity;

      return createPartnerStayUnit(property.id, {
        name: name.trim(),
        nightly_rate_paise: ratePaise,
        sharing_count: style === "PRIVATE" ? 1 : sharingCount,
        max_guests: style === "SHARED" ? sharingCount : maxGuests,
        quantity: computedQuantity,
        room_numbers: roomNumbers,
        image_urls: draftPhotos,
      });
    },
    onSuccess: () => {
      invalidate();
      onOpenChange(false);
    },
    onError: (err: any) => setError(err?.message || "Failed to add room unit"),
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editingUnit) throw new Error("No unit selected for edit");
      const ratePaise = Math.round(Number(rateRupees) * 100);

      return updatePartnerStayUnit(editingUnit.id, {
        name: name.trim(),
        nightly_rate_paise: ratePaise,
        sharing_count: style === "PRIVATE" ? 1 : sharingCount,
        max_guests: style === "SHARED" ? sharingCount : maxGuests,
      });
    },
    onSuccess: () => {
      invalidate();
      onOpenChange(false);
    },
    onError: (err: any) => setError(err?.message || "Failed to update room unit"),
  });

  const handlePickPhotos = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.8,
    });
    if (result.canceled || !result.assets.length) return;

    setUploadingPhotos(true);
    setError(null);
    try {
      for (const asset of result.assets) {
        if (asset.fileSize && asset.fileSize > 10 * 1024 * 1024) {
          setError("Each photo must be 10 MB or smaller.");
          continue;
        }
        const uploaded = await uploadPartnerStayPhoto(asset.uri, asset.fileName || "room.jpg");
        if (isEditing && editingUnit) {
          await addPartnerStayUnitMedia(editingUnit.id, uploaded.url);
          invalidate();
        } else {
          setDraftPhotos((prev) => [...prev, uploaded.url]);
        }
      }
    } catch (err: any) {
      setError(err?.message || "Could not upload photo.");
    } finally {
      setUploadingPhotos(false);
    }
  };

  const handleRemovePhoto = async (indexOrMediaId: string | number) => {
    if (isEditing && editingUnit && typeof indexOrMediaId === "string") {
      try {
        await deletePartnerStayUnitMedia(editingUnit.id, indexOrMediaId);
        invalidate();
      } catch (err: any) {
        setError(err?.message || "Failed to remove photo.");
      }
    } else if (typeof indexOrMediaId === "number") {
      setDraftPhotos((prev) => prev.filter((_, i) => i !== indexOrMediaId));
    }
  };

  const handleAddIndividualRoom = async () => {
    if (!editingUnit || !newRoomNumber.trim()) return;
    setError(null);
    try {
      await addPartnerStayRoom(editingUnit.id, { number: newRoomNumber.trim() });
      setNewRoomNumber("");
      setAddingRoomNum(false);
      invalidate();
    } catch (err: any) {
      setError(err?.message || "Failed to add room number.");
    }
  };

  const handleToggleRoom = async (room: StayRoom) => {
    if (room.status === "AVAILABLE") {
      setOffRoom(room);
    } else {
      try {
        await updatePartnerStayRoom(room.id, { available: true });
        invalidate();
      } catch (err: any) {
        setError(err?.message || "Failed to update room availability.");
      }
    }
  };

  const handleSave = () => {
    if (!name.trim()) {
      setError("Name the room, for example “Deluxe” or “Double sharing”.");
      return;
    }
    const rate = Number(rateRupees);
    if (isNaN(rate) || rate <= 0) {
      setError(`Enter the price in rupees.`);
      return;
    }

    if (!isEditing) {
      const roomNumbers = splitRoomNumbers(roomNumbersText);
      const lower = roomNumbers.map((n) => n.toLowerCase());
      const repeated = roomNumbers.find((n, i) => lower.indexOf(n.toLowerCase()) !== i);
      if (repeated) {
        setError(`${repeated} is listed twice.`);
        return;
      }
    }

    setError(null);
    if (isEditing) {
      updateMutation.mutate();
    } else {
      createMutation.mutate();
    }
  };

  const existingRooms = [...(editingUnit?.rooms ?? [])].sort(byRoomNumber);
  const existingMedia = editingUnit?.media ?? [];

  return (
    <>
      <ScrollView className="max-h-[75vh]" showsVerticalScrollIndicator={false}>
          <View className="flex-col gap-4 py-2">
            {/* Room Name & Suggestions */}
            <View>
              <Text className="text-xs font-semibold text-text">{t("screens.roomName")}</Text>
              <Input
                value={name}
                onChangeText={setName}
                placeholder={t("screens.eGDeluxeRoomOrDouble")}
                className="mt-1.5"
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-2">
                <View className="flex-row gap-1.5">
                  {FALLBACK_ROOM_NAMES.map((suggestion) => (
                    <Pressable
                      key={suggestion}
                      onPress={() => setName(suggestion)}
                      className={`rounded-full border px-2.5 py-1 ${
                        name === suggestion
                          ? "border-navy-900 bg-navy-900"
                          : "border-line bg-surface-muted"
                      }`}
                    >
                      <Text
                        className={`text-xs font-semibold ${
                          name === suggestion ? "text-white" : "text-text"
                        }`}
                      >
                        {suggestion}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            </View>

            {/* Price */}
            <View>
              <Text className="text-xs font-semibold text-text">
                {pricePeriod === "NIGHT" ? "Price per night (₹) *" : "Rent per month (₹) *"}
              </Text>
              <View className="relative mt-1.5">
                <Input
                  value={rateRupees}
                  onChangeText={setRateRupees}
                  placeholder="e.g. 8500"
                  keyboardType="numeric"
                  className="pl-7"
                />
                <Text className="absolute left-3 top-3 text-sm font-bold text-text-muted">₹</Text>
              </View>
            </View>

            {/* Room Numbers / Quantity (New Mode) */}
            {!isEditing ? (
              <View className="flex-col gap-2">
                <Text className="text-xs font-semibold text-text">{t("screens.roomNumbersOptional")}</Text>
                <Text className="text-xs text-text-muted">
                  {t("screens.onePerRoomSeparatedByCommas")}
                </Text>
                <Input
                  value={roomNumbersText}
                  onChangeText={setRoomNumbersText}
                  placeholder="101, 102, 103"
                  multiline
                  className="min-h-[3.5rem] py-2"
                />
                {splitRoomNumbers(roomNumbersText).length === 0 ? (
                  <View className="mt-2">
                    <Text className="text-xs font-semibold text-text">{t("screens.numberOfRooms")}</Text>
                    <View className="mt-1.5">
                      <QuantityStepper
                        value={quantity}
                        onChange={setQuantity}
                        min={1}
                        max={100}
                        label={t("screens.numberOfRooms2")}
                        decrementLabel={t("screens.decreaseRooms")}
                        incrementLabel={t("screens.increaseRooms")}
                      />
                    </View>
                  </View>
                ) : (
                  <Text className="text-xs text-text-muted font-medium">
                    {t("screens.roomSOfThisTypeWill", { length: splitRoomNumbers(roomNumbersText).length })}</Text>
                )}
              </View>
            ) : null}

            {/* Guests & Sharing */}
            <View className="flex-col gap-3">
              {style !== "SHARED" ? (
                <View>
                  <Text className="text-xs font-semibold text-text">{t("stays.rooms.guestsLabel")}</Text>
                  <Text className="text-xs text-text-muted mb-1.5">
                    {t("stays.rooms.guestsDescription")}
                  </Text>
                  <QuantityStepper
                    value={maxGuests}
                    onChange={setMaxGuests}
                    min={1}
                    max={10}
                    label={t("stays.rooms.guestsLabel")}
                    decrementLabel={t("screens.decreaseGuests")}
                    incrementLabel={t("screens.increaseGuests")}
                  />
                </View>
              ) : null}

              {style !== "PRIVATE" ? (
                <View>
                  <Text className="text-xs font-semibold text-text">{t("stays.rooms.sharingLabel")}</Text>
                  <Text className="text-xs text-text-muted mb-1.5">
                    {t("screens.1ForSingleRoom2For")}
                  </Text>
                  <QuantityStepper
                    value={sharingCount}
                    onChange={setSharingCount}
                    min={1}
                    max={10}
                    label={t("screens.peopleSharing")}
                    decrementLabel={t("screens.decreaseSharing")}
                    incrementLabel={t("screens.increaseSharing")}
                  />
                </View>
              ) : null}
            </View>

            {/* Photos */}
            <View className="flex-col gap-2">
              <Text className="text-xs font-semibold text-text">{t("stays.photos.roomPhotos")}</Text>
              <Text className="text-xs text-text-muted">
                {t("screens.showTheBedWashroomAndView")}
              </Text>

              <View className="flex-row flex-wrap gap-2">
                {/* Existing media in edit mode */}
                {isEditing &&
                  existingMedia.map((m) => (
                    <View
                      key={m.id}
                      className="relative h-20 w-20 overflow-hidden rounded-lg border border-line bg-surface-muted"
                    >
                      <Image source={{ uri: m.url }} className="h-full w-full" resizeMode="cover" />
                      <Pressable
                        onPress={() => handleRemovePhoto(m.id)}
                        className="absolute right-1 top-1 size-5 items-center justify-center rounded-full bg-white shadow-xs"
                      >
                        <X size={12} color={THEME_COLORS.navy900} />
                      </Pressable>
                    </View>
                  ))}

                {/* Draft photos in create mode */}
                {!isEditing &&
                  draftPhotos.map((url, index) => (
                    <View
                      key={url}
                      className="relative h-20 w-20 overflow-hidden rounded-lg border border-line bg-surface-muted"
                    >
                      <Image source={{ uri: url }} className="h-full w-full" resizeMode="cover" />
                      <Pressable
                        onPress={() => handleRemovePhoto(index)}
                        className="absolute right-1 top-1 size-5 items-center justify-center rounded-full bg-white shadow-xs"
                      >
                        <X size={12} color={THEME_COLORS.navy900} />
                      </Pressable>
                    </View>
                  ))}

                {/* Add Photo Button */}
                <Pressable
                  onPress={handlePickPhotos}
                  disabled={uploadingPhotos}
                  className="h-20 w-20 items-center justify-center rounded-lg border-2 border-dashed border-line bg-surface-muted"
                >
                  <Camera size={20} color={THEME_COLORS.zinc500} />
                  <Text className="mt-1 text-xs font-semibold text-text-muted">
                    {uploadingPhotos ? "Uploading…" : "Add photo"}
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Individual Numbered Rooms Management (Edit Mode) */}
            {isEditing && (
              <View className="mt-2 flex-col gap-2 rounded-xl border border-line bg-surface-muted p-3">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-bold text-text">{t("screens.numberedRooms")}</Text>
                  <Pressable
                    onPress={() => setAddRoomOpen(true)}
                    className="flex-row items-center gap-1 rounded-lg bg-navy-50 px-2.5 py-1 border border-navy-200"
                  >
                    <Plus size={13} color={THEME_COLORS.navy900} />
                    <Text className="text-xs font-semibold text-navy-900">{t("screens.addRoomLook")}</Text>
                  </Pressable>
                </View>

                {addingRoomNum ? (
                  <View className="flex-row items-center gap-2 mt-1">
                    <Input
                      value={newRoomNumber}
                      onChangeText={setNewRoomNumber}
                      placeholder="e.g. 104"
                      className="flex-1 h-8 text-xs"
                    />
                    <Button
                      variant="primary"
                      size="sm"
                      onPress={handleAddIndividualRoom}
                      className="h-8 px-3"
                    >
                      <Text className="text-xs font-bold text-white">{t("common.save")}</Text>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => setAddingRoomNum(false)}
                      className="h-8 px-2"
                    >
                      <Text className="text-xs text-text-muted">{t("common.cancel")}</Text>
                    </Button>
                  </View>
                ) : null}

                <View className="flex-col gap-2 mt-1">
                  {existingRooms.map((room) => {
                    const isAvailable = room.status === "AVAILABLE";
                    const isBooked = room.status === "BOOKED";

                    return (
                      <View
                        key={room.id}
                        className="flex-row items-center justify-between rounded-lg border border-line bg-surface p-2.5"
                      >
                        <View className="flex-1">
                          <Text className="text-sm font-bold text-text">{room.number}</Text>
                          <Text className="text-xs text-text-muted">
                            {isBooked
                              ? `🔴 Booked ${room.occupant_name ? `· ${room.occupant_name}` : ""}`
                              : isAvailable
                                ? "🟢 Available"
                                : "⚪ Switched off"}
                          </Text>
                          {editingUnit?.looks && editingUnit.looks.length > 1 ? (
                            <View className="self-start mt-1 rounded bg-navy-50 px-1.5 py-0.5 border border-navy-200">
                              <Text className="text-xs font-semibold text-navy-800">
                                {editingUnit.looks.find((l) => l.id === room.look)?.name || "Main look"}
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        <View className="flex-row items-center gap-2">
                          {isBooked ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onPress={() => setReleaseRoom(room)}
                              className="h-7 px-2"
                            >
                              <Text className="text-xs font-semibold text-text">{t("screens.release")}</Text>
                            </Button>
                          ) : (
                            <>
                              <Pressable
                                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                                onPress={() => handleToggleRoom(room)}
                                className={`h-7 px-2.5 rounded-full items-center justify-center border ${
                                  isAvailable
                                    ? "bg-emerald-50 border-emerald-300"
                                    : "bg-surface-muted border-line"
                                }`}
                              >
                                <Text
                                  className={`text-xs font-bold ${
                                    isAvailable ? "text-emerald-800" : "text-text-muted"
                                  }`}
                                >
                                  {isAvailable ? "ON" : "OFF"}
                                </Text>
                              </Pressable>

                              <Button
                                variant="secondary"
                                size="sm"
                                onPress={() => {
                                  setOccupantName("");
                                  setBookingRoom(room);
                                }}
                                className="h-7 px-2"
                              >
                                <Text className="text-xs font-semibold text-text">{t("screens.book")}</Text>
                              </Button>

                              {existingRooms.length > 1 ? (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={t("screens.deleteRoom")}
                                  hitSlop={8}
                                  onPress={() =>
                                    // A room delete cannot be undone, so it is never one tap.
                                    Alert.alert(t("screens.deleteRoom"), t("screens.deleteThisRoomThisCannotBe"), [
                                      { text: "Cancel", style: "cancel" },
                                      {
                                        text: "Delete",
                                        style: "destructive",
                                        onPress: async () => {
                                          try {
                                            await deletePartnerStayRoom(room.id);
                                            invalidate();
                                          } catch (err: any) {
                                            setError(err?.message || "Failed to delete room.");
                                          }
                                        },
                                      },
                                    ])
                                  }
                                  className="size-7 items-center justify-center rounded-full bg-rose-50"
                                >
                                  <Trash2 size={12} color={THEME_COLORS.rose600} />
                                </Pressable>
                              ) : null}
                              </>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}

            {isEditing && editingUnit && property ? (
              <GuestPreview property={property} unit={editingUnit} />
            ) : null}

            {error ? <Text className="text-xs text-rose-600">{error}</Text> : null}

            {/* Action Buttons */}
            <Button
              variant="primary"
              onPress={handleSave}
              disabled={createMutation.isPending || updateMutation.isPending || uploadingPhotos}
              className="mt-2"
            >
              <Text className="font-bold text-white">
                {createMutation.isPending || updateMutation.isPending
                  ? "Saving…"
                  : isEditing
                    ? "Save room type"
                    : "Add room type"}
              </Text>
            </Button>
          </View>
        </ScrollView>

      {/* Turn off room dialog */}
      <Dialog
        open={Boolean(offRoom)}
        onOpenChange={(o) => !o && setOffRoom(null)}
        title={offRoom ? `Turn off ${offRoom.number}?` : ""}
        description={t("stays.roomBlock.offBody")}
      >
        <View className="flex-row justify-end gap-2 pt-3">
          <Button variant="ghost" size="sm" onPress={() => setOffRoom(null)}>
            <Text className="text-xs font-semibold text-text">{t("stays.roomBlock.keepOn")}</Text>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onPress={async () => {
              if (offRoom) {
                await updatePartnerStayRoom(offRoom.id, { available: false });
                setOffRoom(null);
                invalidate();
              }
            }}
          >
            <Text className="text-xs font-bold text-white">{t("stays.roomBlock.turnOff")}</Text>
          </Button>
        </View>
      </Dialog>

      {/* Mark Booked dialog */}
      <Dialog
        open={Boolean(bookingRoom)}
        onOpenChange={(o) => !o && setBookingRoom(null)}
        title={t("stays.enquiry.bookingConfirmed")}
        description={
          bookingRoom
            ? `${bookingRoom.number} will show as Booked and stop appearing as available.`
            : ""
        }
      >
        <View className="py-2">
          <Text className="text-xs font-semibold text-text">{t("screens.guestSNameOptional")}</Text>
          <Input
            value={occupantName}
            onChangeText={setOccupantName}
            placeholder={t("stays.roomBlock.guestNamePlaceholder")}
            className="mt-1.5"
          />
          <View className="flex-row justify-end gap-2 pt-4">
            <Button variant="ghost" size="sm" onPress={() => setBookingRoom(null)}>
              <Text className="text-xs font-semibold text-text">{t("stays.enquiry.notYet")}</Text>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onPress={async () => {
                if (bookingRoom) {
                  await partnerStayRoomAction(bookingRoom.id, "book", {
                    occupant_name: occupantName.trim(),
                  });
                  setBookingRoom(null);
                  invalidate();
                }
              }}
            >
              <Text className="text-xs font-bold text-white">{t("screens.yesMarkBooked")}</Text>
            </Button>
          </View>
        </View>
      </Dialog>

      {/* Mark Available dialog */}
      <Dialog
        open={Boolean(releaseRoom)}
        onOpenChange={(o) => !o && setReleaseRoom(null)}
        title={releaseRoom ? `Make ${releaseRoom.number} available again?` : ""}
        description={t("stays.roomBlock.releaseBody")}
      >
        <View className="flex-row justify-end gap-2 pt-3">
          <Button variant="ghost" size="sm" onPress={() => setReleaseRoom(null)}>
            <Text className="text-xs font-semibold text-text">{t("common.cancel")}</Text>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onPress={async () => {
              if (releaseRoom) {
                await partnerStayRoomAction(releaseRoom.id, "release");
                setReleaseRoom(null);
                invalidate();
              }
            }}
          >
            <Text className="text-xs font-bold text-white">{t("stays.roomBlock.markAvailable")}</Text>
          </Button>
        </View>
      </Dialog>
      {editingUnit ? (
        <AddRoomSheet
          unit={editingUnit}
          open={addRoomOpen}
          onOpenChange={setAddRoomOpen}
        />
      ) : null}
    </>
  );
}
