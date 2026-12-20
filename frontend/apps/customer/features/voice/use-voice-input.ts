"use client";

// Voice input on the website: speech becomes text in a search box or in the assistant's message box.
// The phone app uses expo-speech-recognition (frontend/mobile/apps/customer/src/features/voice/);
// a browser has its own recogniser, the Web Speech API, so the same behaviour is built on that:
// Indian English, words shown as they are heard, and the words handed over once the customer stops
// speaking. A browser listens with one recogniser at a time, so starting one mic stops any other.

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
export function useVoiceInputSupported(): boolean {
  return useSyncExternalStore(subscribeNever, () => recognitionConstructor() !== null, () => false);
}

/** What the words are for. It sets the mic's labels and the wording of its messages. */
export type VoicePurpose = "search" | "message";

/**
 * Why listening stopped without words: the microphone is off for this site, the recogniser needs
 * the internet, or nothing usable was heard.
 */
export type VoiceError = "blocked" | "offline" | "failed";

export interface VoiceInput {
  supported: boolean;
  listening: boolean;
  purpose: VoicePurpose;
  error: VoiceError | null;
  toggle: () => void;
  /** Stops listening; the words heard so far still count. */
  stop: () => void;
  /** Stops listening and drops the words, e.g. when the message was sent while speaking. */
  cancel: () => void;
}

/** Silence and our own stop are not failures. */
const QUIET_ENDINGS = new Set(["no-speech", "aborted"]);
const REFUSED = new Set(["not-allowed", "service-not-allowed"]);
/** A message stays under the field this long, or until the mic is tapped again. */
const ERROR_SHOWN_MS = 6_000;

/** The mic listening now, anywhere on the page. */
let active: { recognition: Recognition; cancel: () => void } | null = null;

export function useVoiceInput({
  onPartial,
  onFinal,
  purpose = "search",
}: {
  /** Live text while the customer speaks. */
  onPartial: (text: string) => void;
  /** Called once with the finished words. */
  onFinal: (text: string) => void;
  purpose?: VoicePurpose;
}): VoiceInput {
  const supported = useVoiceInputSupported();
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<VoiceError | null>(null);
  const handlers = useRef({ onPartial, onFinal });
  const recognition = useRef<Recognition | null>(null);

  useEffect(() => {
    handlers.current = { onPartial, onFinal };
  }, [onPartial, onFinal]);

  const cancel = useCallback(() => {
    const running = recognition.current;
    recognition.current = null;
    if (running) {
      running.onresult = null;
      running.onerror = null;
      running.onend = null;
      if (active?.recognition === running) active = null;
      try {
        running.abort();
      } catch {
        // already stopped
      }
    }
    setListening(false);
  }, []);

  // Leaving the page stops listening, and nothing it heard is acted on.
  useEffect(() => cancel, [cancel]);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), ERROR_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [error]);

  const start = useCallback(() => {
    const Constructor = recognitionConstructor();
    if (!Constructor || recognition.current) return;
    // Another mic on the page is listening: it stops without acting on its words.
    active?.cancel();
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
      if (REFUSED.has(event.error)) setError("blocked");
      else setError(event.error === "network" ? "offline" : "failed");
    };
    listener.onend = () => {
      recognition.current = null;
      if (active?.recognition === listener) active = null;
      setListening(false);
      // Some recognisers end without a final result: hand over the last words heard.
      if (!finalSent && lastText) handlers.current.onFinal(lastText);
    };

    setError(null);
    try {
      listener.start();
      recognition.current = listener;
      active = { recognition: listener, cancel };
      setListening(true);
    } catch {
      setError("failed");
    }
  }, [cancel]);

  const stop = useCallback(() => recognition.current?.stop(), []);

  const toggle = useCallback(() => (listening ? stop() : start()), [listening, start, stop]);

  return { supported, listening, purpose, error, toggle, stop, cancel };
}

/** The placeholder while listening suggests something to say; otherwise the field's own hint. */
export function voicePlaceholder(listening: boolean, idle: string, example: string): string {
  return listening ? `Listening… try “${example}”` : idle;
}

/** The message box after speaking: what was already typed, then the spoken words. */
export function joinSpoken(typed: string, spoken: string): string {
  const head = typed.trimEnd();
  return head ? `${head} ${spoken}` : spoken;
}
