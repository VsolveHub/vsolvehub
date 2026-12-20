// A stand-in for expo-speech-recognition in tests: one recogniser whose events reach every
// listener, as on a phone. Use it with
//   jest.mock("expo-speech-recognition", () => jest.requireActual("@/test/fake-speech-recognition"));
// and drive it with `heard`, `emit` and the jest.fn()s below.
type Listener = (event: unknown) => void;

const listeners = new Map<string, Set<Listener>>();

function emit(name: string, event: unknown = {}) {
  for (const listener of [...(listeners.get(name) ?? [])]) listener(event);
}

export const ExpoSpeechRecognitionModule = {
  isRecognitionAvailable: jest.fn(() => true),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  start: jest.fn(),
  stop: jest.fn(),
  abort: jest.fn(),
  addListener: (name: string, listener: Listener) => {
    const set = listeners.get(name) ?? new Set<Listener>();
    set.add(listener);
    listeners.set(name, set);
    return { remove: () => set.delete(listener) };
  },
  emit,
};

/** The recogniser hears `text`; `isFinal` once the customer has stopped speaking. */
export function heard(text: string, isFinal: boolean) {
  emit("result", { isFinal, results: [{ transcript: text }] });
}

/** Back to a phone that can listen and has said yes to the microphone. */
export function resetSpeech() {
  ExpoSpeechRecognitionModule.isRecognitionAvailable.mockReset().mockReturnValue(true);
  ExpoSpeechRecognitionModule.requestPermissionsAsync
    .mockReset()
    .mockResolvedValue({ granted: true, canAskAgain: true });
  ExpoSpeechRecognitionModule.start.mockReset();
  ExpoSpeechRecognitionModule.stop.mockReset();
  ExpoSpeechRecognitionModule.abort.mockReset();
}
