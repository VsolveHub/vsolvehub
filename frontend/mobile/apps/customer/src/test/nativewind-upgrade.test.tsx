// Regression: NativeWind's "upgrade" warning read every prop in depth, hit Expo Router's context
// getters and crashed the screen ("Couldn't find a LinkingContext context").
import { Pressable, View } from "react-native";
import { fireEvent, registerCSS, render, screen, setupAllComponents } from "react-native-css-interop/test";

setupAllComponents();

// The var() lines matter: NativeWind drops a variable that nothing reads.
const CSS = `
  .p-4 { padding: 16px; }
  .shadow-sm { --tw-shadow-color: black; shadow-color: var(--tw-shadow-color); }
  .shadow-transparent { --tw-shadow-color: transparent; }
  .active\:scale-95:active { --tw-scale: 0.95; scale: var(--tw-scale); }
`;

// Stands in for what React keeps on a child element: an object that throws when it is read.
const unreadable = {
  get options(): never {
    throw new Error("Couldn't find a LinkingContext context.");
  },
};

function Child(_: { context: unknown }) {
  return null;
}

let log: jest.SpyInstance;
beforeEach(() => {
  log = jest.spyOn(console, "log").mockImplementation(() => {});
  registerCSS(CSS);
});
afterEach(() => log.mockRestore());

const upgradeWarnings = () =>
  log.mock.calls.filter(([message]) => String(message).startsWith("CssInterop upgrade warning"));

function Box({ className }: { className: string }) {
  return (
    <View testID="box" className={className}>
      <Child context={unreadable} />
    </View>
  );
}

it("does not crash when a shadow is added after the first render", async () => {
  await render(<Box className="p-4" />);
  await screen.rerender(<Box className="p-4 shadow-sm" />);
  expect(upgradeWarnings()).toHaveLength(1);
});

it("needs no upgrade when a press effect sets a variable", async () => {
  await render(
    <Pressable testID="press" className="p-4 active:scale-95">
      <Child context={unreadable} />
    </Pressable>,
  );
  await fireEvent(screen.getByTestId("press"), "pressIn", {});
  expect(upgradeWarnings()).toHaveLength(0);
});

it("stays quiet when the unselected state is shadow-transparent", async () => {
  await render(<Box className="p-4 shadow-transparent" />);
  await screen.rerender(<Box className="p-4 shadow-sm" />);
  expect(upgradeWarnings()).toHaveLength(0);
});
