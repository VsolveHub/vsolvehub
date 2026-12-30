import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import type { ImagePickerAsset } from "expo-image-picker";

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export async function prepareNativeStayPhoto(asset: Pick<ImagePickerAsset, "uri">) {
  // The picker can report metadata for the original image instead of the exported copy.
  const file = new File(asset.uri);
  if (!file.exists || file.size <= 0) throw new Error("The selected photo could not be read. Select it again.");
  if (file.size > MAX_PHOTO_BYTES) throw new Error("Each photo must be 10 MB or smaller.");

  const handle = file.open();
  let head: Uint8Array;
  try {
    head = await handle.readBytes(12);
  } finally {
    handle.close();
  }

  const startsWith = (bytes: number[]) => bytes.every((byte, index) => head[index] === byte);
  let extension: "jpeg" | "png" | "webp";
  if (startsWith([0xff, 0xd8, 0xff])) {
    extension = "jpeg";
  } else if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    extension = "png";
  } else if (startsWith([0x52, 0x49, 0x46, 0x46]) && String.fromCharCode(...head.slice(8, 12)) === "WEBP") {
    extension = "webp";
  } else {
    throw new Error("Photo must be a JPEG, PNG, or WebP image.");
  }

  const type = `image/${extension}`;
  if (file.type === type) return { file };

  // Expo derives a File's multipart MIME type from its extension. If the picker
  // kept an old extension after compression, give a temporary copy the right one.
  const copy = new File(Paths.cache, `stay-photo-${randomUUID()}.${extension}`);
  try {
    await file.copy(copy);
    return { file: copy, temporary: copy };
  } catch (error) {
    discardTemporaryStayPhoto(copy);
    throw error;
  }
}

export function discardTemporaryStayPhoto(file: File) {
  try {
    if (file.exists) file.delete();
  } catch {
    // Cache cleanup must not hide the result of the upload.
  }
}
