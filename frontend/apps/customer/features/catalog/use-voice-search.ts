"use client";

// Ported from frontend/mobile/apps/customer/src/features/catalog/use-voice-search.ts. The app uses
// expo-speech-recognition (a native module); a browser has its own recogniser, the Web Speech API,
// so the same behaviour is built on that: Indian English, words shown as they are heard, and the
// search run once the customer stops speaking.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface RecognitionAlternative {
  readonly transcript: string;
}

interface RecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: RecognitionAlternative;
}

interface RecognitionResultEvent {
  readonly results: ArrayLike<RecognitionResult>;
}

interface RecognitionErrorEvent {
  readonly error: string;
}

/** The part of `SpeechRecognition` used here. TypeScript's DOM library does not declare it. */
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => Recognition;

/**
 * The browser's recogniser, or `null` where there is none: on the server, in browsers without one
 * (Firefox), and on a page that is not a secure context (plain http), where the microphone is
 * refused anyway. Chrome and Edge expose `SpeechRecognition`; Safari `webkitSpeechRecognition`.
 */
function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined" || !window.isSecureContext) return null;
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

const subscribeNever = () => () => undefined;

/** Whether this browser can listen. Always `false` in the server's HTML, so the mic appears only
 * after hydration, and only where it can work: never a button that does nothing. */
export function useVoiceSearchSupported(): boolean {
  return useSyncExternalStore(subscribeNever, () => recognitionConstructor() !== null, () => false);
}

/** Why listening stopped without words: the microphone was refused, or nothing usable was heard. */
export type VoiceSearchError = "blocked" | "failed";

/** Silence and our own stop are not failures. */
const QUIET_ENDINGS = new Set(["no-speech", "aborted"]);
const REFUSED = new Set(["not-allowed", "service-not-allowed"]);

export interface VoiceSearch {
  supported: boolean;
  listening: boolean;
  error: VoiceSearchError | null;
  toggle: () => void;
}

export function useVoiceSearch({
  onPartial,
  onFinal,
}: {
  /** Live text while the customer speaks. */
  onPartial: (text: string) => void;
  /** Called once with the final transcript. */
  onFinal: (text: string) => void;
}): VoiceSearch {
  const supported = useVoiceSearchSupported();
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<VoiceSearchError | null>(null);
  const handlers = useRef({ onPartial, onFinal });
  const recognition = useRef<Recognition | null>(null);

  useEffect(() => {
    handlers.current = { onPartial, onFinal };
  }, [onPartial, onFinal]);

  // Leaving the page stops listening, and nothing it heard is acted on.
  useEffect(
    () => () => {
      const running = recognition.current;
      if (!running) return;
      running.onresult = null;
      running.onend = null;
      running.abort();
    },
    [],
  );

  const start = useCallback(() => {
    const Constructor = recognitionConstructor();
    if (!Constructor || recognition.current) return;
    const listener = new Constructor();
    listener.lang = "en-IN";
    listener.interimResults = true;
    listener.continuous = false;
    listener.maxAlternatives = 1;
    let finalSent = false;
    let lastText = "";

    listener.onresult = (event) => {
      const results = Array.from(event.results);
      const text = results
        .map((result) => result[0]?.transcript ?? "")
        .join("")
        .trim();
      if (!text) return;
      lastText = text;
      if (results[results.length - 1]?.isFinal) {
        finalSent = true;
        handlers.current.onFinal(text);
      } else {
        handlers.current.onPartial(text);
      }
    };
    listener.onerror = (event) => {
      if (QUIET_ENDINGS.has(event.error)) return;
      setError(REFUSED.has(event.error) ? "blocked" : "failed");
    };
    listener.onend = () => {
      recognition.current = null;
      setListening(false);
      // Some recognisers end without a final result: search with the last words heard.
      if (!finalSent && lastText) handlers.current.onFinal(lastText);
    };

    setError(null);
    try {
      listener.start();
      recognition.current = listener;
      setListening(true);
    } catch {
      setError("failed");
    }
  }, []);

  const stop = useCallback(() => recognition.current?.stop(), []);

  const toggle = useCallback(() => (listening ? stop() : start()), [listening, start, stop]);

  return { supported, listening, error, toggle };
}
