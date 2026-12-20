// Test helper, not used by the site: a stand-in for the browser's recogniser (Web Speech API).
// `FakeRecognition.install()` in a beforeEach, `vi.unstubAllGlobals()` in an afterEach, then
// `FakeRecognition.last?.hear(...)` to speak.
import { vi } from "vitest";

type Handler<T> = ((event: T) => void) | null;

interface FakeResult {
  isFinal: boolean;
  length: number;
  0: { transcript: string };
}

export class FakeRecognition {
  static all: FakeRecognition[] = [];

  static get last(): FakeRecognition | null {
    return FakeRecognition.all.at(-1) ?? null;
  }

  /** A secure page whose browser can listen. */
  static install() {
    FakeRecognition.all = [];
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
  }

  lang = "";
  interimResults = false;
  continuous = true;
  maxAlternatives = 0;
  onresult: Handler<{ results: FakeResult[] }> = null;
  onerror: Handler<{ error: string }> = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn();

  constructor() {
    FakeRecognition.all.push(this);
  }

  /** The recogniser hears `text`; `isFinal` once the customer has stopped speaking. */
  hear(text: string, isFinal: boolean) {
    this.onresult?.({ results: [{ isFinal, length: 1, 0: { transcript: text } }] });
  }
}
