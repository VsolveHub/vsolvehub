// Ported from frontend/apps/partner/features/rentals/view/rentals-workspace.tsx
import {
  Button,
  COLOR_TOKENS,
  Dialog,
  ErrorAnchor,
  ErrorScrollScope,
  FluidTextInput,
  MAX_FONT_SCALE,
  QuantityStepper,
  Text,
  useScrollToError,
  useT,
} from "@vsolve/mobile-ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { Camera, MapPin, Trash2, X } from "lucide-react-native";
import { useState, useRef, type ComponentRef } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, View } from "react-native";

import { isApiRequestError } from "@vsolve/api-client";
import { getCurrentPosition, PlaceSearch, useReverseGeocode } from "@vsolve/mobile-core";
import { GALLERY_AS_JPEG } from "@/lib/gallery-photo";

import type { AssetSchema, PartnerRentalAsset } from "../model";
import {
  createPartnerRentalAsset,
  deletePartnerRentalAsset,
  deletePartnerRentalAssetMedia,
  fetchRentalTaxonomy,
  updatePartnerRentalAsset,
  uploadPartnerRentalPhoto,
} from "../queries";

const MAX_PHOTOS = 8;

type PhotoDraft = {
  localUri: string;
  remoteUrl?: string;
  mediaId?: string;
  uploading: boolean;
  error?: string;
};

export function RentalAdSheet({
  open,
  onOpenChange,
  editingAsset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingAsset?: PartnerRentalAsset | null;
}) {
  const t = useT();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [dailyRateRupees, setDailyRateRupees] = useState("");
  const [depositRupees, setDepositRupees] = useState("");
  const [depositOverridden, setDepositOverridden] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [pin, setPin] = useState<{ latitude: string; longitude: string } | null>(null);
  const [addressLine, setAddressLine] = useState("");
  const [area, setArea] = useState("");
  const [city, setCity] = useState("");
  const [pincode, setPincode] = useState("");
  const [formattedAddress, setFormattedAddress] = useState("");

  const reverseGeocode = useReverseGeocode();

  function placePin(lat: string, lng: string) {
    setPin({ latitude: lat, longitude: lng });
    reverseGeocode.mutate(
      { latitude: lat, longitude: lng },
      {
        onSuccess: (found) => {
          setArea(found.locality || "");
          setCity(found.city || "");
          setPincode(found.postal_code ? found.postal_code.replace(/\D/g, "").slice(0, 6) : "");
          setFormattedAddress(
            found.formatted_address ||
              [found.line1, found.locality, found.city, found.postal_code].filter(Boolean).join(", "),
          );
          if (!addressLine.trim() && found.line1) {
            setAddressLine(found.line1);
          }
        },
      },
    );
  }

  async function handleLocate() {
    try {
      const pos = await getCurrentPosition();
      placePin(
        pos.coords.latitude.toFixed(6),
        pos.coords.longitude.toFixed(6),
      );
    } catch {
      Alert.alert(
        t("screens.locationUnavailable"),
        t("screens.couldNotDetectYourCurrentLocation"),
      );
    }
  }
  const [description, setDescription] = useState("");

  const [selectedSubcategorySlug, setSelectedSubcategorySlug] = useState("");
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [selectedVariantId, setSelectedVariantId] = useState("");

  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [removedMediaIds, setRemovedMediaIds] = useState<string[]>([]);
  const [structuredFields, setStructuredFields] = useState<Record<string, string>>({});
  const [otherModeFields, setOtherModeFields] = useState<Record<string, boolean>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const errorScroll = useScrollToError(scrollRef);
  const { showFirstError } = errorScroll;

  // Taxonomy queries
  const taxonomyQuery = useQuery({
    queryKey: ["partner-rentals-taxonomy"],
    queryFn: fetchRentalTaxonomy,
  });

  const subcategories = taxonomyQuery.data ?? [];
  const selectedSubcategory = subcategories.find((s) => s.slug === selectedSubcategorySlug);
  const services = selectedSubcategory?.services ?? [];
  const selectedService = services.find((s) => s.id === selectedServiceId);
  const variants = selectedService?.variants ?? [];
  const selectedVariant = variants.find((v) => v.id === selectedVariantId);

  const assetSchema: AssetSchema = (selectedVariant?.asset_schema as AssetSchema) ?? {};
  const schemaProps = assetSchema?.properties ?? {};
  const schemaKeys = Object.keys(schemaProps);
  const requiredSchemaKeys = new Set(Array.isArray(assetSchema?.required) ? assetSchema.required : []);

  // React 19 State Adjustment during render when editingAsset changes
  const [prevEditingAssetId, setPrevEditingAssetId] = useState<string | null | undefined>(undefined);
  if (editingAsset?.id !== prevEditingAssetId) {
    setPrevEditingAssetId(editingAsset?.id);
    if (editingAsset) {
      setTitle(editingAsset.title || "");
      setDailyRateRupees(String(Math.round((editingAsset.daily_rate_paise || 0) / 100)));
      setDepositRupees(String(Math.round((editingAsset.deposit_paise || 0) / 100)));
      setDepositOverridden(true);
      setQuantity(editingAsset.quantity_available || 1);
      if (editingAsset.pickup_latitude && editingAsset.pickup_longitude) {
        setPin({
          latitude: editingAsset.pickup_latitude,
          longitude: editingAsset.pickup_longitude,
        });
      } else {
        setPin(null);
      }
      const initialLine = editingAsset.pickup_address_line || editingAsset.pickup_address?.line_1 || "";
      const initialArea = editingAsset.pickup_area || editingAsset.pickup_address?.area || "";
      const initialCity = editingAsset.pickup_city || editingAsset.pickup_address?.city || "";
      const initialPincode = editingAsset.pickup_pincode || editingAsset.pickup_address?.pincode || "";
      setAddressLine(initialLine);
      setArea(initialArea);
      setCity(initialCity);
      setPincode(initialPincode);
      setFormattedAddress([initialLine, initialArea, initialCity, initialPincode].filter(Boolean).join(", "));
      setDescription(editingAsset.description || "");
      setSelectedVariantId(editingAsset.variant_id || "");
      setStructuredFields((editingAsset.structured_fields as Record<string, string>) || {});

      const existingMedia = editingAsset.media || [];
      const mediaPhotos: PhotoDraft[] = existingMedia.map((m) => ({
        localUri: m.url,
        remoteUrl: m.url,
        mediaId: m.id,
        uploading: false,
      }));
      const fallbackUrls = (editingAsset.image_urls || []).filter(
        (url) => !mediaPhotos.some((m) => m.remoteUrl === url),
      );
      setPhotos([
        ...mediaPhotos,
        ...fallbackUrls.map((url) => ({ localUri: url, remoteUrl: url, uploading: false })),
      ]);
      setRemovedMediaIds([]);
      setOtherModeFields({});
      setFormError(null);
    } else {
      setTitle("");
      setDailyRateRupees("");
      setDepositRupees("");
      setDepositOverridden(false);
      setQuantity(1);
      setDescription("");
      setSelectedSubcategorySlug("");
      setSelectedServiceId("");
      setSelectedVariantId("");
      setPin(null);
      setAddressLine("");
      setArea("");
      setCity("");
      setPincode("");
      setFormattedAddress("");
      setPhotos([]);
      setRemovedMediaIds([]);
      setOtherModeFields({});
      setStructuredFields({});
      setFormError(null);
    }
  }

  // Update default deposit from variant when variant changes
  const [prevVariantId, setPrevVariantId] = useState<string | null>(null);
  if (selectedVariantId !== prevVariantId) {
    setPrevVariantId(selectedVariantId);
    if (!depositOverridden && selectedVariant?.default_deposit_paise != null) {
      setDepositRupees(String(Math.round(selectedVariant.default_deposit_paise / 100)));
    }
  }

  // W-087: Unsaved changes dirty checker
  const isDirty = () => {
    if (editingAsset) {
      const origTitle = editingAsset.title || "";
      const origDailyRate = String(Math.round((editingAsset.daily_rate_paise || 0) / 100));
      const origDeposit = String(Math.round((editingAsset.deposit_paise || 0) / 100));
      const origQty = editingAsset.quantity_available || 1;
      const origDesc = editingAsset.description || "";
      return (
        title !== origTitle ||
        dailyRateRupees !== origDailyRate ||
        depositRupees !== origDeposit ||
        quantity !== origQty ||
        addressLine !== (editingAsset.pickup_address_line || editingAsset.pickup_address?.line_1 || "") ||
        area !== (editingAsset.pickup_area || editingAsset.pickup_address?.area || "") ||
        city !== (editingAsset.pickup_city || editingAsset.pickup_address?.city || "") ||
        pincode !== (editingAsset.pickup_pincode || editingAsset.pickup_address?.pincode || "") ||
        (pin ? pin.latitude !== (editingAsset.pickup_latitude || "") || pin.longitude !== (editingAsset.pickup_longitude || "") : Boolean(editingAsset.pickup_latitude)) ||
        description !== origDesc ||
        removedMediaIds.length > 0 ||
        photos.some((p) => !p.mediaId)
      );
    }
    return Boolean(
      title.trim() ||
        dailyRateRupees.trim() ||
        description.trim() ||
        photos.length > 0 ||
        selectedSubcategorySlug ||
        selectedServiceId ||
        selectedVariantId,
    );
  };

  const handleDismiss = () => {
    if (isDirty()) {
      Alert.alert(
        t("screens.discardUnsavedChanges"),
        t("screens.youHaveUnsavedChangesAreYou"),
        [
          { text: "Keep Editing", style: "cancel" },
          {
            text: "Discard",
            style: "destructive",
            onPress: () => onOpenChange(false),
          },
        ],
      );
    } else {
      onOpenChange(false);
    }
  };

  const pickPhotos = async () => {
    if (photos.length >= MAX_PHOTOS) {
      setFormError(`You can add up to ${MAX_PHOTOS} photos.`);
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(t("screens.permissionRequired"), t("screens.pleaseAllowGalleryAccessToUpload"));
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.8,
      ...GALLERY_AS_JPEG,
    });
    if (result.canceled) return;

    const remaining = MAX_PHOTOS - photos.length;
    const chosen = result.assets.slice(0, remaining);

    const newDrafts: PhotoDraft[] = chosen.map((file) => ({
      localUri: file.uri,
      uploading: true,
    }));
    setPhotos((curr) => [...curr, ...newDrafts]);
    setFormError(null);

    await Promise.all(
      chosen.map(async (file) => {
        try {
          const uploaded = await uploadPartnerRentalPhoto(file.uri, file.fileName || "photo.jpg");
          setPhotos((curr) =>
            curr.map((p) =>
              p.localUri === file.uri
                ? { ...p, remoteUrl: uploaded.url, uploading: false, error: undefined }
                : p,
            ),
          );
        } catch {
          setPhotos((curr) =>
            curr.map((p) =>
              p.localUri === file.uri
                ? { ...p, uploading: false, error: "Upload failed" }
                : p,
            ),
          );
        }
      }),
    );
  };

  // W-076: Track removed media IDs for server deletion
  const removePhoto = (index: number) => {
    const photo = photos[index];
    if (photo?.mediaId) {
      setRemovedMediaIds((curr) => [...curr, photo.mediaId!]);
    }
    setPhotos((curr) => curr.filter((_, i) => i !== index));
  };

  // An older ad may have no pickup address saved; editing its price must still work.
  const hasAddress = Boolean(addressLine.trim() || area.trim() || city.trim() || pincode.trim());

  const mutation = useMutation({
    mutationFn: async () => {
      const dailyPaise = Math.round(Number(dailyRateRupees) * 100);
      const depositPaise = Math.round(Number(depositRupees) * 100);
      const imageUrls = photos.map((p) => p.remoteUrl).filter((url): url is string => Boolean(url));

      const payload = {
        title: title.trim(),
        daily_rate_paise: dailyPaise,
        deposit_paise: depositPaise,
        quantity_available: quantity,
        description: description.trim(),
        variant_id: selectedVariantId || undefined,
        structured_fields: structuredFields,
        image_urls: imageUrls,
        // The server writes the short location label from these, as for the website.
        ...(hasAddress
          ? {
              pickup_address_line: addressLine.trim(),
              pickup_area: area.trim(),
              pickup_city: city.trim(),
              pickup_pincode: pincode.trim(),
            }
          : {}),
        ...(pin ? { pickup_latitude: pin.latitude, pickup_longitude: pin.longitude } : {}),
      };

      if (editingAsset) {
        // W-076: Delete removed media entities on the server
        for (const mediaId of removedMediaIds) {
          try {
            await deletePartnerRentalAssetMedia(editingAsset.id, mediaId);
          } catch (err: unknown) {
            // Treat 404 (already deleted) as success; re-throw any other error
            if (isApiRequestError(err) && err.status === 404) {
              continue;
            }
            throw err;
          }
        }
        return updatePartnerRentalAsset(editingAsset.id, payload);
      }
      return createPartnerRentalAsset(payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["partner-rental-assets"] });
      onOpenChange(false);
      Alert.alert(
        t("screens.success"),
        editingAsset
          ? "Rental ad updated successfully."
          : "Rental ad created as Draft. Submit it for review to publish.",
      );
    },
    onError: (err: Error) => {
      setFormError(err?.message || "Failed to save rental ad. Please check all fields.");
      showFirstError();
    },
  });

  // W-081: Delete listing mutation & action
  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!editingAsset) return;
      await deletePartnerRentalAsset(editingAsset.id);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["partner-rental-assets"] });
      onOpenChange(false);
      Alert.alert(t("screens.deleted"), t("screens.rentalEquipmentListingWasRemoved"));
    },
    onError: (err: Error) => {
      Alert.alert(t("screens.error"), err?.message || "Failed to delete equipment ad.");
    },
  });

  const handleDeleteListing = () => {
    Alert.alert(
      t("screens.deleteEquipmentListing2"),
      t("screens.areYouSureYouWantTo"),
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => deleteMutation.mutate(),
        },
      ],
    );
  };

  const handleSubmit = () => {
    // The banner is at the top of a long sheet and the button at the bottom.
    showFirstError();
    if (!title.trim()) {
      setFormError("Add a title for your rental equipment.");
      return;
    }
    const rate = Number(dailyRateRupees);
    if (isNaN(rate) || rate <= 0) {
      setFormError("Enter a valid daily rental rate in rupees.");
      return;
    }
    const dep = Number(depositRupees);
    if (isNaN(dep) || dep < 0) {
      setFormError("Enter a valid security deposit in rupees.");
      return;
    }
    if (!editingAsset || hasAddress) {
      if (!addressLine.trim() || !city.trim()) {
        setFormError(t("rentals.ads.errorAddress"));
        return;
      }
      if (!/^[1-9]\d{5}$/.test(pincode.trim())) {
        setFormError(t("rentals.ads.errorPincode"));
        return;
      }
    }
    if (photos.some((p) => p.uploading)) {
      setFormError("Wait for all photos to finish uploading.");
      return;
    }
    if (photos.some((p) => p.error)) {
      setFormError("Remove failed photos and try uploading again.");
      return;
    }
    if (photos.length < 1) {
      setFormError("Add at least one photo for your equipment.");
      return;
    }
    setFormError(null);
    mutation.mutate();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          handleDismiss();
        } else {
          onOpenChange(true);
        }
      }}
      title={editingAsset ? "Edit Rental Ad" : "Post Rental Equipment"}
      description={t("screens.offerToolsMachineryToVerifiedCustomers")}
    >
      <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" className="max-h-[80vh]" contentContainerClassName="gap-4 py-2" showsVerticalScrollIndicator={false}>
        {formError ? (
          <ErrorScrollScope scroll={errorScroll}>
            <ErrorAnchor>
              <View className="rounded-xl bg-danger/10 p-3">
                <Text className="text-xs font-semibold text-danger">{formError}</Text>
              </View>
            </ErrorAnchor>
          </ErrorScrollScope>
        ) : null}

        {/* Taxonomy Picker (Only in create mode) */}
        {!editingAsset ? (
          <View className="gap-3 rounded-2xl border border-line bg-canvas p-3.5">
            <Text className="text-xs font-bold uppercase tracking-wider text-text-secondary">
              {t("screens.categoryEquipmentType")}
            </Text>

            {taxonomyQuery.isPending ? (
              <View className="py-4 items-center">
                <ActivityIndicator size="small" color={COLOR_TOKENS.brand} />
                <Text className="mt-2 text-xs text-text-muted">{t("screens.loadingCategories")}</Text>
              </View>
            ) : taxonomyQuery.isError ? (
              <View className="py-3 items-center gap-2 rounded-xl bg-danger/5 p-3">
                <Text className="text-xs font-semibold text-danger">{t("screens.failedToLoadEquipmentCategories")}</Text>
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => void taxonomyQuery.refetch()}
                >
                  <Text className="text-xs font-medium text-navy-900">{t("common.retry")}</Text>
                </Button>
              </View>
            ) : (
              <>
                {/* Level 1: Subcategories */}
                <View className="gap-1">
                  <Text className="text-xs font-semibold text-navy-900">{t("proposal.commercialComposer.field.category")}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5 py-1">
                    {subcategories.map((sub) => (
                      <Pressable
                        key={sub.id || sub.slug}
                        onPress={() => {
                          setSelectedSubcategorySlug(sub.slug);
                          setSelectedServiceId("");
                          setSelectedVariantId("");
                        }}
                        className={`rounded-xl px-3 py-1.5 border ${
                          selectedSubcategorySlug === sub.slug
                            ? "border-navy-900 bg-navy-900"
                            : "border-line bg-surface active:bg-surface-hover"
                        }`}
                      >
                        <Text
                          className={`text-xs font-medium ${
                            selectedSubcategorySlug === sub.slug ? "text-white" : "text-text-secondary"
                          }`}
                        >
                          {sub.name}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>

                {/* Level 2: Services */}
                {services.length > 0 ? (
                  <View className="gap-1">
                    <Text className="text-xs font-semibold text-navy-900">{t("screens.toolType")}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5 py-1">
                      {services.map((svc) => (
                        <Pressable
                          key={svc.id}
                          onPress={() => {
                            setSelectedServiceId(svc.id);
                            setSelectedVariantId("");
                          }}
                          className={`rounded-xl px-3 py-1.5 border ${
                            selectedServiceId === svc.id
                              ? "border-brand bg-brand"
                              : "border-line bg-surface active:bg-surface-hover"
                          }`}
                        >
                          <Text
                            className={`text-xs font-medium ${
                              selectedServiceId === svc.id ? "text-white" : "text-text-secondary"
                            }`}
                          >
                            {svc.name}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}

                {/* Level 3: Variants */}
                {variants.length > 0 ? (
                  <View className="gap-1">
                    <Text className="text-xs font-semibold text-navy-900">{t("screens.equipmentVariant")}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5 py-1">
                      {variants.map((v) => (
                        <Pressable
                          key={v.id}
                          onPress={() => setSelectedVariantId(v.id)}
                          className={`rounded-xl px-3 py-1.5 border ${
                            selectedVariantId === v.id
                              ? "border-navy-900 bg-navy-900"
                              : "border-line bg-surface active:bg-surface-hover"
                          }`}
                        >
                          <Text
                            className={`text-xs font-medium ${
                              selectedVariantId === v.id ? "text-white" : "text-text-secondary"
                            }`}
                          >
                            {v.name}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
              </>
            )}
          </View>
        ) : null}

        {/* Title */}
        <View className="gap-1">
          <Text className="text-xs font-bold text-navy-900">{t("screens.adTitle")}</Text>
          <FluidTextInput
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            placeholder={t("screens.eGBoschGbh226")}
            placeholderTextColor={COLOR_TOKENS.placeholderText}
            value={title}
            onChangeText={setTitle}
            className="rounded-xl border border-line bg-surface p-3 text-xs text-navy-900"
          />
        </View>

        {/* Rates & Deposits */}
        <View className="flex-row gap-3">
          <View className="flex-1 gap-1">
            <Text className="text-xs font-bold text-navy-900">{t("screens.dailyRate")}</Text>
            <FluidTextInput
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              placeholder="e.g. 350"
              placeholderTextColor={COLOR_TOKENS.placeholderText}
              keyboardType="numeric"
              value={dailyRateRupees}
              onChangeText={setDailyRateRupees}
              className="rounded-xl border border-line bg-surface p-3 text-xs text-navy-900"
            />
          </View>

          <View className="flex-1 gap-1">
            <Text className="text-xs font-bold text-navy-900">{t("screens.deposit2")}</Text>
            <FluidTextInput
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              placeholder="e.g. 1500"
              placeholderTextColor={COLOR_TOKENS.placeholderText}
              keyboardType="numeric"
              value={depositRupees}
              onChangeText={(txt) => {
                setDepositRupees(txt);
                setDepositOverridden(true);
              }}
              className="rounded-xl border border-line bg-surface p-3 text-xs text-navy-900"
            />
          </View>
        </View>

        {/* Quantity Available */}
        <View className="flex-row items-center justify-between rounded-xl border border-line bg-surface p-3">
          <View className="flex-1 mr-2 min-w-0">
            <Text className="text-xs font-bold text-navy-900">{t("screens.quantityAvailable")}</Text>
            <Text className="text-xs text-text-muted">{t("screens.totalUnitsInStockReadyFor")}</Text>
          </View>
          <QuantityStepper
            hideLabel
            size="sm"
            label={t("proposal.screens.items.quantity")}
            decrementLabel={t("screens.decreaseQuantity")}
            incrementLabel={t("screens.increaseQuantity")}
            value={quantity}
            min={1}
            max={50}
            onChange={setQuantity}
          />
        </View>

        {/* Pickup Location & Map Pin */}
        <View className="gap-3 rounded-2xl border border-line bg-canvas p-3.5">
          <View className="gap-1">
            <View className="flex-row items-center justify-between gap-2">
              <Text className="min-w-0 flex-1 text-xs font-bold uppercase tracking-wider text-text-secondary">
                {t("screens.pickupAddressLocationPin")}
              </Text>
              {pin ? (
                <View className="flex-row items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5">
                  <Text className="text-xs font-bold text-emerald-800">{t("screens.pinned")}</Text>
                </View>
              ) : null}
            </View>
            <Text className="text-xs text-text-muted">
              {t("screens.whereTheCustomerWillPickUp")}
            </Text>
          </View>

          {/* Place Search */}
          <PlaceSearch
            onPick={(place) => placePin(place.latitude, place.longitude)}
            placeholder={t("screens.searchPickupAreaStreetOrLandmark")}
          />

          {/* Use My Location Button */}
          <Button
            variant="outline"
            size="sm"
            onPress={handleLocate}
            icon={<MapPin size={14} color={COLOR_TOKENS.text} />}
          >
            {pin ? "Move pin to current location" : "Use my current location"}
          </Button>

          {reverseGeocode.isPending ? (
            <View className="flex-row items-center gap-2 rounded-xl bg-surface-muted p-2.5">
              <ActivityIndicator size="small" color={COLOR_TOKENS.brand} />
              <Text className="text-xs text-text-secondary">{t("screens.findingAddressForPin")}</Text>
            </View>
          ) : null}

          {/* Confirmed Pin Banner */}
          {pin && formattedAddress ? (
            <View className="flex-row items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5">
              <MapPin size={15} color="#059669" />
              <View className="min-w-0 flex-1">
                <Text className="text-xs font-semibold text-emerald-900">{formattedAddress}</Text>
                <Text className="mt-0.5 text-xs text-emerald-700">
                  {t("screens.pinPlaced", { value: Number(pin.latitude).toFixed(4), value2: Number(pin.longitude).toFixed(4) })}</Text>
              </View>
            </View>
          ) : null}

          {/* Detailed Address Fields */}
          <View className="gap-2">
            <View className="gap-1">
              <Text className="text-xs font-semibold text-navy-900">{t("screens.shopBuildingStreetLine")}</Text>
              <FluidTextInput
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                placeholder={t("screens.eGShop12AmeerpetCommercial")}
                placeholderTextColor={COLOR_TOKENS.placeholderText}
                value={addressLine}
                onChangeText={setAddressLine}
                className="rounded-xl border border-line bg-surface p-2.5 text-xs text-navy-900"
              />
            </View>

            <View className="flex-row gap-2">
              <View className="flex-1 gap-1">
                <Text className="text-xs font-semibold text-navy-900">{t("screens.localityArea")}</Text>
                <FluidTextInput
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  placeholder={t("screens.eGAmeerpet")}
                  placeholderTextColor={COLOR_TOKENS.placeholderText}
                  value={area}
                  onChangeText={setArea}
                  className="rounded-xl border border-line bg-surface p-2.5 text-xs text-navy-900"
                />
              </View>
              <View className="flex-1 gap-1">
                <Text className="text-xs font-semibold text-navy-900">{t("apply.employer.field.city.label")}</Text>
                <FluidTextInput
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  placeholder={t("rentals.ads.cityPlaceholder")}
                  placeholderTextColor={COLOR_TOKENS.placeholderText}
                  value={city}
                  onChangeText={setCity}
                  className="rounded-xl border border-line bg-surface p-2.5 text-xs text-navy-900"
                />
              </View>
            </View>

            <View className="gap-1">
              <Text className="text-xs font-semibold text-navy-900">{t("rentals.ads.pincode")}</Text>
              <FluidTextInput
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                placeholder={t("screens.6DigitPincode")}
                placeholderTextColor={COLOR_TOKENS.placeholderText}
                value={pincode}
                onChangeText={(val) => setPincode(val.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                maxLength={6}
                className="rounded-xl border border-line bg-surface p-2.5 text-xs text-navy-900"
              />
            </View>
          </View>
        </View>

        {/* Dynamic Schema Fields from Variant (W-073: supports prop.examples and 'Other…' fallback) */}
        {schemaKeys.length > 0 ? (
          <View className="gap-2.5 rounded-2xl border border-line bg-canvas p-3.5">
            <Text className="text-xs font-bold uppercase tracking-wider text-text-secondary">
              {t("screens.technicalSpecifications")}{selectedVariant?.name || "Equipment"})
            </Text>

            {schemaKeys.map((key) => {
              const prop = schemaProps[key] ?? {};
              const label = key.replace(/_/g, " ");
              const isRequired = requiredSchemaKeys.has(key);
              const isBoolean = prop.type === "boolean";
              const list = Array.isArray(prop.enum)
                ? prop.enum.map(String)
                : Array.isArray(prop.examples)
                  ? prop.examples.map(String)
                  : null;
              const val = structuredFields[key] ?? "";

              if (list || isBoolean) {
                const options = isBoolean ? ["true", "false"] : list ?? [];
                const isCustom = val !== "" && !options.includes(val);
                const otherSelected = otherModeFields[key] || isCustom;

                return (
                  <View key={key} className="gap-1.5">
                    <Text className="text-xs font-bold capitalize text-navy-900">
                      {label} {isRequired ? "*" : ""}
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerClassName="gap-1.5 py-1"
                    >
                      {options.map((opt: string) => {
                        const isSelected = !otherSelected && val === opt;
                        return (
                          <Pressable
                            key={opt}
                            onPress={() => {
                              setOtherModeFields((prev) => ({ ...prev, [key]: false }));
                              setStructuredFields((prev) => ({ ...prev, [key]: opt }));
                            }}
                            className={`rounded-lg px-3 py-1.5 border ${
                              isSelected
                                ? "border-navy-900 bg-navy-900"
                                : "border-line bg-surface active:bg-surface-hover"
                            }`}
                          >
                            <Text
                              className={`text-xs font-medium ${
                                isSelected ? "text-white" : "text-text-secondary"
                              }`}
                            >
                              {isBoolean ? (opt === "true" ? "Yes" : "No") : opt}
                            </Text>
                          </Pressable>
                        );
                      })}
                      {!isBoolean ? (
                        <Pressable
                          onPress={() => {
                            setOtherModeFields((prev) => ({ ...prev, [key]: true }));
                            if (!isCustom) {
                              setStructuredFields((prev) => ({ ...prev, [key]: "" }));
                            }
                          }}
                          className={`rounded-lg px-3 py-1.5 border ${
                            otherSelected
                              ? "border-brand bg-brand"
                              : "border-line bg-surface active:bg-surface-hover"
                          }`}
                        >
                          <Text
                            className={`text-xs font-medium ${
                              otherSelected ? "text-white" : "text-text-secondary"
                            }`}
                          >
                            {t("rentals.field.other")}
                          </Text>
                        </Pressable>
                      ) : null}
                    </ScrollView>

                    {otherSelected ? (
                      <FluidTextInput
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                        placeholder={`Type ${label.toLowerCase()}`}
                        placeholderTextColor={COLOR_TOKENS.placeholderText}
                        value={val}
                        onChangeText={(txt) =>
                          setStructuredFields((prev) => ({ ...prev, [key]: txt }))
                        }
                        className="rounded-xl border border-brand/40 bg-surface p-2.5 text-xs text-navy-900"
                      />
                    ) : null}
                  </View>
                );
              }

              return (
                <View key={key} className="gap-1">
                  <Text className="text-xs font-bold capitalize text-navy-900">
                    {label} {isRequired ? "*" : ""}
                  </Text>
                  <FluidTextInput
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    value={val}
                    onChangeText={(txt) => setStructuredFields((prev) => ({ ...prev, [key]: txt }))}
                    placeholder={`Enter ${label.toLowerCase()}`}
                    placeholderTextColor={COLOR_TOKENS.placeholderText}
                    keyboardType={prop.type === "number" ? "numeric" : "default"}
                    className="rounded-xl border border-line bg-surface p-2.5 text-xs text-navy-900"
                  />
                </View>
              );
            })}
          </View>
        ) : null}

        {/* Photo Upload Gallery (W-076: handles delete on saved media) */}
        <View className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-bold text-navy-900">
              {t("screens.photos", { length: photos.length, MAXPHOTOS: MAX_PHOTOS })}</Text>
            {photos.length < MAX_PHOTOS ? (
              <Pressable
                onPress={pickPhotos}
                className="flex-row items-center gap-1 rounded-lg bg-surface-muted px-2.5 py-1"
              >
                <Camera size={13} color={COLOR_TOKENS.text} />
                <Text className="text-xs font-semibold text-navy-900">{t("screens.addPhotos")}</Text>
              </Pressable>
            ) : null}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 py-1">
            {photos.map((item, idx) => (
              <View
                key={item.localUri}
                className="relative h-20 w-20 overflow-hidden rounded-xl border border-line bg-canvas"
              >
                <Image source={{ uri: item.localUri }} className="h-full w-full" resizeMode="cover" />
                {idx === 0 ? (
                  <View className="absolute bottom-0 left-0 right-0 bg-navy-900/80 py-0.5">
                    <Text className="text-center text-xs font-bold text-white">{t("me.capability.insuranceForm.coverLabel")}</Text>
                  </View>
                ) : null}
                {item.uploading ? (
                  <View className="absolute inset-0 items-center justify-center bg-black/40">
                    <ActivityIndicator size="small" color={COLOR_TOKENS.textInverse} />
                  </View>
                ) : null}
                <Pressable
                  onPress={() => removePhoto(idx)}
                  className="absolute right-1 top-1 size-5 items-center justify-center rounded-full bg-black/60"
                >
                  <X size={10} color={COLOR_TOKENS.textInverse} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </View>

        {/* Description */}
        <View className="gap-1">
          <Text className="text-xs font-bold text-navy-900">{t("rentals.ads.description")}</Text>
          <FluidTextInput
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            value={description}
            onChangeText={setDescription}
            placeholder={t("screens.conditionAccessoriesIncludedPickupInstructions")}
            placeholderTextColor={COLOR_TOKENS.placeholderText}
            multiline
            numberOfLines={3}
            className="rounded-xl border border-line bg-surface p-3 text-xs text-navy-900"
          />
        </View>

        {/* Submit Button */}
        <Button
          variant="primary"
          disabled={mutation.isPending || deleteMutation.isPending || photos.some((p) => p.uploading)}
          onPress={handleSubmit}
          size="lg"
          className="mt-2 w-full"
        >
          {mutation.isPending ? "Saving Ad…" : editingAsset ? "Update Rental Ad" : "Save & Publish Ad"}
        </Button>

        {/* W-081: Delete Ad Button */}
        {editingAsset ? (
          <Button
            variant="outline"
            disabled={mutation.isPending || deleteMutation.isPending}
            onPress={handleDeleteListing}
            className="mt-1 w-full border-danger/30"
            icon={<Trash2 size={14} color={COLOR_TOKENS.danger} />}
          >
            <Text className="text-xs font-bold text-danger">
              {deleteMutation.isPending ? "Deleting…" : "Delete Equipment Listing"}
            </Text>
          </Button>
        ) : null}
      </ScrollView>
    </Dialog>
  );
}
