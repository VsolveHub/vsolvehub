"use client";

import { useRef } from "react";

import { useVoiceSearch } from "../use-voice-search";
import { VoiceSearchButton, VoiceSearchMessage } from "./voice-search-button";

/**
 * The home page's search box, with a microphone where the browser can listen.
 *
 * It stays an uncontrolled `name="q"` input inside the page's `<Form action="/catalog">`, so a
 * search typed before the page has hydrated still works on a slow connection. Speech fills the
 * same input and submits the same form, as if the customer had typed it and pressed search.
 */
export function HomeSearchField() {
  const inputRef = useRef<HTMLInputElement>(null);
  const voice = useVoiceSearch({
    onPartial: (text) => {
      if (inputRef.current) inputRef.current.value = text;
    },
    onFinal: (text) => {
      const input = inputRef.current;
      if (!input) return;
      input.value = text;
      input.form?.requestSubmit();
    },
  });

  return (
    <>
      <input
        ref={inputRef}
        type="search"
        name="q"
        enterKeyHint="search"
        aria-label="Search for a service"
        placeholder={voice.listening ? "Listening..." : "Search for a service..."}
        className={`w-full bg-[#f4f1ec] border-0 rounded-xl py-3.5 pl-11 ${
          voice.supported ? "pr-14" : "pr-4"
        } text-base text-navy-900 placeholder:text-text-secondary/70 focus:outline-none focus:ring-2 focus:ring-focus-ring/25 font-medium shadow-2xs`}
      />
      <div className="absolute inset-y-0 right-2 flex items-center">
        <VoiceSearchButton voice={voice} />
      </div>
      <VoiceSearchMessage voice={voice} />
    </>
  );
}
