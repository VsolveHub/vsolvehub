/** What a photo's first bytes say it is. Pickers can report the original's type, not the copy's. */
export function imageTypeOf(bytes: Uint8Array): "jpeg" | "png" | "webp" {
  const startsWith = (...signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte);
  if (startsWith(0xff, 0xd8, 0xff)) return "jpeg";
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (startsWith(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") {
    return "webp";
  }
  throw new Error("Photo must be a JPEG, PNG, or WebP image.");
}
