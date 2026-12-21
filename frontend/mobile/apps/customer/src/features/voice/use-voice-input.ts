// Voice input: speech becomes text in a search box or in the assistant's message box.
// Uses expo-speech-recognition (Android/iOS native recognisers, Web Speech API on web). The native
// module is missing in Expo Go and older dev builds, so it is loaded lazily and the mic falls back
// to the keyboard's own dictation there instead of crashing the screen.
//
// The website has the same behaviour on the browser's recogniser:
// frontend/apps/customer/features/voice/use-voice-input.ts.
//
// The phone has ONE recogniser and its events reach every listener. Several mics can be on screen
// at once (the assistant pop-up opens over any page), so only the mic that started listening gets
// the words, starting a second mic quietly stops the first, and leaving a screen never stops
// another screen's listening.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Keyboard } from "react-native";

type SpeechModule = typeof import("expo-speech-recognition");
type Recogniser = SpeechModule["ExpoSpeechRecognitionModule"];

let speech: SpeechModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  speech = require("expo-speech-recognition") as SpeechModule;
  if (!speech.ExpoSpeechRecognitionModule) speech = null;
} catch {
  speech = null;
}

function recogniser(): Recogniser | null {
  return speech?.ExpoSpeechRecognitionModule ?? null;
}

function canListen(mod: Recogniser): boolean {
  try {
    return mod.isRecognitionAvailable();
  } catch {
    return false;
  }
}

/** What the words are for. It sets the mic's labels and the wording of its messages. */
export type VoicePurpose = "search" | "message";

/**
 * Why the mic stopped without words, shown under the field by `VoiceMessage`:
 * - `denied`: the customer said no to the microphone just now; tapping the mic asks again.
 * - `blocked`: the microphone is off for the app; only the phone's Settings can turn it on.
 * - `offline`: the recogniser needs the internet.
 * - `failed`: nothing usable was heard, or listening could not start.
 * - `unavailable`: this phone or build has no recogniser; the keyboard's own mic is the way.
 */
export type VoiceError = "denied" | "blocked" | "offline" | "failed" | "unavailable";

export interface VoiceInput {
  listening: boolean;
  purpose: VoicePurpose;
  error: VoiceError | null;
  /** Whether the field can be focused, so the keyboard's own mic is offered where the app cannot listen. */
  hasKeyboardFallback: boolean;
  toggle: () => void;
  /** Stops listening; the words heard so far still count. */
  stop: () => void;
  /** Stops listening and drops the words, e.g. when the message was sent while speaking. */
  cancel: () => void;
}

/** A message stays under the field this long, or until the mic is tapped again. */
const ERROR_SHOWN_MS = 6_000;

const QUIET_ENDINGS = new Set(["no-speech", "aborted", "speech-timeout"]);
const REFUSED = new Set(["not-allowed", "service-not-allowed"]);

/** The mic that is listening now. */
interface Owner {
  partial(text: string): void;
  final(text: string): void;
  /** Listening stopped; `error` says why when it was not the customer's own stop or silence. */
  finish(error: VoiceError | null): void;
}

let owner: Owner | null = null;
/**
 * True from one mic taking over from another until the new session starts: the events in between
 * (the old session's "aborted" and "end") belong to the old session and are not acted on.
 */
let awaitingStart = false;
let finalSent = false;
let lastText = "";
let mountedMics = 0;
let subscriptions: { remove(): void }[] = [];

/** Ends the current session. Unless it failed, the last words heard count as the final ones. */
function release(error: VoiceError | null) {
  const current = owner;
  if (!current) return;
  owner = null;
  if (!error && !finalSent && lastText) {
    finalSent = true;
    current.final(lastText);
  }
  current.finish(error);
}

function subscribe(mod: Recogniser) {
  subscriptions = [
    mod.addListener("start", () => {
      awaitingStart = false;
    }),
    mod.addListener("result", (event) => {
      if (!owner || awaitingStart) return;
      const text = event.results[0]?.transcript?.trim() ?? "";
      if (!text) return;
      lastText = text;
      if (event.isFinal) {
        finalSent = true;
        owner.final(text);
      } else {
        owner.partial(text);
      }
    }),
    mod.addListener("error", (event) => {
      if (!owner) return;
      // The old session's own stop, after another mic took over.
      if (awaitingStart && event.error === "aborted") return;
      awaitingStart = false;
      if (QUIET_ENDINGS.has(event.error)) release(null);
      else if (REFUSED.has(event.error)) release("blocked");
      else release(event.error === "network" ? "offline" : "failed");
    }),
    mod.addListener("end", () => {
      if (awaitingStart) return;
      release(null);
    }),
  ];
}

export function useVoiceInput({
  onPartial,
  onFinal,
  purpose = "search",
  inputRef,
  hints,
}: {
  /** Live text while the customer speaks. */
  onPartial: (text: string) => void;
  /** Called once with the finished words. */
  onFinal: (text: string) => void;
  purpose?: VoicePurpose;
  /** The field to focus where the app cannot listen, so the keyboard's own mic can be used. */
  inputRef?: RefObject<{ focus(): void } | null>;
  /**
   * Words the speech engine should expect (`contextualStrings`), so it hears "AC" or "geyser"
   * instead of something that sounds similar. iOS and Android 13+ use them; older Android
   * ignores the option. Leave out for free speech, as the assistant's mic does.
   */
  hints?: readonly string[];
}): VoiceInput {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<VoiceError | null>(null);
  const latest = useRef({ onPartial, onFinal, inputRef, hints });
  useEffect(() => {
    latest.current = { onPartial, onFinal, inputRef, hints };
  });
  const alive = useRef(true);

  const [me] = useState<Owner>(() => ({
    partial: (text) => latest.current.onPartial(text),
    final: (text) => latest.current.onFinal(text),
    finish: (reason) => {
      if (!alive.current) return;
      setListening(false);
      if (reason) setError(reason);
    },
  }));

  useEffect(() => {
    alive.current = true;
    const mod = recogniser();
    if (mod) {
      if (mountedMics === 0) subscribe(mod);
      mountedMics += 1;
    }
    return () => {
      alive.current = false;
      if (owner === me) {
        owner = null;
        awaitingStart = false;
        try {
          mod?.abort();
        } catch {
          // not running
        }
      }
      if (mod) {
        mountedMics -= 1;
        if (mountedMics === 0) {
          subscriptions.forEach((subscription) => subscription.remove());
          subscriptions = [];
        }
      }
    };
  }, [me]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), ERROR_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [error]);

  const start = useCallback(async () => {
    setError(null);
    const mod = recogniser();
    if (!mod || !canListen(mod)) {
      latest.current.inputRef?.current?.focus();
      setError("unavailable");
      return;
    }
    let permission: Awaited<ReturnType<Recogniser["requestPermissionsAsync"]>>;
    try {
      permission = await mod.requestPermissionsAsync();
    } catch {
      if (alive.current) setError("failed");
      return;
    }
    if (!alive.current) return;
    if (!permission.granted) {
      setError(permission.canAskAgain ? "denied" : "blocked");
      return;
    }
    // Another mic is listening: it stops without acting on its words, and this one takes over.
    const previous = owner;
    if (previous && previous !== me) {
      owner = null;
      previous.finish(null);
      awaitingStart = true;
      try {
        mod.abort();
      } catch {
        awaitingStart = false;
      }
    }
    owner = me;
    finalSent = false;
    lastText = "";
    // The words appear in the box as they are heard; the keyboard would only cover the results.
    Keyboard.dismiss();
    setListening(true);
    try {
      const contextualStrings = latest.current.hints;
      mod.start({
        lang: "en-IN",
        interimResults: true,
        continuous: false,
        maxAlternatives: 1,
        ...(contextualStrings && contextualStrings.length > 0
          ? { contextualStrings: [...contextualStrings] }
          : {}),
      });
    } catch {
      owner = null;
      awaitingStart = false;
      setListening(false);
      setError("failed");
    }
  }, [me]);

  const stop = useCallback(() => {
    if (owner !== me) {
      setListening(false);
      return;
    }
    const mod = recogniser();
    if (awaitingStart) {
      // Never got going: let go now rather than wait for events that may not come.
      awaitingStart = false;
      owner = null;
      me.finish(null);
      try {
        mod?.abort();
      } catch {
        // not running
      }
      return;
    }
    try {
      // The recogniser sends what it heard, then "end", which hands over the final words.
      mod?.stop();
    } catch {
      release(null);
    }
  }, [me]);

  const cancel = useCallback(() => {
    if (owner === me) {
      owner = null;
      awaitingStart = false;
      try {
        recogniser()?.abort();
      } catch {
        // not running
      }
    }
    setListening(false);
  }, [me]);

  const toggle = useCallback(() => (listening ? stop() : void start()), [listening, start, stop]);

  return { listening, purpose, error, hasKeyboardFallback: Boolean(inputRef), toggle, stop, cancel };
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
