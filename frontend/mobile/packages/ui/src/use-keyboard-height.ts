import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

/**
 * How tall the on-screen keyboard is right now, in points; 0 when it is closed.
 *
 * Sheets and dialogs are `Modal`s, and on Android with edge-to-edge (Expo 54+) neither
 * `adjustResize` nor `KeyboardAvoidingView` moves a modal's content: the keyboard opens over the
 * field being typed in, which is how the "Add bank account" sheet hid its own Save button. A
 * modal pads itself by this height instead, which behaves the same on both platforms.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS === "web") return undefined;
    // iOS reports the keyboard before it animates in; Android only once it is up.
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const shown = Keyboard.addListener(showEvent, (event) => setHeight(event.endCoordinates.height));
    const hidden = Keyboard.addListener(hideEvent, () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  return height;
}
