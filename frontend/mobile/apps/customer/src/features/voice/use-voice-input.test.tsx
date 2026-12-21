import { act, fireEvent, render, within } from "@testing-library/react-native";
import { useRef } from "react";
import { Text } from "@vsolve/mobile-ui";
import { Linking, View } from "react-native";

import { ExpoSpeechRecognitionModule as speech, heard, resetSpeech } from "@/test/fake-speech-recognition";

import { joinSpoken, useVoiceInput, voicePlaceholder } from "./use-voice-input";
import { VoiceMessage, VoiceMicButton } from "./voice-mic-button";

/**
 * Voice input on the phone, with a stand-in for the phone's one speech recogniser: every listener
 * hears every event, as on a real phone, so these check that only the mic that started listening
 * acts on the words.
 */

jest.mock("expo-speech-recognition", () => jest.requireActual("@/test/fake-speech-recognition"));

function Mic({
  name,
  onPartial = () => undefined,
  onFinal,
  withField = false,
  focus = jest.fn(),
  hints,
}: {
  name: string;
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  withField?: boolean;
  focus?: () => void;
  hints?: string[];
}) {
  const field = useRef<{ focus(): void } | null>({ focus });
  const voice = useVoiceInput({ onPartial, onFinal, inputRef: withField ? field : undefined, hints });
  return (
    <View testID={name}>
      <Text>{voicePlaceholder(voice.listening, "Search for a service...", "AC repair")}</Text>
      <VoiceMicButton voice={voice} />
      <VoiceMessage voice={voice} />
    </View>
  );
}

async function pressMic(scope: ReturnType<typeof within>) {
  await act(async () => {
    fireEvent.press(scope.getByRole("button", { name: /voice/i }));
  });
}

beforeEach(resetSpeech);

describe("useVoiceInput", () => {
  it("listens in Indian English and hands the words only to the mic that started", async () => {
    const first = { onPartial: jest.fn(), onFinal: jest.fn() };
    const second = { onPartial: jest.fn(), onFinal: jest.fn() };
    const view = await render(
      <>
        <Mic name="home" {...first} />
        <Mic name="assistant" {...second} />
      </>,
    );
    const home = within(view.getByTestId("home"));

    await pressMic(home);
    expect(speech.start).toHaveBeenCalledWith(
      expect.objectContaining({ lang: "en-IN", interimResults: true, continuous: false }),
    );
    expect(home.getByText("Listening… try “AC repair”")).toBeTruthy();
    expect(home.getByRole("button", { name: "Stop voice search" })).toBeTruthy();

    await act(async () => heard("ac rep", false));
    await act(async () => heard("ac repair", true));
    await act(async () => speech.emit("end"));

    expect(first.onPartial).toHaveBeenCalledWith("ac rep");
    expect(first.onFinal).toHaveBeenCalledTimes(1);
    expect(first.onFinal).toHaveBeenCalledWith("ac repair");
    expect(second.onPartial).not.toHaveBeenCalled();
    expect(second.onFinal).not.toHaveBeenCalled();
    expect(home.getByRole("button", { name: "Search by voice" })).toBeTruthy();
  });

  it("lets a second mic take over, and drops what the first one heard", async () => {
    const first = { onFinal: jest.fn() };
    const second = { onFinal: jest.fn() };
    const view = await render(
      <>
        <Mic name="services" {...first} />
        <Mic name="assistant" {...second} />
      </>,
    );
    const services = within(view.getByTestId("services"));
    const assistant = within(view.getByTestId("assistant"));

    await pressMic(services);
    await act(async () => heard("plumb", false));
    await pressMic(assistant);

    expect(speech.abort).toHaveBeenCalledTimes(1);
    expect(services.getByRole("button", { name: "Search by voice" })).toBeTruthy();

    // The old session's own ending arrives late, and is not taken as the new one's.
    await act(async () => {
      speech.emit("error", { error: "aborted" });
      speech.emit("end");
    });
    expect(assistant.getByRole("button", { name: "Stop voice search" })).toBeTruthy();

    await act(async () => {
      speech.emit("start");
      heard("electrician", true);
    });
    expect(second.onFinal).toHaveBeenCalledWith("electrician");
    expect(first.onFinal).not.toHaveBeenCalled();
  });

  it("keeps listening when another screen with a mic closes", async () => {
    const onFinal = jest.fn();
    const view = await render(
      <>
        <Mic name="assistant" onFinal={onFinal} />
        <Mic name="services" onFinal={jest.fn()} />
      </>,
    );
    await pressMic(within(view.getByTestId("assistant")));

    await view.rerender(<Mic name="assistant" onFinal={onFinal} />);
    expect(speech.abort).not.toHaveBeenCalled();

    await act(async () => heard("ac not cooling", true));
    expect(onFinal).toHaveBeenCalledWith("ac not cooling");
  });

  it("asks again after a no, and offers Settings once the microphone is off for the app", async () => {
    const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
    const view = await render(<Mic name="home" onFinal={jest.fn()} />);
    const home = within(view.getByTestId("home"));

    speech.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true });
    await pressMic(home);
    expect(home.getByText("Allow the microphone to search by voice. Tap the mic to try again.")).toBeTruthy();
    expect(home.queryByRole("button", { name: "Open settings" })).toBeNull();
    expect(speech.start).not.toHaveBeenCalled();

    speech.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false });
    await pressMic(home);
    expect(
      home.getByText("The microphone is off for V Solve Hub. Turn it on in Settings to search by voice."),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.press(home.getByRole("button", { name: "Open settings" }));
    });
    expect(openSettings).toHaveBeenCalled();
    openSettings.mockRestore();
  });

  it("opens the keyboard, for its own mic, where the phone cannot listen", async () => {
    speech.isRecognitionAvailable.mockReturnValue(false);
    const focus = jest.fn();
    const view = await render(<Mic name="home" onFinal={jest.fn()} withField focus={focus} />);
    const home = within(view.getByTestId("home"));

    await pressMic(home);

    expect(focus).toHaveBeenCalled();
    expect(home.getByText("Tap the mic on your keyboard to speak.")).toBeTruthy();
    expect(speech.start).not.toHaveBeenCalled();
  });

  it("says so when voice needs the internet", async () => {
    const onFinal = jest.fn();
    const view = await render(<Mic name="home" onFinal={onFinal} />);
    const home = within(view.getByTestId("home"));

    await pressMic(home);
    await act(async () => speech.emit("error", { error: "network" }));

    expect(home.getByText("Voice needs the internet. Check your connection and try again.")).toBeTruthy();
    expect(onFinal).not.toHaveBeenCalled();
  });

  it("treats silence as no answer, and uses the last words heard when no final result comes", async () => {
    const onFinal = jest.fn();
    const view = await render(<Mic name="home" onFinal={onFinal} />);
    const home = within(view.getByTestId("home"));

    await pressMic(home);
    await act(async () => heard("plumber", false));
    await act(async () => speech.emit("end"));

    expect(onFinal).toHaveBeenCalledWith("plumber");
    expect(home.queryByRole("alert")).toBeNull();

    await pressMic(home);
    await act(async () => speech.emit("error", { error: "no-speech" }));
    expect(home.queryByRole("alert")).toBeNull();
    expect(onFinal).toHaveBeenCalledTimes(1);
  });
});

describe("joinSpoken", () => {
  it("adds the spoken words after what was typed", () => {
    expect(joinSpoken("", "AC repair")).toBe("AC repair");
    expect(joinSpoken("Need help with  ", "AC repair")).toBe("Need help with AC repair");
  });
});

describe("useVoiceInput hints", () => {
  it("passes the hints as contextualStrings", async () => {
    const view = await render(<Mic name="home" onFinal={jest.fn()} hints={["AC", "RO", "geyser"]} />);
    await pressMic(within(view.getByTestId("home")));

    expect(speech.start).toHaveBeenCalledWith(
      expect.objectContaining({ lang: "en-IN", contextualStrings: ["AC", "RO", "geyser"] }),
    );
  });

  it("sends no contextualStrings when there are no hints", async () => {
    const view = await render(<Mic name="assistant" onFinal={jest.fn()} />);
    await pressMic(within(view.getByTestId("assistant")));

    expect(speech.start).toHaveBeenCalledTimes(1);
    expect(speech.start.mock.calls[0]?.[0]).not.toHaveProperty("contextualStrings");
  });

  it("sends no contextualStrings for an empty list", async () => {
    const view = await render(<Mic name="empty" onFinal={jest.fn()} hints={[]} />);
    await pressMic(within(view.getByTestId("empty")));

    expect(speech.start.mock.calls[0]?.[0]).not.toHaveProperty("contextualStrings");
  });
});
