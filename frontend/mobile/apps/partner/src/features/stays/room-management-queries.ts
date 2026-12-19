// Ported from frontend/apps/partner/features/stays/queries.ts
import { request, type Schemas } from "@vsolve/api-client";
import { getApiClient } from "@vsolve/mobile-core";
import type { QueryClient } from "@tanstack/react-query";
import { Platform } from "react-native";
import type { ImagePickerAsset } from "expo-image-picker";
import { discardTemporaryStayPhoto, prepareNativeStayPhoto } from "./stay-photo-file";

export type StayProperty = Schemas["PartnerProperty"];
export type StayUnit = Schemas["PartnerUnit"];
export type StayRoom = Schemas["Room"];
export const roomsKey = ["partner-stays", "properties"] as const;
export const roomsPath = (id: string) => `/stays/properties/${id}/rooms`;

export async function refreshRooms(client: QueryClient) {
  await Promise.all([
    client.invalidateQueries({ queryKey: ["partner-stays"] }),
    client.invalidateQueries({ queryKey: ["partner-stay-properties"] }),
    client.invalidateQueries({ queryKey: ["partner-stay-summary"] }),
  ]);
}
export async function fetchRoomProperties(): Promise<StayProperty[]> {
  return request(() => getApiClient().GET<StayProperty[]>("/api/v1/partner/stays/properties"));
}
export async function createRoomConfiguration(id: string, input: Schemas["CreateUnitRequest"]): Promise<StayUnit> {
  return request(() => getApiClient().POST<StayUnit>("/api/v1/partner/stays/properties/{property_id}/units", { params: { path: { property_id: id } }, body: input }));
}
export async function updateRoomConfiguration(id: string, input: Schemas["PatchedUpdateUnitRequest"]): Promise<StayUnit> {
  return request(() => getApiClient().PATCH<StayUnit>("/api/v1/partner/stays/units/{unit_id}", { params: { path: { unit_id: id } }, body: input }));
}
/** One setup page's answers; the server keeps what is not sent. */
export async function updateSetupProperty(id: string, input: Schemas["PatchedUpdatePropertyRequest"] & { custom_amenities?: string[] }): Promise<StayProperty> {
  return request(() => getApiClient().PATCH<StayProperty>("/api/v1/partner/stays/properties/{property_id}", { params: { path: { property_id: id } }, body: input }));
}
export async function setRoomFloors(id: string, floors: string[]): Promise<StayProperty> {
  return request(() => getApiClient().PUT<StayProperty>("/api/v1/partner/stays/properties/{property_id}/floors", { params: { path: { property_id: id } }, body: { floors } }));
}
/** Several numbered rooms on one floor of one room type, all or none (proposal 0032). */
export async function addConfigurationRooms(id: string, input: { floor: string; numbers: string[]; look_id?: string }): Promise<StayRoom[]> {
  return request(() => getApiClient().POST<StayRoom[]>("/api/v1/partner/stays/units/{unit_id}/rooms/bulk", { params: { path: { unit_id: id } }, body: { floor: input.floor, numbers: input.numbers, available: true, ...(input.look_id ? { look_id: input.look_id } : {}) } }));
}
export async function editConfigurationRoom(id: string, input: Schemas["PatchedUpdateRoomRequest"]): Promise<StayRoom> {
  return request(() => getApiClient().PATCH<StayRoom>("/api/v1/partner/stays/rooms/{room_id}", { params: { path: { room_id: id } }, body: input }));
}
export async function uploadConfigurationPhoto(asset: ImagePickerAsset): Promise<Schemas["StayPhotoUpload"]> {
  const form = new FormData();
  const send = () => request(() => getApiClient().POST<Schemas["StayPhotoUpload"]>("/api/v1/partner/stays/photos", { body: form, bodySerializer: () => form }));
  if (Platform.OS === "web") {
    // This fetch reads the local picker blob, never the API or an authenticated URL.
    const file = asset.file ?? await fetch(asset.uri).then(response => response.blob());
    if (!file) throw new Error("The selected photo could not be read. Select it again.");
    form.append("file", file, asset.fileName || "room.jpg");
    return send();
  }

  const { file, temporary } = await prepareNativeStayPhoto(asset);
  try {
    // Expo fetch serializes a File through bytes(). URI-only objects cannot be encoded.
    form.append("file", file);
    return await send();
  } finally {
    if (temporary) discardTemporaryStayPhoto(temporary);
  }
}

/** The beds inside each room, for the "2 beds" line (same endpoint as the website). */
export async function fetchStaySpaces(propertyId: string) {
  const data = await request(() =>
    getApiClient().GET("/api/v1/stays/properties/{property_id}/spaces", {
      params: { path: { property_id: propertyId } },
    }),
  );
  return Array.isArray(data) ? data : [];
}
