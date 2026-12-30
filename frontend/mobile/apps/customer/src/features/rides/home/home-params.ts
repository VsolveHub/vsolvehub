// What the Pick up & Drop home hands to the Where-to screen, as route parameters.
import type { WhereToProps } from "../screens/WhereToScreen";

export type HomeParams = Partial<
  Record<"focus" | "pickupLat" | "pickupLng" | "pickupLabel" | "pickupAt" | "vehicle" | "voice", string>
>;

/** The route's parameters as the Where-to screen's props; anything missing or broken is left out. */
export function whereToPropsFrom(params: HomeParams): Omit<WhereToProps, "kind" | "initialTab" | "embedded"> {
  const latitude = Number(params.pickupLat);
  const longitude = Number(params.pickupLng);
  const pickup =
    params.pickupLat && params.pickupLng && params.pickupLabel && Number.isFinite(latitude) && Number.isFinite(longitude)
      ? { latitude, longitude, label: params.pickupLabel }
      : null;
  const at = params.pickupAt ? new Date(params.pickupAt) : null;
  return {
    initialPickup: pickup,
    focus: params.focus === "pickup" ? "pickup" : params.focus === "drop" ? "drop" : undefined,
    initialPickupAt: at && !Number.isNaN(at.getTime()) ? at : null,
    vehicle: params.vehicle || undefined,
    startVoice: params.voice === "1",
  };
}
