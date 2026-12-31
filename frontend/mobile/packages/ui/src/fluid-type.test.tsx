import { fireEvent, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { Button } from "./button";
import { Input, useFluidFieldStyle } from "./input";
import { FluidType, Text, fitScale, fluidTextStyle } from "./text";

const HALF = (points: number) => points / 2;

test("a text's class size is shown as the screen's rule turns it, with its line height", () => {
  expect(fluidTextStyle("text-sm font-bold", undefined, HALF)).toEqual({ fontSize: 7, lineHeight: 10 });
  expect(fluidTextStyle("text-4xl", undefined, (points) => points * 1.5)).toEqual({ fontSize: 54, lineHeight: 60 });
});

test("the line height follows a leading class", () => {
  expect(fluidTextStyle("text-base leading-snug", undefined, HALF)).toEqual({ fontSize: 8, lineHeight: 11 });
  expect(fluidTextStyle("text-sm leading-5", undefined, HALF)).toEqual({ fontSize: 7, lineHeight: 10 });
});

test("of two size classes, the one CSS would use counts", () => {
  expect(fluidTextStyle("text-lg text-sm", undefined, HALF)?.fontSize).toBe(9);
});

test("an arbitrary size follows the rule too, with no line height unless one is set", () => {
  expect(fluidTextStyle("text-[15px] font-bold", undefined, HALF)).toEqual({ fontSize: 7.5 });
  expect(fluidTextStyle("text-[1.25rem]", undefined, HALF)).toEqual({ fontSize: 10 });
  expect(fluidTextStyle("text-[13px] leading-[18px]", undefined, HALF)).toEqual({ fontSize: 6.5, lineHeight: 9 });
  expect(fluidTextStyle("text-[13px] leading-tight", undefined, HALF)).toEqual({ fontSize: 6.5, lineHeight: 8.1 });
  expect(fluidTextStyle("text-[13px]", { lineHeight: 20 }, HALF)).toEqual({ fontSize: 6.5, lineHeight: 10 });
});

test("an arbitrary size wins over a scale class, as Tailwind writes it later", () => {
  expect(fluidTextStyle("text-sm text-[15px]", undefined, HALF)).toEqual({ fontSize: 7.5 });
});

test("a screen's own field takes the rule's size from its class", async () => {
  const { TextInput } = jest.requireActual("react-native");
  function Search() {
    const fluid = useFluidFieldStyle("text-[15px] text-text");
    return <TextInput accessibilityLabel="Search" style={[{ color: "black" }, fluid]} />;
  }
  const view = await render(
    <FluidType size={HALF}>
      <Search />
    </FluidType>,
  );
  expect(StyleSheet.flatten(view.getByLabelText("Search").props.style).fontSize).toBe(7.5);
});

test("text with no rule, no size class or a size of its own keeps it", () => {
  expect(fluidTextStyle("text-sm", undefined, null)).toBeNull();
  expect(fluidTextStyle("font-bold text-text", undefined, HALF)).toBeNull();
  expect(fluidTextStyle("text-sm", { fontSize: 13 }, HALF)).toBeNull();
});

test("a kit Text inside a FluidType shows its size by the rule", async () => {
  const view = await render(
    <FluidType size={HALF}>
      <Text className="text-xl">Your ride</Text>
    </FluidType>,
  );
  const style = StyleSheet.flatten(view.getByText("Your ride").props.style);
  expect(style.fontSize).toBe(10);
  expect(style.lineHeight).toBe(14);
});

test("outside a FluidType, text keeps the size its class gives it", async () => {
  const view = await render(<Text className="text-xl">Your ride</Text>);
  expect(StyleSheet.flatten(view.getByText("Your ride").props.style).fontSize).toBeUndefined();
});

test("a field follows the rule with its font size only", async () => {
  const view = await render(
    <FluidType size={HALF}>
      <Input accessibilityLabel="Full name" />
    </FluidType>,
  );
  const style = StyleSheet.flatten(view.getByLabelText("Full name").props.style);
  expect(style.fontSize).toBe(8);
  expect(style.lineHeight).toBeUndefined();
});

test("large text grows a fixed room's label only while it stays on one line", () => {
  // "Share trip" at 14 points needs about 78 points.
  expect(fitScale(200, 14, "Share trip", 1.3)).toBe(1.3);
  expect(fitScale(86, 14, "Share trip", 1.3)).toBeCloseTo(1.1, 1);
  expect(fitScale(50, 14, "Share trip", 1.3)).toBe(1);
});

const layout = (width: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height: 56 } } });

test("under a FluidType, a button's label grows with large text only while it fits the button", async () => {
  const view = await render(
    <FluidType size={(points) => points}>
      <Button size="xl">Book again</Button>
    </FluidType>,
  );
  const label = () => view.getByText("Book again").props.maxFontSizeMultiplier;
  // Not yet measured: the phone's normal size, so it never shows broken in two.
  expect(label()).toBe(1);
  // Wide: the kit's whole allowance. "Book again" at 18 points needs about 101.
  await fireEvent(view.getByRole("button"), "layout", layout(320));
  expect(label()).toBe(1.3);
  // Narrow: only as far as it still fits, and never below the normal size.
  await fireEvent(view.getByRole("button"), "layout", layout(56 + 110));
  expect(label()).toBeCloseTo(1.09, 2);
  await fireEvent(view.getByRole("button"), "layout", layout(120));
  expect(label()).toBe(1);
});

test("a button with a label of its own parts, or outside a FluidType, keeps the kit's allowance", async () => {
  const outside = await render(<Button size="xl">Book again</Button>);
  expect(outside.getByText("Book again").props.maxFontSizeMultiplier).toBe(1.3);
  const parts = await render(
    <FluidType size={(points) => points}>
      <Button size="xl">
        <Text>Pay</Text>
      </Button>
    </FluidType>,
  );
  expect(parts.getByText("Pay").props.maxFontSizeMultiplier).toBe(1.3);
});

test("a button can take another size's label", async () => {
  const view = await render(
    <FluidType size={HALF}>
      <Button size="xl" labelSize="lg">
        {"Book "}
        {"Bike"}
      </Button>
    </FluidType>,
  );
  expect(StyleSheet.flatten(view.getByText("Book Bike").props.style).fontSize).toBe(8);
});
