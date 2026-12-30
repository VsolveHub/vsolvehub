import { cn, FluidTextInput, MAX_FONT_SCALE, useT } from "@vsolve/mobile-ui";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Animated, TextInput, View } from "react-native";

/**
 * A job code the customer reads out at the door, as big digit boxes: the start code, the visit
 * arrival code and the project completion code all use this one entry.
 *
 * ## Why every box is a real input
 *
 * The first version drove the boxes from one hidden, zero-size input. On Android that input stayed
 * focused after the Back button closed the keyboard, so tapping the boxes called `focus()` on an
 * input that already had focus and the keyboard never came back; with the cursor hidden, a digit in
 * the middle could not be changed at all. Partners read that as "I can't edit the PIN" (owner
 * report, 2 December 2026). A visible input under every box reopens the keyboard on any tap, and a
 * tap on a box is a tap on that digit.
 *
 * ## Exactly `length` boxes
 *
 * `length` is the server's (`start_code_length`, `arrival_code_length`, `completion_code_length`).
 * The old boxes started at four and grew as digits were typed, while the customer was shown six.
 *
 * Typing moves right, Backspace on an empty box moves left, and the phone's SMS auto-fill or a
 * paste fills every box at once. The last digit calls `onComplete`, so a finished code needs no
 * extra button press. `error` shakes the boxes: a wrong code reads as wrong, not as a frozen screen.
 */
export function CodeBoxes({
  length,
  value,
  onChange,
  onComplete,
  error,
  disabled = false,
  autoFocus = true,
  label,
}: {
  /** What a screen reader calls the whole code: "Start code", "Arrival code". */
  readonly label?: string;
  readonly length: number;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onComplete?: (value: string) => void;
  readonly error: boolean;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
}) {
  const t = useT();
  const boxes = useRef<(ComponentRef<typeof TextInput> | null)[]>([]);
  const [shake] = useState(() => new Animated.Value(0));
  const digits = Array.from({ length }, (_, index) => value[index] ?? "");

  useEffect(() => {
    if (!error) return;
    Animated.sequence(
      [10, -10, 8, -8, 4, 0].map((toValue) => Animated.timing(shake, { toValue, duration: 55, useNativeDriver: true })),
    ).start();
    // A refused code is cleared by the caller; the next try starts at the first box.
    boxes.current[0]?.focus();
  }, [error, shake]);

  function focusBox(index: number) {
    boxes.current[Math.max(0, Math.min(length - 1, index))]?.focus();
  }

  function commit(next: readonly string[]) {
    const joined = next.join("").replace(/\D/g, "").slice(0, length);
    onChange(joined);
    if (joined.length === length) onComplete?.(joined);
  }

  function onBoxChange(index: number, raw: string) {
    if (raw === "") {
      const next = [...digits];
      next[index] = "";
      commit(next);
      return;
    }
    const incoming = typedText(digits[index] ?? "", raw).replace(/\D/g, "");
    if (incoming === "") return;
    // A whole code (auto-fill or paste) is the code itself, whichever box received it.
    const start = incoming.length >= length ? 0 : index;
    const next = [...digits];
    for (let offset = 0; offset < incoming.length && start + offset < length; offset += 1) {
      next[start + offset] = incoming[offset] ?? "";
    }
    commit(next);
    focusBox(start + incoming.length);
  }

  function onKeyPress(index: number, event: { readonly nativeEvent: { readonly key: string } }) {
    if (event.nativeEvent.key !== "Backspace" || digits[index] !== "" || index === 0) return;
    const next = [...digits];
    next[index - 1] = "";
    commit(next);
    focusBox(index - 1);
  }

  return (
    <View accessibilityLabel={label ?? t("work.visitJob.startCode")}>
      <Animated.View className="flex-row justify-center gap-2.5" style={{ transform: [{ translateX: shake }] }}>
        {digits.map((digit, index) => (
          <FluidTextInput
            // Position is the identity: box 2 is always box 2.
            key={index}
            ref={(node) => {
              boxes.current[index] = node;
            }}
            value={digit}
            onChangeText={(raw) => onBoxChange(index, raw)}
            onKeyPress={(event) => onKeyPress(index, event)}
            selectTextOnFocus
            keyboardType="number-pad"
            textContentType={index === 0 ? "oneTimeCode" : "none"}
            autoComplete={index === 0 ? "sms-otp" : "off"}
            autoFocus={autoFocus && index === 0}
            // Room for a whole auto-filled code in any box; `onBoxChange` spreads it out.
            maxLength={length}
            editable={!disabled}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityLabel={t("work.jobCode.digitLabel", { index: index + 1, count: length })}
            className={cn(
              "h-16 w-14 rounded-2xl border-2 text-center text-[2rem] font-extrabold text-text",
              error ? "border-danger-line bg-danger-surface" : digit ? "border-action-secondary bg-surface" : "border-line bg-surface-sunken",
              disabled && "opacity-60",
            )}
          />
        ))}
      </Animated.View>
    </View>
  );
}

/**
 * The new text in a box that already held a digit. `selectTextOnFocus` means typing normally
 * replaces the digit; when the cursor sat beside it instead, the box briefly holds both and only
 * the new one counts.
 */
export function typedText(previous: string, raw: string): string {
  if (previous !== "" && raw.length === 2) {
    const at = raw.indexOf(previous);
    return at === -1 ? raw : raw.slice(0, at) + raw.slice(at + 1);
  }
  return raw;
}

/** What to say under the boxes after a refused code, from the server's own count of tries left. */
export function wrongCodeMessage(t: ReturnType<typeof useT>, attemptsRemaining: number | null): string {
  if (attemptsRemaining === null) return t("work.jobCode.wrongNoCount");
  if (attemptsRemaining === 0) return t("work.jobCode.spent");
  if (attemptsRemaining === 1) return t("work.jobCode.wrongOne");
  return t("work.jobCode.wrong", { count: attemptsRemaining });
}
