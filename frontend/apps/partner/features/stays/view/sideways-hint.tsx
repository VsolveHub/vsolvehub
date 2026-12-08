"use client";

import { useT } from "@vsolve/ui";
import { Smartphone } from "lucide-react";
import { useEffect, useState } from "react";

/** Taller than wide by more than this counts as an upright photo. */
const UPRIGHT = 1.1;

/**
 * A tip, shown only once a host has added an upright photo: hold the phone sideways.
 *
 * Guests see stay photos in wide frames. An upright photo still shows whole there, but small,
 * with a blurred fill either side, and it shows less of the room. Telling hosts before they take
 * the rest of their photos costs one line and saves a reshoot.
 */
export function SidewaysHint({ urls }: { urls: readonly string[] }) {
  const t = useT();
  const [upright, setUpright] = useState<ReadonlySet<string>>(() => new Set());
  // One string, so a new array with the same photos does not measure them again.
  const key = urls.join("\n");

  useEffect(() => {
    let live = true;
    const images = (key ? key.split("\n") : []).map((url) => {
      const image = new Image();
      image.onload = () => {
        if (!live || image.naturalHeight <= image.naturalWidth * UPRIGHT) return;
        setUpright((current) => (current.has(url) ? current : new Set(current).add(url)));
      };
      image.src = url;
      return image;
    });
    return () => {
      live = false;
      for (const image of images) image.onload = null;
    };
  }, [key]);

  if (!urls.some((url) => upright.has(url))) return null;
  return (
    <p className="flex items-start gap-2 rounded-control border border-info-line bg-info-surface px-3 py-2 text-xs font-medium text-info-text">
      <Smartphone className="mt-0.5 size-4 shrink-0 rotate-90" aria-hidden />
      {t("stays.photos.sidewaysTip")}
    </p>
  );
}
