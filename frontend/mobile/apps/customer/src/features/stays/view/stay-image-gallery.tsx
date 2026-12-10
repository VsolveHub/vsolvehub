// Ported from frontend/apps/customer/features/stays/view/stay-image-gallery.tsx
import {
  COLOR_TOKENS,
  PALETTE,
  PhotoViewer,
  Text,
  WholePhoto,
  useSwipe,
} from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { ChevronLeft, ChevronRight, Expand } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";

import { resolveImageUrl } from "../../catalog/category-artwork";
import type { StayProperty } from "../model";
import { NoStayPhotos } from "./no-stay-photos";

type StayMedia = StayProperty["media"][number];

/** From this width the website shows arrows beside the photo (a mouse has no swipe). */
const ARROWS_FROM_WIDTH = 640;

function orderedMedia(media: StayMedia[]): (StayMedia & { url: string })[] {
  return [...media]
    .filter((item): item is StayMedia & { url: string } => Boolean(resolveImageUrl(item.url)))
    .map((item) => ({ ...item, url: resolveImageUrl(item.url) as string }))
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
}

/**
 * The photos at the top of a stay page, as on the website.
 *
 * Hosts take these on their phones, often upright, so the frame never crops them: the whole
 * photo sits over a blurred copy of itself. A swipe moves between photos; a tap opens one
 * full screen, where it can be pinched and zoomed. A stay with no photos says so.
 */
export function StayImageGallery({ media, title }: { media: StayMedia[]; title: string }) {
  const slides = orderedMedia(media);
  const [chosen, setChosen] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const { width } = useWindowDimensions();

  const count = slides.length;
  // Another look has its own photos: start again from the first when the set changes.
  const position = count === 0 ? 0 : Math.min(chosen, count - 1);
  const go = (delta: number) => {
    if (count < 2) return;
    setChosen((position + delta + count) % count);
  };
  const swipe = useSwipe({ onPrevious: () => go(-1), onNext: () => go(1) });

  const current = slides[position];
  const altFor = (item: StayMedia) => item.caption?.trim() || title;

  if (!current) {
    return (
      <View className="aspect-[4/3] w-full overflow-hidden rounded-2xl border border-line bg-surface-sunken sm:aspect-[16/10]">
        <NoStayPhotos title={title} />
      </View>
    );
  }

  const arrow =
    "absolute top-1/2 size-11 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface/90";

  return (
    <View className="flex-col gap-2">
      <View
        accessibilityRole="adjustable"
        accessibilityLabel={`${title} photos`}
        className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-line bg-surface-sunken sm:aspect-[16/10]"
        {...swipe.panHandlers}
      >
        <WholePhoto src={current.url} alt={altFor(current)} className="h-full w-full" />

        {/* The whole photo is the way in to the full-screen view. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open photo ${position + 1} of ${count} full screen`}
          onPress={() => setViewerOpen(true)}
          className="absolute inset-0"
        />

        {count > 1 && width >= ARROWS_FROM_WIDTH ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous photo"
              onPress={() => go(-1)}
              className={`${arrow} left-3`}
            >
              <ChevronLeft size={16} color={COLOR_TOKENS.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next photo"
              onPress={() => go(1)}
              className={`${arrow} right-3`}
            >
              <ChevronRight size={16} color={COLOR_TOKENS.text} />
            </Pressable>
          </>
        ) : null}

        <View
          pointerEvents="none"
          className="absolute bottom-3 right-3 flex-row items-center gap-1.5 rounded-full bg-navy-900/80 px-2.5 py-1"
        >
          <Expand size={14} color={PALETTE.warm[0]} />
          {count > 1 ? (
            <Text className="text-xs font-semibold text-white">
              {position + 1} / {count}
            </Text>
          ) : null}
        </View>
      </View>

      {count > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 py-1">
          {slides.map((item, idx) => (
            <Pressable
              key={item.id ?? idx}
              accessibilityRole="button"
              accessibilityLabel={`Show photo ${idx + 1}`}
              accessibilityState={{ selected: idx === position }}
              onPress={() => setChosen(idx)}
              className={`min-h-11 aspect-[16/10] w-20 shrink-0 overflow-hidden rounded-control border ${
                idx === position ? "border-action" : "border-line opacity-70"
              }`}
            >
              <Image
                source={{ uri: item.url }}
                accessible={false}
                contentFit="cover"
                style={{ width: "100%", height: "100%" }}
              />
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <PhotoViewer
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        photos={slides.map((item) => ({ url: item.url, alt: altFor(item) }))}
        index={position}
        onIndexChange={setChosen}
        title={title}
      />
    </View>
  );
}
