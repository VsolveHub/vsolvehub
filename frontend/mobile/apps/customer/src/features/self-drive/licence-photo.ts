import { describeLocalFile, photoTypeOf, uploadToSignedUrl } from "@vsolve/mobile-core";
import type { PaperFile } from "@vsolve/query/vehicle-listing-api";
import * as ImagePicker from "expo-image-picker";

import { GALLERY_AS_JPEG } from "@/lib/gallery-photo";

export type PhotoSource = "camera" | "library";

export interface PickedPhoto {
  uri: string;
  type: string;
  size: number;
}

/** The phone said no to the camera or photos. */
export class PhotoPermissionError extends Error {}

/** Opens the camera or the photos. Null when the person goes back without choosing. */
export async function pickPhoto(source: PhotoSource): Promise<PickedPhoto | null> {
  const camera = source === "camera";
  const permission = camera
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new PhotoPermissionError();
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.85,
    ...GALLERY_AS_JPEG,
  };
  const result = camera
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const { sizeBytes } = await describeLocalFile(asset.uri);
  const type = (await photoTypeOf(asset.uri)) ?? asset.mimeType ?? "";
  return { uri: asset.uri, type, size: sizeBytes };
}

/** A photo on the phone, ready to send to private storage. */
export const phonePhoto = (photo: PickedPhoto): PaperFile => ({
  contentType: photo.type,
  describe: () => describeLocalFile(photo.uri),
  put: (url, onProgress) =>
    uploadToSignedUrl({
      uri: photo.uri,
      contentType: photo.type,
      url,
      onProgress: (fraction) => onProgress(Math.round(fraction * 100)),
    }),
});
