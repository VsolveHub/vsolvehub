import { PlaceSearch, getCurrentPosition } from "@vsolve/mobile-core";
import { Spinner } from "@vsolve/mobile-ui";
import { Bookmark, ChevronLeft, House, LocateFixed, Map as MapIcon, MapPin } from "lucide-react-native";
import { Fragment, useState, type ReactNode } from "react";
import { Linking, View } from "react-native";

import { useAddresses, useReverseGeocode } from "@/features/addresses/queries";
import {
  DEVICE_FAILURE_MESSAGE,
  LocationPicker,
  classifyDeviceError,
  type DeviceFailure,
} from "@/features/addresses/view/location-picker";
import { BottomSheet as Sheet } from "@/features/pickup-drop";

import { useSharedHome, useSignedIn } from "./api";
import { Arrow, Caption, LinkButton, Note, Row, Rule, Small } from "./kit";
import { townOf, type Place } from "./model";
import { choosePlace, useOutstation, type PlaceSlot } from "./store";

const TITLE: Record<PlaceSlot, string> = {
  from: "Where are you leaving from?",
  to: "Where are you going?",
  stop: "Add a stop",
};

const HERE = "Your location";

/** Rows with a hairline between them, on the sheet itself. */
function Divided({ children }: { children: ReactNode[] }) {
  return (
    <View className="gap-2">
      {children.filter(Boolean).map((child, at) => (
        <Fragment key={at}>
          {at > 0 ? <Rule /> : null}
          {child}
        </Fragment>
      ))}
    </View>
  );
}

/** The places on the routes Operations runs, each once: a start for people who don't type. */
function useTowns(): Place[] {
  const { data } = useSharedHome();
  const towns = new Map<string, Place>();
  for (const route of data?.popular_routes ?? []) {
    for (const end of [route.start, route.end]) {
      if (!towns.has(end.town)) {
        towns.set(end.town, {
          name: end.town,
          address: [end.meeting_point, end.town].filter(Boolean).join(", "),
          latitude: end.latitude,
          longitude: end.longitude,
        });
      }
    }
  }
  return [...towns.values()].slice(0, 6);
}

/** C2. A place for either end, or for a stop: a search, this phone, the map, or a saved place. */
export function PlaceSheet({ slot, onClose }: { slot: PlaceSlot | null; onClose: () => void }) {
  // Keeps its words while it slides away.
  const [shown, setShown] = useState<PlaceSlot>("from");
  if (slot && slot !== shown) setShown(slot);
  const current = useOutstation((state) => (shown === "from" ? state.from : shown === "to" ? state.to : null));
  const signedIn = useSignedIn();
  const addresses = useAddresses(slot !== null && signedIn);
  const { mutateAsync: nameOf } = useReverseGeocode();
  const towns = useTowns();
  const [onMap, setOnMap] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [locating, setLocating] = useState(false);
  const [failure, setFailure] = useState<DeviceFailure | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const close = () => {
    setOnMap(false);
    setRefusal(null);
    setFailure(null);
    onClose();
  };
  const choose = (place: Place) => {
    const problem = choosePlace(shown, place);
    if (problem) setRefusal(problem);
    else close();
  };

  const locatePhone = async () => {
    setFailure(null);
    setRefusal(null);
    setLocating(true);
    try {
      const { coords } = await getCurrentPosition({ prompt: true, maxAgeMs: 60_000, timeoutMs: 15_000 });
      const at = { latitude: coords.latitude, longitude: coords.longitude };
      // The trip needs only the point; its name can fail.
      const found = await nameOf({ latitude: at.latitude.toFixed(6), longitude: at.longitude.toFixed(6) }).catch(() => null);
      const name = [found?.locality, found?.city].filter(Boolean).join(", ") || HERE;
      choose({ ...at, name, address: found?.formatted_address || name });
    } catch (error) {
      setFailure(classifyDeviceError(error));
    } finally {
      setLocating(false);
    }
  };

  return (
    <Sheet
      open={slot !== null}
      onOpenChange={(next) => !next && close()}
      title={onMap ? "Set location on map" : TITLE[shown]}
      scrollEnabled={!dragging}
    >
      {onMap ? (
        <View className="gap-3 pb-3">
          <LinkButton label="Back to search" icon={ChevronLeft} onPress={() => setOnMap(false)} className="self-start px-0" />
          {refusal ? <Note tone="warning">{refusal}</Note> : null}
          <LocationPicker
            initial={current ? { latitude: String(current.latitude), longitude: String(current.longitude) } : null}
            onMapTouchingChange={setDragging}
            onConfirm={(found) => {
              const name =
                [found.locality, found.city].filter(Boolean).join(", ") || townOf(found.formatted_address) || "Pinned location";
              choose({
                latitude: Number(found.latitude),
                longitude: Number(found.longitude),
                name,
                address: found.formatted_address || name,
              });
            }}
          />
        </View>
      ) : (
        <View className="gap-4 pb-3">
          {refusal ? <Note tone="warning">{refusal}</Note> : null}
          <PlaceSearch
            placeholder="Search any city or place"
            onPick={(found) =>
              choose({
                name: townOf(found.label),
                address: found.label,
                latitude: Number(found.latitude),
                longitude: Number(found.longitude),
              })
            }
          />
          {failure ? (
            <View className="gap-1">
              <Note tone="warning" icon={MapPin}>
                {DEVICE_FAILURE_MESSAGE[failure]}
              </Note>
              <LinkButton
                label="Turn on location"
                icon={LocateFixed}
                className="self-start"
                onPress={() => void Linking.openSettings()}
              />
            </View>
          ) : null}
          <Divided>
            {[
              shown === "from" ? (
                <Row
                  key="here"
                  icon={LocateFixed}
                  title={locating ? "Finding your location…" : "Use current location"}
                  disabled={locating}
                  end={locating ? <Spinner size="sm" /> : <Arrow />}
                  onPress={() => void locatePhone()}
                />
              ) : null,
              <Row key="map" icon={MapIcon} title="Set location on map" end={<Arrow />} onPress={() => setOnMap(true)} />,
            ]}
          </Divided>
          {addresses.data?.length ? (
            <View className="gap-3">
              <Caption>Saved places</Caption>
              <Divided>{addresses.data.map((address) => {
                const area = [address.locality, address.city].filter(Boolean).join(", ");
                return (
                  <Row
                    key={address.id}
                    icon={/home/i.test(address.label) ? House : Bookmark}
                    title={address.label}
                    detail={area}
                    end={<Arrow />}
                    onPress={() =>
                      choose({
                        name: area || address.label,
                        address: area || address.label,
                        latitude: Number(address.latitude),
                        longitude: Number(address.longitude),
                      })
                    }
                  />
                );
              })}</Divided>
            </View>
          ) : null}
          {towns.length ? (
            <View className="gap-3">
              <Caption>Cities & meeting points</Caption>
              <Divided>
                {towns.map((town) => (
                  <Row key={town.name} icon={MapPin} title={town.name} detail={town.address} end={<Arrow />} onPress={() => choose(town)} />
                ))}
              </Divided>
            </View>
          ) : (
            <Small>Type a city, an area or a landmark.</Small>
          )}
        </View>
      )}
    </Sheet>
  );
}
