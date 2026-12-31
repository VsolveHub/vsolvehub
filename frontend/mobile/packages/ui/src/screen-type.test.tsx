import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { phoneTextScale, scaledTextSize, screenTextSize } from "./screen-type";
import { FluidType, Text, fluidTextStyle } from "./text";

test("a 390-point phone shows every size as designed", () => {
  expect(phoneTextScale(390)).toBe(1);
  expect(screenTextSize(14, 390)).toBe(14);
});

test("a smaller phone shows text smaller, down to 88%, and never under 12 points by it", () => {
  expect(screenTextSize(16, 360)).toBe(14.8);
  expect(screenTextSize(14, 320)).toBe(12.3);
  expect(screenTextSize(14, 280)).toBe(12.3);
  expect(screenTextSize(13, 320)).toBe(12);
  expect(screenTextSize(12, 320)).toBe(12);
  // A text already under 12 keeps its own size.
  expect(screenTextSize(10, 320)).toBe(10);
});

test("a larger phone or a tablet shows it larger, up to 115%", () => {
  expect(screenTextSize(16, 430)).toBe(17.6);
  expect(screenTextSize(16, 768)).toBe(18.4);
  expect(scaledTextSize(20, 1.15)).toBe(23);
});

test("the desktop layout keeps its sizes", () => {
  expect(screenTextSize(16, 1024)).toBe(16);
  expect(screenTextSize(14, 1440)).toBe(14);
});

const HALF = (points: number) => points / 2;

test("a size a style sets follows the rule only where the FluidType says so", () => {
  expect(fluidTextStyle(undefined, { fontSize: 13 }, HALF)).toBeNull();
  expect(fluidTextStyle(undefined, { fontSize: 13 }, HALF, true)).toEqual({ fontSize: 6.5 });
  expect(fluidTextStyle("text-sm", { fontSize: 20, lineHeight: 28 }, HALF, true)).toEqual({ fontSize: 10, lineHeight: 14 });
});

test("a kit Text with a style's own size follows a FluidType with ownSizes", async () => {
  const view = await render(
    <FluidType size={HALF} ownSizes>
      <Text style={{ fontSize: 22, lineHeight: 30 }}>Your application</Text>
    </FluidType>,
  );
  const style = StyleSheet.flatten(view.getByText("Your application").props.style);
  expect(style.fontSize).toBe(11);
  expect(style.lineHeight).toBe(15);
});

test("a FluidType without ownSizes inside one with it keeps style sizes as set", async () => {
  const view = await render(
    <FluidType size={HALF} ownSizes>
      <FluidType size={HALF}>
        <Text style={{ fontSize: 22 }}>Measured label</Text>
      </FluidType>
    </FluidType>,
  );
  expect(StyleSheet.flatten(view.getByText("Measured label").props.style).fontSize).toBe(22);
});
