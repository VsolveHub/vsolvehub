"use client";

import { cn } from "@vsolve/ui";
import { Mic } from "lucide-react";

import type { VoiceSearch, VoiceSearchError } from "../use-voice-search";

/** The same words as the phone app's voice search. */
const MESSAGES: Record<VoiceSearchError, string> = {
  blocked: "Allow microphone access to search by voice.",
  failed: "We couldn't hear that. Please try again.",
};

/**
 * The microphone inside a search field. Renders nothing where the browser cannot listen, so a
 * customer never sees a button that does nothing. The field owns the `useVoiceSearch` state, so it
 * can show "Listening..." in its own placeholder and place `VoiceSearchMessage` under itself.
 */
export function VoiceSearchButton({ voice, className }: { voice: VoiceSearch; className?: string }) {
  if (!voice.supported) return null;
  return (
    <button
      type="button"
      onClick={voice.toggle}
      aria-label={voice.listening ? "Stop voice search" : "Search by voice"}
      aria-pressed={voice.listening}
      title={voice.listening ? "Stop voice search" : "Search by voice"}
      className={cn(
        "grid size-9 cursor-pointer place-items-center rounded-full transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
        voice.listening
          ? "animate-pulse bg-[#EA580C] text-white"
          : "text-text-secondary hover:bg-black/5",
        className,
      )}
    >
      <Mic className="size-[18px]" aria-hidden />
    </button>
  );
}

/** Why voice search stopped, in a line under the field. Nothing while all is well. */
export function VoiceSearchMessage({ voice }: { voice: VoiceSearch }) {
  if (!voice.error) return null;
  return (
    <p role="status" className="absolute top-full left-3 mt-1.5 text-xs font-medium text-red-700">
      {MESSAGES[voice.error]}
    </p>
  );
}
