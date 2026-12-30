import { PALETTE, Text } from "@vsolve/mobile-ui";
import { Share2, ShieldCheck } from "lucide-react-native";
import { Pressable, Share } from "react-native";

import { CodePanel } from "@/features/pickup-drop";

/** The one code the rider needs now, as the server sent it, with what to do with it. */
export interface CodeItem {
  /** "start" for a ride, "pickup" or "pin" for a parcel: the delivery PIN's bar is blue. */
  key: string;
  title: string;
  /** What to do with the code, under its name. */
  hint: string;
  code: string;
  /** What Share sends. Without it there is no Share button (a ride's start code is said aloud). */
  shareText?: string;
}

/**
 * The code bar (DECISIONS.md V27): a navy bar with a shield, the code's name and what to do with
 * it, and the digits large on the right, read out as one label. A parcel's code has Share under
 * it. One code at a time: the start or pickup code in navy, the delivery PIN in blue. Shown only in
 * the rider's app: the server never sends these codes to the captain (D10).
 */
export function CodeCard({ code }: { code: CodeItem | null }) {
  if (code === null) return null;
  const delivery = code.key === "pin";
  const shareText = code.shareText;
  return (
    <CodePanel
      title={code.title}
      code={code.code}
      detail={code.hint}
      delivery={delivery}
      icon={<ShieldCheck size={22} color={delivery ? PALETTE.navy[100] : PALETTE.signal[300]} />}
    >
      {shareText ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Share ${code.title}`}
          onPress={() => void Share.share({ message: shareText }).catch(() => undefined)}
          className="mt-3 min-h-touch min-w-touch flex-row items-center justify-center gap-1.5 rounded-xl bg-white/15 px-3 active:opacity-70"
        >
          <Share2 size={16} color={PALETTE.warm[0]} />
          <Text className="shrink text-center text-sm font-bold text-text-inverse">{`Share ${code.title}`}</Text>
        </Pressable>
      ) : null}
    </CodePanel>
  );
}
