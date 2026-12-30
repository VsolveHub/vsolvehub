// Ported from frontend/apps/customer/features/self-drive/place-sheet.tsx
import { PlaceSearch, getCurrentPosition, useAuthStore } from "@vsolve/mobile-core";
import { COLOR_TOKENS, Spinner } from "@vsolve/mobile-ui";
import { shortPlace, type SearchPlace } from "@vsolve/query/self-drive";
import { Bookmark, ChevronLeft, ChevronRight, LocateFixed, Map as MapIcon } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { useAddresses, useReverseGeocode } from "@/features/addresses/queries";
import {
  DEVICE_FAILURE_MESSAGE,
  LocationPicker,
  classifyDeviceError,
  type DeviceFailure,
} from "@/features/addresses/view/location-picker";
import { BottomSheet as Sheet } from "@/features/pickup-drop";

import { Heading, LinkButton, Note, Row } from "./kit";

const HERE = "Your location";

/** C11. Where to look for vehicles: a search, this phone, the map, or a saved address. */
export function PlaceSheet({
  open,
  place,
  onClose,
  onChoose,
}: {
  open: boolean;
  place: SearchPlace | null;
  onClose: () => void;
  onChoose: (place: SearchPlace) => void;
}) {
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const addresses = useAddresses(open && signedIn);
  const { mutateAsync: nameOf } = useReverseGeocode();
  const [onMap, setOnMap] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [locating, setLocating] = useState(false);
  const [failure, setFailure] = useState<DeviceFailure | null>(null);

  const locatePhone = async () => {
    setFailure(null);
    setLocating(true);
    try {
      const { coords } = await getCurrentPosition({ prompt: true, maxAgeMs: 60_000, timeoutMs: 15_000 });
      const point = { latitude: coords.latitude, longitude: coords.longitude };
      // The search needs only the point; its name can fail.
      const found = await nameOf({
        latitude: point.latitude.toFixed(6),
        longitude: point.longitude.toFixed(6),
      }).catch(() => null);
      onChoose({ ...point, name: [found?.locality, found?.city].filter(Boolean).join(", ") || HERE });
    } catch (error) {
      setFailure(classifyDeviceError(error));
    } finally {
      setLocating(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={onMap ? "Set on map" : "Choose location"}
      scrollEnabled={!dragging}
    >
      {onMap ? (
        <View className="gap-3 pb-3">
          <LinkButton label="Back to search" icon={ChevronLeft} onPress={() => setOnMap(false)} className="self-start px-0" />
          <LocationPicker
            initial={place ? { latitude: String(place.latitude), longitude: String(place.longitude) } : null}
            onMapTouchingChange={setDragging}
            onConfirm={(found) =>
              onChoose({
                latitude: Number(found.latitude),
                longitude: Number(found.longitude),
                name:
                  [found.locality, found.city].filter(Boolean).join(", ") ||
                  shortPlace(found.formatted_address) ||
                  "Pinned location",
              })
            }
          />
        </View>
      ) : (
        <View className="gap-4 pb-3">
          <PlaceSearch
            placeholder="Search area or landmark"
            onPick={(found) =>
              onChoose({
                name: shortPlace(found.label),
                latitude: Number(found.latitude),
                longitude: Number(found.longitude),
              })
            }
          />
          {failure ? <Note tone="warning">{DEVICE_FAILURE_MESSAGE[failure]}</Note> : null}
          <Row
            icon={LocateFixed}
            title={locating ? "Finding your location…" : "Use current location"}
            disabled={locating}
            end={locating ? <Spinner size="sm" /> : null}
            onPress={() => void locatePhone()}
          />
          <Row
            icon={MapIcon}
            title="Set on map"
            end={<ChevronRight size={20} color={COLOR_TOKENS.textLink} />}
            onPress={() => setOnMap(true)}
          />
          {addresses.data?.length ? (
            <View className="gap-3">
              <Heading>Saved places</Heading>
              {addresses.data.map((address) => (
                <Row
                  key={address.id}
                  icon={Bookmark}
                  title={address.label}
                  detail={[address.locality, address.city].filter(Boolean).join(", ")}
                  onPress={() =>
                    onChoose({
                      name: [address.locality, address.city].filter(Boolean).join(", ") || address.label,
                      latitude: Number(address.latitude),
                      longitude: Number(address.longitude),
                    })
                  }
                />
              ))}
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}
