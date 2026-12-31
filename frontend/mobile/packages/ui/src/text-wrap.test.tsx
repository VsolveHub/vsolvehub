import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { ShrinkLongText, SoftType, Text, shouldShrink } from "./text";

// Regression: on a phone, "Extra work only on your approval" ran off the screen.
test("a sentence in a row gives way and wraps", async () => {
  const view = await render(
    <ShrinkLongText>
      <Text>Extra work only on your approval</Text>
    </ShrinkLongText>,
  );
  const style = StyleSheet.flatten(view.getByText("Extra work only on your approval").props.style);
  expect(style.flexShrink).toBe(1);
});

test("an app that has not opted in keeps its text as it was laid out", async () => {
  const view = await render(<Text>Extra work only on your approval</Text>);
  const style = StyleSheet.flatten(view.getByText("Extra work only on your approval").props.style);
  expect(style.flexShrink).toBeUndefined();
});

test("short labels and prices stay whole", () => {
  for (const words of ["Edit", "Selected", "₹1,24,999", "Sign out", "Change address"]) {
    expect(shouldShrink(undefined, words)).toBe(false);
  }
});

test("a long address or email with no spaces still wraps", () => {
  expect(shouldShrink(undefined, "lakshmiresidencypayingguest@example.test")).toBe(true);
});

test("a screen that asks for no shrinking keeps it", () => {
  expect(shouldShrink("text-sm shrink-0", "Extra work only on your approval")).toBe(false);
});

test("pieces of one sentence are measured together", () => {
  expect(shouldShrink(undefined, ["Visit ", 2, " of your plan this month"])).toBe(true);
});

test("soft type draws each weight one step lighter, with no second bolding", async () => {
  const view = await render(
    <SoftType>
      <Text className="font-extrabold">Title</Text>
      <Text className="font-bold">Heading</Text>
      <Text>Body</Text>
    </SoftType>,
  );
  const style = (words: string) => StyleSheet.flatten(view.getByText(words).props.style);
  expect(style("Title").fontFamily).toBe("PlusJakartaSans_700Bold");
  expect(style("Heading").fontFamily).toBe("PlusJakartaSans_600SemiBold");
  expect(style("Body").fontFamily).toBe("PlusJakartaSans_400Regular");
  expect(style("Title").fontWeight).toBe("normal");
});

test("text outside soft type keeps its weight", async () => {
  const view = await render(<Text className="font-extrabold">Title</Text>);
  expect(StyleSheet.flatten(view.getByText("Title").props.style).fontFamily).toBe("PlusJakartaSans_800ExtraBold");
});
