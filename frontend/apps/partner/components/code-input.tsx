"use client";

import { cn, useT } from "@vsolve/ui";
import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";

/**
 * The one entry for a job code the customer reads out at the door: the start code, the visit
 * arrival code and the project completion code.
 *
 * Exactly `length` boxes, and `length` comes from the server (`start_code_length`,
 * `arrival_code_length`, `completion_code_length`), never from this file. Before this the three
 * screens each guessed: one plain box that accepted a single digit, one fixed at six, one at "four
 * or more", while the customer was shown six.
 *
 * Every box is a real input, so any digit can be tapped and changed; typing moves right, Backspace
 * on an empty box moves left, arrows move, and a paste or the phone's code auto-fill fills every
 * box at once. The last digit calls `onComplete`, so the Partner never needs a separate button
 * press for a code that is plainly finished.
 */
export function CodeInput({
  length,
  value,
  onChange,
  onComplete,
  invalid = false,
  disabled = false,
  autoFocus = false,
  label,
  describedBy,
}: {
  readonly length: number;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onComplete?: (value: string) => void;
  readonly invalid?: boolean;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
  /** The group's accessible name, e.g. "Start code". */
  readonly label: string;
  readonly describedBy?: string;
}) {
  const t = useT();
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, index) => value[index] ?? "");

  useEffect(() => {
    if (autoFocus) boxes.current[0]?.focus();
  }, [autoFocus]);

  function focusBox(index: number) {
    const box = boxes.current[Math.max(0, Math.min(length - 1, index))];
    box?.focus();
    box?.select();
  }

  function commit(next: string[]) {
    const joined = next.join("").replace(/\D/g, "").slice(0, length);
    onChange(joined);
    if (joined.length === length) onComplete?.(joined);
  }

  /** Writes `typed` from box `index` onwards: one digit, or a whole pasted / auto-filled code. */
  function fillFrom(index: number, typed: string) {
    const incoming = typed.replace(/\D/g, "");
    if (incoming === "") return;
    // A full-length paste is the code itself, wherever the cursor was.
    const start = incoming.length >= length ? 0 : index;
    const next = [...digits];
    for (let offset = 0; offset < incoming.length && start + offset < length; offset += 1) {
      next[start + offset] = incoming[offset] ?? "";
    }
    commit(next);
    focusBox(Math.min(length - 1, start + incoming.length));
  }

  function onBoxChange(index: number, raw: string) {
    // Android keyboards delete through `change`, not a Backspace `keydown`.
    if (raw === "") {
      const next = [...digits];
      next[index] = "";
      commit(next);
      return;
    }
    fillFrom(index, typedText(digits[index] ?? "", raw));
  }

  function onKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace") {
      event.preventDefault();
      const next = [...digits];
      if (next[index]) {
        next[index] = "";
        commit(next);
      } else if (index > 0) {
        next[index - 1] = "";
        commit(next);
        focusBox(index - 1);
      }
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusBox(index - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      focusBox(index + 1);
    }
  }

  function onPaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    fillFrom(index, event.clipboardData.getData("text"));
  }

  return (
    <div role="group" aria-label={label} aria-describedby={describedBy} className="flex justify-center gap-2.5">
      {digits.map((digit, index) => (
        <input
          // Position is the identity: box 2 is always box 2.
          key={index}
          ref={(node) => {
            boxes.current[index] = node;
          }}
          value={digit}
          onChange={(event) => onBoxChange(index, event.target.value)}
          onKeyDown={(event) => onKeyDown(index, event)}
          onPaste={(event) => onPaste(index, event)}
          onFocus={(event) => event.target.select()}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={length}
          disabled={disabled}
          aria-label={t("work.jobCode.digitLabel", { index: index + 1, count: length })}
          aria-invalid={invalid || undefined}
          className={cn(
            "h-16 w-14 rounded-[16px] border-2 bg-surface text-center text-[2rem] font-extrabold tabular-nums text-text caret-action",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
            "disabled:opacity-60",
            invalid ? "border-danger-line bg-danger-surface" : digit ? "border-line-strong" : "border-line",
          )}
        />
      ))}
    </div>
  );
}

/**
 * The new text in a box that already held a digit. The box selects itself on focus, so typing
 * normally replaces the digit; when the cursor sat beside it instead, the box briefly holds both,
 * and only the new one counts.
 */
export function typedText(previous: string, raw: string): string {
  if (previous !== "" && raw.length === 2) {
    const at = raw.indexOf(previous);
    return at === -1 ? raw : raw.slice(0, at) + raw.slice(at + 1);
  }
  return raw;
}

/**
 * What to say under the boxes after a refused code, from the server's own count.
 *
 * `null` tries left (an older server, or a network failure) says only that it did not work.
 */
export function wrongCodeMessage(
  t: ReturnType<typeof useT>,
  attemptsRemaining: number | null,
): string {
  if (attemptsRemaining === null) return t("work.jobCode.wrongNoCount");
  if (attemptsRemaining === 0) return t("work.jobCode.spent");
  if (attemptsRemaining === 1) return t("work.jobCode.wrongOne");
  return t("work.jobCode.wrong", { count: attemptsRemaining });
}
