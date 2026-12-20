// The microphone inside a search box or the assistant's message box, and the line under the box
// that says why it stopped. Same look and words as the website's
// (frontend/apps/customer/features/voice/voice-mic-button.tsx).
import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { Mic } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Linking, Platform, Pressable, View } from "react-native";

import type { VoiceError, VoiceInput, VoicePurpose } from "./use-voice-input";

const LABELS: Record<VoicePurpose, { idle: string; listening: string; action: string }> = {
  search: { idle: "Search by voice", listening: "Stop voice search", action: "search by voice" },
  message: { idle: "Speak your message", listening: "Stop listening", action: "speak your message" },
};

const SIZES = {
  lg: { box: 44, icon: 20 },
  md: { box: 36, icon: 18 },
  sm: { box: 32, icon: 16 },
} as const;

export function VoiceMicButton({
  voice,
  size = "md",
  className,
}: {
  voice: VoiceInput;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const { box, icon } = SIZES[size];
  const label = LABELS[voice.purpose];
  return (
    <Pressable
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={voice.listening ? label.listening : label.idle}
      accessibilityState={{ selected: voice.listening }}
      onPress={voice.toggle}
      style={{ width: box, height: box }}
      className={cn(
        "items-center justify-center rounded-full",
        voice.listening ? "bg-action" : "active:bg-surface-sunken",
        className,
      )}
    >
      {voice.listening ? <ListeningRing size={box} /> : null}
      <Mic size={icon} color={voice.listening ? COLOR_TOKENS.actionText : COLOR_TOKENS.textMuted} strokeWidth={2} />
    </Pressable>
  );
}

/**
 * A soft ring that keeps growing out of the mic while it listens, so it is plain the phone is
 * listening. Left out where the phone asks for less motion: the filled mic still says it.
 */
function ListeningRing({ size }: { size: number }) {
  const [progress] = useState(() => new Animated.Value(0));
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 1200,
        easing: Easing.out(Easing.quad),
        useNativeDriver: Platform.OS !== "web",
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      progress.setValue(0);
    };
  }, [progress, reduceMotion]);

  if (reduceMotion) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: COLOR_TOKENS.action,
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
        transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
      }}
    />
  );
}

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (alive) setReduce(value);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      alive = false;
      subscription?.remove();
    };
  }, []);
  return reduce;
}

function messageFor(error: VoiceError, voice: VoiceInput): string {
  const action = LABELS[voice.purpose].action;
  switch (error) {
    case "denied":
      return `Allow the microphone to ${action}. Tap the mic to try again.`;
    case "blocked":
      return Platform.OS === "web"
        ? `The microphone is off for this site. Turn it on in your browser's site settings to ${action}.`
        : `The microphone is off for V Solve Hub. Turn it on in Settings to ${action}.`;
    case "offline":
      return "Voice needs the internet. Check your connection and try again.";
    case "failed":
      return "We couldn't hear that. Tap the mic and try again.";
    case "unavailable":
      return voice.hasKeyboardFallback
        ? "Tap the mic on your keyboard to speak."
        : "Voice isn't available on this phone. Please type instead.";
  }
}

/** Why the mic stopped, in a line under the box, with the way to fix it. Nothing while all is well. */
export function VoiceMessage({ voice, className }: { voice: VoiceInput; className?: string }) {
  if (!voice.error) return null;
  const info = voice.error === "unavailable";
  const settings = voice.error === "blocked" && Platform.OS !== "web";
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole={info ? "text" : "alert"}
      className={cn("mt-1.5 flex-row flex-wrap items-center gap-x-2 gap-y-1", className)}
    >
      <Text className={cn("text-xs font-medium", info ? "text-text-secondary" : "text-danger-text")}>
        {messageFor(voice.error, voice)}
      </Text>
      {settings ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => void Linking.openSettings()}
          className="min-h-6 justify-center"
        >
          <Text className="text-xs font-bold text-action-strong underline">Open settings</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
