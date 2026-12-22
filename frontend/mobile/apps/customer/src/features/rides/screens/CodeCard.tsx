import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { Share2, ShieldCheck } from "lucide-react-native";
import { Pressable, Share, View } from "react-native";

/** The one code the rider needs now, as the server sent it, with what to do with it. */
export interface CodeItem {
  /** "start" for a ride, "pickup" or "pin" for a parcel: the delivery PIN's panel is blue. */
  key: string;
  title: string;
  /** What to do with the code, under its digits. */
  hint: string;
  code: string;
  /** What Share sends. Without it there is no Share button (a ride's start code is said aloud). */
  shareText?: string;
}

/**
 * The preview's handover card: a shield and the code's name, Share at the top right where the
 * code goes to someone else, the digits in separate boxes (read out as one label), and what to do
 * with it. One code at a time: the pickup or start code in the warm panel, the delivery PIN in the
 * blue one. Shown only in the rider's app: the server never sends these codes to the captain (D10).
 */
export function CodeCard({ code }: { code: CodeItem | null }) {
  if (code === null) return null;
  const delivery = code.key === "pin";
  const shareText = code.shareText;
  const digits = code.code.split("");
  return (
    <View
      className={cn(
        "rounded-2xl border px-4 pb-3.5 pt-3",
        delivery ? "border-info-line bg-info-surface" : "border-action-line bg-action-surface",
      )}
    >
      <View className="flex-row items-center justify-between gap-2.5">
        <View className="flex-1 flex-row items-center gap-1.5">
          <ShieldCheck size={16} color={delivery ? COLOR_TOKENS.textLink : COLOR_TOKENS.actionStrong} />
          <Text className="flex-1 text-base font-bold text-text">{code.title}</Text>
        </View>
        {shareText ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Share ${code.title}`}
            onPress={() => void Share.share({ message: shareText }).catch(() => undefined)}
            hitSlop={{ top: 4, bottom: 4 }}
            className="min-h-9 flex-row items-center justify-center gap-1.5 rounded-full bg-surface px-3 active:opacity-70"
          >
            <Share2 size={15} color={COLOR_TOKENS.textLink} />
            <Text className="text-xs font-bold text-text-link">Share</Text>
          </Pressable>
        ) : null}
      </View>
      {/* On the narrowest phone at the largest text the boxes wrap rather than run off the card. */}
      <View accessible accessibilityLabel={`${code.title} ${digits.join(" ")}`} className="my-2 flex-row flex-wrap gap-2">
        {digits.map((digit, index) => (
          <View
            key={`${index}-${digit}`}
            className="min-h-10 min-w-9 items-center justify-center rounded-xl bg-surface px-1 shadow-sm"
          >
            <Text className="text-xl font-extrabold text-text">{digit}</Text>
          </View>
        ))}
      </View>
      <Text className="text-xs text-text-secondary">{code.hint}</Text>
    </View>
  );
}
