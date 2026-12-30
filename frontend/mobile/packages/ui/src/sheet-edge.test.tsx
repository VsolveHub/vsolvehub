import type { ReactElement } from "react";
import { act, render } from "@testing-library/react-native";
import { Keyboard, Platform, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { Dialog, Sheet } from "./dialog";
import { Text } from "./text";

/** A phone with a 24-point status bar and a 48-point navigation bar. */
const PHONE = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, left: 0, right: 0, bottom: 48 },
};

type Node = { props?: Record<string, unknown>; children?: (Node | string)[] | null };

/** Every rendered host node, depth first. */
function nodes(tree: unknown): Node[] {
  const out: Node[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    out.push(node as Node);
    (node as Node).children?.forEach(walk);
  };
  walk(tree);
  return out;
}

async function show(element: ReactElement) {
  return render(<SafeAreaProvider initialMetrics={PHONE}>{element}</SafeAreaProvider>);
}

/** The bottom paddings of every view on screen. */
function bottomPaddings(view: Awaited<ReturnType<typeof render>>): number[] {
  return nodes(view.toJSON())
    .map((node) => StyleSheet.flatten(node.props?.style as never)?.paddingBottom)
    .filter((value): value is number => typeof value === "number");
}

/** Keyboard events the test sends itself, to every listener. */
function fakeKeyboard() {
  const handlers: Record<string, ((event?: unknown) => void)[]> = {};
  const spy = jest.spyOn(Keyboard, "addListener").mockImplementation(((event: string, handler: (event?: unknown) => void) => {
    (handlers[event] ??= []).push(handler);
    return { remove: () => undefined };
  }) as unknown as typeof Keyboard.addListener);
  const open = (height: number) =>
    act(async () => {
      for (const name of ["keyboardWillShow", "keyboardDidShow"]) {
        for (const handler of handlers[name] ?? []) handler({ endCoordinates: { height } });
      }
    });
  return { spy, open };
}

describe("sheets and dialogs on Android's edge-to-edge screen", () => {
  it("draw their backdrop over the status bar and down to the screen's foot", async () => {
    for (const element of [
      <Sheet key="sheet" open onOpenChange={() => undefined} title="Choose">
        <Text>Body</Text>
      </Sheet>,
      <Dialog key="dialog" open onOpenChange={() => undefined} title="Sure?">
        <Text>Body</Text>
      </Dialog>,
    ]) {
      const view = await show(element);
      const modal = nodes(view.toJSON()).find((node) => node.props && "statusBarTranslucent" in node.props);
      expect(modal?.props).toMatchObject({ statusBarTranslucent: true, navigationBarTranslucent: true });
      await view.unmount();
    }
  });

  it("still opens a dialog where no safe area is known", async () => {
    const view = await render(
      <Dialog open onOpenChange={() => undefined} title="Sure?">
        <Text>Body</Text>
      </Dialog>,
    );
    expect(view.getByText("Body")).toBeTruthy();
  });

  it("lift a sheet above the keyboard and the navigation bar under it on Android", async () => {
    const os = Platform.OS;
    Platform.OS = "android";
    const keyboard = fakeKeyboard();
    try {
      const view = await show(
        <Sheet open onOpenChange={() => undefined} title="Add a note">
          <Text>Body</Text>
        </Sheet>,
      );
      await keyboard.open(300);
      // Android reports the keyboard without the 48-point navigation bar; the sheet adds it back.
      expect(bottomPaddings(view)).toContain(348);
    } finally {
      keyboard.spy.mockRestore();
      Platform.OS = os;
    }
  });

  it("take the keyboard's height as iOS reports it", async () => {
    const os = Platform.OS;
    Platform.OS = "ios";
    const keyboard = fakeKeyboard();
    try {
      const view = await show(
        <Sheet open onOpenChange={() => undefined} title="Add a note">
          <Text>Body</Text>
        </Sheet>,
      );
      await keyboard.open(300);
      expect(bottomPaddings(view)).toContain(300);
      expect(bottomPaddings(view)).not.toContain(348);
    } finally {
      keyboard.spy.mockRestore();
      Platform.OS = os;
    }
  });
});
