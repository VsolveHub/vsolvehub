import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";

import { photoTypeOf, uploadToSignedUrl } from "@vsolve/mobile-core";
import type { PaperFile } from "@vsolve/query/vehicle-listing-api";

import { GALLERY_AS_JPEG } from "@/lib/gallery-photo";

/** A file chosen on the phone. */
export interface PickedFile {
  uri: string;
  name: string;
  type: string;
}

export type PickSource = "camera" | "library" | "file";

/** The phone said no to the camera or photos. */
export class PickPermissionError extends Error {}

/** Opens the camera, the photos or the files. Null when the person goes back without choosing. */
export async function pickFile(source: PickSource): Promise<PickedFile | null> {
  if (source === "file") {
    const result = await DocumentPicker.getDocumentAsync({
      type: ["application/pdf", "image/jpeg", "image/png"],
      copyToCacheDirectory: true,
    });
    const asset = result.canceled ? undefined : result.assets[0];
    return asset ? { uri: asset.uri, name: asset.name, type: asset.mimeType ?? "" } : null;
  }
  const permission =
    source === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new PickPermissionError();
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.85,
    ...GALLERY_AS_JPEG,
  };
  const result =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  return {
    uri: asset.uri,
    name: asset.fileName ?? "photo.jpg",
    type: (await photoTypeOf(asset.uri)) ?? asset.mimeType ?? "",
  };
}

/** A file on the phone, already measured, ready for the shared paper upload. */
export function phonePaperFile(
  file: PickedFile,
  measured: { sizeBytes: number; sha256: string },
): PaperFile {
  return {
    contentType: file.type,
    describe: () => Promise.resolve(measured),
    put: (url, onProgress) =>
      uploadToSignedUrl({
        uri: file.uri,
        contentType: file.type,
        url,
        onProgress: (fraction) => onProgress(Math.round(fraction * 100)),
      }),
  };
}
