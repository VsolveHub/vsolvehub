import { COLOR_TOKENS, ListCardMedia } from "@vsolve/mobile-ui";
import { Image } from "expo-image";

import { useCatalogServiceIndex } from "@/features/catalog/client-queries";
import { isServiceCoverUrl, type CatalogServiceHint } from "@/features/catalog/service-cover";
import { ServiceIcon } from "@/features/catalog/icon-catalogue/service-icon-view";

/**
 * The service's cover photo, or its icon when it has none, in the kit's ListCardMedia box (which
 * shrinks on narrow phones and with large text).
 */
export function CatalogServiceThumb({
  hint,
  className = "",
}: {
  hint: CatalogServiceHint;
  className?: string;
}) {
  const catalog = useCatalogServiceIndex();
  const service = catalog.find(hint);
  const imageUrl = service?.cover?.url ?? "";
  const iconKey = service?.icon_key ?? "service";

  return (
    <ListCardMedia className={className}>
      {imageUrl !== "" ? (
        <Image
          source={{ uri: imageUrl }}
          style={{ width: "100%", height: "100%" }}
          contentFit={isServiceCoverUrl(imageUrl) ? "contain" : "cover"}
        />
      ) : (
        <ServiceIcon iconKey={iconKey} size={28} color={COLOR_TOKENS.text} strokeWidth={1.8} />
      )}
    </ListCardMedia>
  );
}
