import type { ImagePickerOptions, UIImagePickerPreferredAssetRepresentationMode } from "expo-image-picker";

/**
 * Spread into every `launchImageLibraryAsync` call. Without it an iPhone hands over the original
 * HEIC photo, whatever `quality` says, and the server only takes JPEG, PNG or WebP.
 */
export const GALLERY_AS_JPEG: Pick<ImagePickerOptions, "preferredAssetRepresentationMode"> = {
  preferredAssetRepresentationMode:
    "compatible" as UIImagePickerPreferredAssetRepresentationMode.Compatible,
};
