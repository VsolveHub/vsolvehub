import { COLOR_TOKENS, Text, cn, useMaxFontScale } from "@vsolve/mobile-ui";
import { Share2 } from "lucide-react-native";
import { Pressable, Share, View, useWindowDimensions } from "react-native";

/** One code the rider hands on, as the server sent it, with who it is for. */
export interface CodeItem {
  /** "start" for a ride, "pickup" or "pin" for a parcel: a stable key, and the panel's colour. */
  key: string;
  title: string;
  /** Who it is for, or what to do with it. */
  forWhom: string;
  code: string;
  /** What Share sends. Without it there is no Share button (a ride's start code is said aloud). */
  shareText?: string;
}

/** The preview's breakpoint: below it, two codes sit one above the other. */
const SIDE_BY_SIDE_MIN_WIDTH = 350;

/**
 * Whether two codes fit side by side, as in the preview: on a phone at least 350 points wide at
 * the text size in use. Large text (up to the app's cap) counts as a narrower phone, so the digits
 * are never squeezed.
 */
export function codesSideBySide(count: number, width: number, fontScale: number, maxFontScale: number): boolean {
  return count > 1 && width / Math.min(fontScale, maxFontScale) >= SIDE_BY_SIDE_MIN_WIDTH;
}

/**
 * The preview's code cards: each code in its own tinted panel (the pickup or start code warm, the
 * delivery PIN blue), its digits in separate boxes, who it is for under them, and Share where the
 * code goes to someone else. The digits are read out as one label. Shown only in the rider's app:
 * the server never sends these codes to the captain (D10).
 */
export function CodesCard({ codes }: { codes: readonly CodeItem[] }) {
  const { width, fontScale } = useWindowDimensions();
  const maxFontScale = useMaxFontScale();
  if (codes.length === 0) return null;
  const sideBySide = codesSideBySide(codes.length, width, fontScale, maxFontScale);
  return (
    <View className={sideBySide ? "flex-row gap-2" : "gap-2"}>
      {codes.map((item) => (
        <CodePanel key={item.key} item={item} stacked={sideBySide} />
      ))}
    </View>
  );
}

function CodePanel({ item, stacked }: { item: CodeItem; stacked: boolean }) {
  const shareText = item.shareText;
  const digits = item.code.split("");
  return (
    <View
      className={cn(
        "rounded-2xl",
        item.key === "pin" ? "bg-info-surface" : "bg-action-surface",
        stacked ? "flex-1 gap-2 p-2.5" : "flex-row items-center gap-3 px-3.5 py-3",
      )}
    >
      <View className={stacked ? undefined : "flex-1"}>
        <Text className="text-sm font-bold text-text">{item.title}</Text>
        {/* On the narrowest phone at the largest text the boxes wrap rather than run under Share. */}
        <View
          accessible
          accessibilityLabel={`${item.title} ${digits.join(" ")}`}
          className="my-1.5 flex-row flex-wrap gap-1.5"
        >
          {digits.map((digit, index) => (
            <View
              key={`${index}-${digit}`}
              className={cn(
                "min-h-9 items-center justify-center rounded-lg bg-surface px-1 shadow-sm",
                stacked ? "min-w-0 flex-1" : "min-w-8",
              )}
            >
              <Text className="text-xl font-extrabold text-text">{digit}</Text>
            </View>
          ))}
        </View>
        <Text className="text-xs text-text-muted">{item.forWhom}</Text>
      </View>
      {shareText ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Share ${item.title}`}
          onPress={() => void Share.share({ message: shareText }).catch(() => undefined)}
          className="min-h-touch flex-row items-center justify-center gap-1.5 rounded-full bg-surface px-3.5 active:opacity-70"
        >
          <Share2 size={16} color={COLOR_TOKENS.text} />
          <Text className="text-sm font-bold text-text">Share</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
