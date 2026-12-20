"use client";

import { cn } from "@vsolve/ui";
import { Mic } from "lucide-react";

import type { VoiceError, VoiceInput, VoicePurpose } from "./use-voice-input";

/** The same labels and words as the phone app's mic (mobile/apps/customer/src/features/voice/). */
const LABELS: Record<VoicePurpose, { idle: string; listening: string; action: string }> = {
  search: { idle: "Search by voice", listening: "Stop voice search", action: "search by voice" },
  message: { idle: "Speak your message", listening: "Stop listening", action: "speak your message" },
};

function messageFor(error: VoiceError, purpose: VoicePurpose): string {
  switch (error) {
    case "blocked":
      return `The microphone is off for this site. Turn it on from the lock icon in the address bar to ${LABELS[purpose].action}.`;
    case "offline":
      return "Voice needs the internet. Check your connection and try again.";
    case "failed":
      return "We couldn't hear that. Tap the mic and try again.";
  }
}

/**
 * The microphone inside a search field or the assistant's message box. Renders nothing where the
 * browser cannot listen, so a customer never sees a button that does nothing. The field owns the
 * `useVoiceInput` state, so it can show the listening hint in its own placeholder and place
 * `VoiceMessage` where it fits.
 */
export function VoiceMicButton({ voice, className }: { voice: VoiceInput; className?: string }) {
  if (!voice.supported) return null;
  const label = LABELS[voice.purpose];
  const name = voice.listening ? label.listening : label.idle;
  return (
    <button
      type="button"
      onClick={voice.toggle}
      aria-label={name}
      aria-pressed={voice.listening}
      title={name}
      className={cn(
        "relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-full transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
        voice.listening ? "bg-[#EA580C] text-white" : "text-text-secondary hover:bg-black/5",
        className,
      )}
    >
      {/* A ring that keeps growing out of the mic while it listens; still for reduced motion. */}
      {voice.listening ? (
        <span aria-hidden className="absolute inset-0 rounded-full bg-[#EA580C]/50 motion-safe:animate-ping" />
      ) : null}
      <Mic className="relative size-[18px]" aria-hidden />
    </button>
  );
}

/**
 * Why voice stopped, with the way to fix it. Nothing while all is well. `below` floats under a
 * field without moving the page; `inline` takes its own line, for sidebars and the chat box.
 */
export function VoiceMessage({
  voice,
  placement = "below",
  className,
}: {
  voice: VoiceInput;
  placement?: "below" | "inline";
  className?: string;
}) {
  if (!voice.error) return null;
  return (
    <p
      role="status"
      className={cn(
        "text-xs font-medium text-red-700",
        placement === "below" ? "absolute top-full right-3 left-3 z-10 mt-1.5" : "mt-1.5",
        className,
      )}
    >
      {messageFor(voice.error, voice.purpose)}
    </p>
  );
}
